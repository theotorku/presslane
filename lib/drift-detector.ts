import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import type { DraftFormat, DriftFlag } from "../types/draft.js";
import type { ContentFormat } from "../types/brief.js";

/**
 * Drift detection — deterministic, rule-based voice checks.
 *
 * The Draft Generation agent self-audits in-prompt, but we run an independent
 * pass here to catch cases where the agent's self-scoring is optimistic. This
 * layer is what PresslaneVertical.checkDriftFlags trusts.
 *
 * Threshold: anything below 0.7 escalates to the operator dashboard via
 * runtime.trace.warn("presslane.drift_detected", ...).
 */

export const DRIFT_THRESHOLD = 0.7;

export interface DriftCheckResult {
  /** Per-format confidence (0-1). */
  scores: Partial<Record<ContentFormat, number>>;
  flags: DriftFlag[];
}

/** Extract all prose body text from a draft, for phrase scanning. */
function extractBody(draft: DraftFormat): string {
  switch (draft.format) {
    case "newsletter":
      return [
        ...draft.subject_line_variants.map((v) => v.text),
        draft.preview_text,
        draft.body,
      ].join("\n");
    case "linkedin_post":
      return [draft.hook_line, draft.body, draft.cta].join("\n");
    case "course_module":
      return [
        draft.learning_objective,
        draft.concept_explanation,
        draft.example,
        draft.action_step,
        draft.transition_to_next,
      ].join("\n");
    case "email_sequence":
      return [draft.subject, draft.preview_text, draft.body, draft.cta].join("\n");
    default:
      return [draft.body, draft.cta ?? ""].join("\n");
  }
}

function countAvoidPhraseHits(body: string, avoidPhrases: string[]): string[] {
  const lowered = body.toLowerCase();
  const hits: string[] = [];
  for (const phrase of avoidPhrases) {
    if (phrase.length === 0) continue;
    if (lowered.includes(phrase.toLowerCase())) {
      hits.push(phrase);
    }
  }
  return hits;
}

/**
 * Extremely lightweight rhythm estimate — average sentence length in words.
 * Not a substitute for the agent's holistic self-audit, but catches gross
 * mismatches (e.g. profile says "short" but output averages 30 words/sentence).
 */
function estimateRhythmFit(body: string, target: PXDLVoiceProfile["voice"]["sentence_rhythm"]): {
  fit: boolean;
  avgWords: number;
} {
  const sentences = body
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length === 0) return { fit: true, avgWords: 0 };
  const totalWords = sentences.reduce(
    (sum, s) => sum + s.split(/\s+/).filter(Boolean).length,
    0,
  );
  const avgWords = totalWords / sentences.length;

  const fit = (() => {
    switch (target) {
      case "short": return avgWords <= 14;
      case "medium": return avgWords >= 10 && avgWords <= 22;
      case "long": return avgWords >= 18;
      case "mixed": return true; // mixed is always permissible
    }
  })();

  return { fit, avgWords };
}

/**
 * Generic-AI-voice heuristic: flag stock phrases that LLMs over-use and
 * that almost never survive a real creator's voice edit pass.
 */
const GENERIC_AI_TELLS = [
  "in today's fast-paced world",
  "in the realm of",
  "in this blog post",
  "it's important to note",
  "delve into",
  "unleash your",
  "unlock the power of",
  "harness the power of",
  "navigate the complexities",
  "game-changer",
  "revolutionize",
  "cutting-edge",
  "leverage",
  "utilize",
];

function countGenericTells(body: string): string[] {
  const lowered = body.toLowerCase();
  return GENERIC_AI_TELLS.filter((phrase) => lowered.includes(phrase));
}

/**
 * Score a single draft against a voice profile. Returns a confidence in
 * [0, 1] and any drift flags that fired.
 */
export function scoreDraft(
  draft: DraftFormat,
  profile: PXDLVoiceProfile,
): { score: number; flags: DriftFlag[] } {
  const body = extractBody(draft);
  const flags: DriftFlag[] = [];
  let score = 1.0;

  // Format key used in flags — course_module discriminator maps to ContentFormat directly,
  // but the generic schema uses a narrowed enum so we cast here.
  const formatKey = draft.format as ContentFormat;

  // Hard failures — any avoid_phrase hit is an immediate large penalty. The
  // spec says "Honor the avoid_phrases list absolutely" so we're strict.
  const avoidHits = countAvoidPhraseHits(body, profile.voice.avoid_phrases);
  for (const hit of avoidHits) {
    flags.push({
      format: formatKey,
      kind: "avoid_phrase_hit",
      detail: `Output contains banned phrase: "${hit}"`,
    });
    score -= 0.25;
  }

  // Rhythm mismatch — moderate penalty.
  const rhythm = estimateRhythmFit(body, profile.voice.sentence_rhythm);
  if (!rhythm.fit) {
    flags.push({
      format: formatKey,
      kind: "rhythm_mismatch",
      detail: `Target rhythm "${profile.voice.sentence_rhythm}" but avg sentence length is ${rhythm.avgWords.toFixed(1)} words`,
    });
    score -= 0.15;
  }

  // Humor register — if profile says "none", any joke-like pattern is suspect.
  // We don't try to detect jokes semantically; the agent's self-audit owns this.
  // Only hard case: humor_register === "none" but output contains exclamation-heavy
  // cadence (>=3 exclamations), which is almost never the right register for "none".
  if (profile.voice.humor_register === "none") {
    const exclamations = (body.match(/!/g) ?? []).length;
    if (exclamations >= 3) {
      flags.push({
        format: formatKey,
        kind: "humor_mismatch",
        detail: `humor_register is "none" but output has ${exclamations} exclamation marks`,
      });
      score -= 0.1;
    }
  }

  // Generic AI voice tells — small per-hit penalty, bounded.
  const tells = countGenericTells(body);
  if (tells.length > 0) {
    flags.push({
      format: formatKey,
      kind: "generic_ai_voice",
      detail: `Found ${tells.length} stock AI phrase(s): ${tells.slice(0, 3).join(", ")}`,
    });
    score -= Math.min(0.2, tells.length * 0.05);
  }

  return { score: Math.max(0, Math.min(1, score)), flags };
}

/**
 * Score every draft in a package. Called by PresslaneVertical.checkDriftFlags
 * as an independent verification of agent-reported confidence scores.
 */
export function detectDrift(
  drafts: DraftFormat[],
  profile: PXDLVoiceProfile,
): DriftCheckResult {
  const scores: Partial<Record<ContentFormat, number>> = {};
  const flags: DriftFlag[] = [];
  for (const draft of drafts) {
    const { score, flags: draftFlags } = scoreDraft(draft, profile);
    scores[draft.format as ContentFormat] = score;
    flags.push(...draftFlags);
  }
  return { scores, flags };
}

/**
 * Identify which formats fell below the drift threshold. PresslaneVertical
 * passes these to runtime.trace.warn for operator dashboard escalation.
 */
export function formatsBelowThreshold(
  scores: Partial<Record<ContentFormat, number>>,
  threshold = DRIFT_THRESHOLD,
): Array<[ContentFormat, number]> {
  return Object.entries(scores)
    .filter((entry): entry is [ContentFormat, number] => {
      const [, score] = entry;
      return typeof score === "number" && score < threshold;
    });
}
