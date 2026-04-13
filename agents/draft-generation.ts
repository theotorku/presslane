import {
  draftPackageSchema,
  type DraftPackage,
} from "../types/draft.js";
import type { ContentBrief, ContentFormat } from "../types/brief.js";
import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import {
  extractText,
  getAnthropicClient,
  loadSystemPrompt,
  modelForTurn,
  parseJsonResponse,
} from "../lib/client.js";
import { detectDrift } from "../lib/drift-detector.js";
import { hashBrief } from "../lib/platform-formatter.js";

/**
 * Turn 3 — Draft Generation Agent.
 *
 * Single-shot: (profile, brief, formats) → DraftPackage with voice confidence
 * scores and drift flags. After the agent returns its self-audit scores, we
 * run a deterministic independent drift pass (lib/drift-detector.ts) and
 * merge its findings — agent self-scoring tends to be optimistic.
 */

/**
 * Input for the Draft Generation agent. Combines the creator's voice profile
 * with a completed Content Brief to produce voice-matched drafts across all
 * requested formats. Optionally override which formats to generate.
 */
export interface DraftGenerationRequest {
  /** The creator's current PXDL Voice Profile (output from Turn 1). */
  profile: PXDLVoiceProfile;
  /** Completed Content Brief from Turn 2. */
  brief: ContentBrief;
  /** Which formats to generate. Defaults to primary + secondaries from the brief. */
  formats?: ContentFormat[];
}

export async function runDraftGeneration(
  req: DraftGenerationRequest,
): Promise<DraftPackage> {
  const systemPrompt = await loadSystemPrompt("draft-generation");
  const client = getAnthropicClient();

  const formats =
    req.formats ?? [req.brief.primary_format, ...req.brief.secondary_formats];

  const userMessage = [
    "VOICE PROFILE:",
    JSON.stringify(req.profile, null, 2),
    "",
    "CONTENT BRIEF:",
    JSON.stringify(req.brief, null, 2),
    "",
    "REQUESTED FORMATS:",
    JSON.stringify(formats),
    "",
    "INSTRUCTIONS:",
    "- Return a DraftPackage JSON matching types/draft.ts.",
    `- Set creator_id="${req.profile.creator_id}" and profile_version=${req.profile.version}.`,
    "- Include a voice_confidence_scores object with a score (0-1) per format.",
    "- Include a drift_flags array (may be empty if no drift detected).",
    "- Return ONLY valid JSON — no prose, no markdown, no code fences.",
  ].join("\n");

  const msg = await client.messages.create({
    model: modelForTurn("draft-generation"),
    max_tokens: 8192,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  });

  const text = extractText(msg);
  const raw = parseJsonResponse<Record<string, unknown>>(text);

  // Hydrate runtime-owned fields.
  if (!raw.creator_id) raw.creator_id = req.profile.creator_id;
  if (!raw.profile_version) raw.profile_version = req.profile.version;
  if (!raw.brief_hash) raw.brief_hash = hashBrief(req.brief);
  if (!Array.isArray(raw.drift_flags)) raw.drift_flags = [];
  if (typeof raw.voice_confidence_scores !== "object" || raw.voice_confidence_scores === null) {
    raw.voice_confidence_scores = {};
  }

  const parsed = draftPackageSchema.parse(raw);

  // Independent drift pass — merge findings and take the MIN of agent-reported
  // and rule-based scores (never trust the agent to be harder on itself than
  // our heuristics).
  const independent = detectDrift(parsed.drafts, req.profile);
  const mergedScores: DraftPackage["voice_confidence_scores"] = {
    ...parsed.voice_confidence_scores,
  };
  for (const [format, score] of Object.entries(independent.scores)) {
    const agentScore = mergedScores[format as ContentFormat];
    if (typeof score !== "number") continue;
    mergedScores[format as ContentFormat] =
      typeof agentScore === "number" ? Math.min(agentScore, score) : score;
  }

  // Dedupe flags by (format, kind, detail) composite key.
  const flagKey = (f: (typeof parsed.drift_flags)[number]) =>
    `${f.format}::${f.kind}::${f.detail}`;
  const seen = new Set(parsed.drift_flags.map(flagKey));
  const mergedFlags = [...parsed.drift_flags];
  for (const flag of independent.flags) {
    const key = flagKey(flag);
    if (!seen.has(key)) {
      mergedFlags.push(flag);
      seen.add(key);
    }
  }

  return {
    ...parsed,
    voice_confidence_scores: mergedScores,
    drift_flags: mergedFlags,
  };
}
