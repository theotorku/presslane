import {
  contentBriefSchema,
  type ContentBrief,
  type ContentFormat,
} from "../types/brief.js";
import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import {
  extractText,
  getAnthropicClient,
  loadSystemPrompt,
  modelForTurn,
  parseJsonResponse,
} from "../lib/client.js";

/**
 * Turn 2 — Content Brief Agent.
 *
 * Single-shot transformation: (profile, raw topic) → ContentBrief.
 * Unlike Voice Intake, this turn does not interview — it either emits a
 * brief or asks one clarifying question if the topic is ambiguous.
 */

/**
 * Input for the Content Brief agent. Combines the creator's voice profile
 * with a raw topic idea and the desired output formats. If the topic is
 * too ambiguous for a brief, the agent returns a clarification question
 * instead of a brief.
 */
export interface ContentBriefRequest {
  /** The creator's current PXDL Voice Profile (output from Turn 1). */
  profile: PXDLVoiceProfile;
  /** Raw topic or content idea from the creator (e.g. "Why growth hires fail"). */
  topic: string;
  /** Desired output formats. The agent derives primary vs. secondary from this list. */
  requested_formats: ContentFormat[];
}

export type ContentBriefResult =
  | { kind: "brief"; brief: ContentBrief }
  | { kind: "clarification"; question: string };

export async function runContentBrief(
  req: ContentBriefRequest,
): Promise<ContentBriefResult> {
  const systemPrompt = await loadSystemPrompt("content-brief");
  const client = getAnthropicClient();

  const userMessage = [
    "VOICE PROFILE:",
    JSON.stringify(req.profile, null, 2),
    "",
    "RAW TOPIC:",
    req.topic,
    "",
    "REQUESTED FORMATS:",
    JSON.stringify(req.requested_formats),
    "",
    "INSTRUCTIONS:",
    "- If the topic is ambiguous, return JSON {\"clarification\": \"<one question>\"}.",
    "- Otherwise return a ContentBrief JSON object matching types/brief.ts.",
    `- Set creator_id="${req.profile.creator_id}" and profile_version=${req.profile.version}.`,
    "- Return ONLY valid JSON — no prose, no markdown, no code fences.",
  ].join("\n");

  const msg = await client.messages.create({
    model: modelForTurn("content-brief"),
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  });

  const text = extractText(msg);
  const raw = parseJsonResponse<Record<string, unknown>>(text);

  if (typeof raw.clarification === "string") {
    return { kind: "clarification", question: raw.clarification };
  }

  // Fill required defaults the agent may omit.
  if (!raw.creator_id) raw.creator_id = req.profile.creator_id;
  if (!raw.profile_version) raw.profile_version = req.profile.version;
  if (!Array.isArray(raw.deviations)) raw.deviations = [];

  const brief = contentBriefSchema.parse(raw);
  return { kind: "brief", brief };
}
