import type { DraftFormat } from "../types/draft.js";

/**
 * Platform-specific formatting helpers.
 *
 * The Turn 4 Publish Package agent owns final formatting, but this module
 * provides deterministic pre-formatters that the agent can rely on (e.g.
 * Beehiiv markdown conventions, LinkedIn line-break padding). Keeping these
 * in code rather than in prompt ensures consistency across creators.
 */

/**
 * Beehiiv uses standard markdown but truncates preview_text to 150 chars.
 * Subject lines render as the email subject with no markdown.
 */
export function truncatePreviewText(text: string, max = 150): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + "…";
}

/**
 * LinkedIn renders posts with preserved line breaks. Their web composer
 * inserts a blank line between paragraphs automatically; the API does not.
 * We double-newline paragraphs so the API path matches visual expectations.
 */
export function formatForLinkedin(body: string): string {
  return body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .join("\n\n");
}

/**
 * Twitter/X — split into 280-char chunks, preserving word boundaries.
 * Returns an array of tweet bodies, with thread numbering appended iff
 * the result is >1 tweet.
 */
export function formatForTwitterThread(body: string, maxLen = 270): string[] {
  const words = body.split(/\s+/).filter(Boolean);
  const tweets: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current.length === 0 ? word : `${current} ${word}`;
    if (next.length > maxLen) {
      if (current.length > 0) tweets.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current.length > 0) tweets.push(current);
  if (tweets.length <= 1) return tweets;
  return tweets.map((t, i) => `${t} (${i + 1}/${tweets.length})`);
}

/**
 * Kajabi/Teachable accept markdown. Course modules need to render learning
 * objectives as headers; this helper stitches the structured draft into
 * a single markdown document.
 */
export function formatCourseModuleMarkdown(draft: Extract<DraftFormat, { format: "course_module" }>): string {
  return [
    `## Learning objective`,
    draft.learning_objective,
    ``,
    `## Concept`,
    draft.concept_explanation,
    ``,
    `## Example`,
    draft.example,
    ``,
    `## Action step`,
    draft.action_step,
    ``,
    `---`,
    draft.transition_to_next,
  ].join("\n");
}

/**
 * Hash a content brief deterministically so the draft package can reference
 * the exact brief it was built from. Used for trace correlation.
 */
export function hashBrief(brief: unknown): string {
  // Deterministic JSON.stringify with sorted keys — lets the same brief hash
  // identically regardless of key insertion order from the agent.
  const sorted = sortKeys(brief);
  const json = JSON.stringify(sorted);
  // Tiny non-crypto hash — fine for trace correlation. Replace with SHA-256
  // if the ProPlan OS runtime requires stronger collision resistance.
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, sortKeys(v)] as const);
    return Object.fromEntries(entries);
  }
  return value;
}
