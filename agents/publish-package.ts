import {
  publishPackageSchema,
  type PublishPackage,
} from "../types/publish.js";
import type { DraftPackage } from "../types/draft.js";
import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import {
  extractText,
  getAnthropicClient,
  loadSystemPrompt,
  modelForTurn,
  parseJsonResponse,
} from "../lib/client.js";

/**
 * Turn 4 — Publish Package Agent.
 *
 * Finalizes a DraftPackage into distribution-ready assets with platform
 * metadata, performance predictions, and a profile_update_signal block.
 *
 * CRITICAL: Never auto-publishes. Returns the package for creator review.
 * The runtime consumes profile_update_signal to decide whether to bump the
 * voice profile version.
 */

/**
 * Input for the Publish Package agent. Combines the creator's voice profile,
 * completed draft package, publishing platform preferences, and optional
 * schedule context to produce distribution-ready assets.
 */
export interface PublishPackageRequest {
  /** The creator's current PXDL Voice Profile (output from Turn 1). */
  profile: PXDLVoiceProfile;
  /** Completed DraftPackage from Turn 3 (with drift flags and confidence scores). */
  draft: DraftPackage;
  /**
   * Publishing platforms the creator uses. Informs how the agent formats
   * output, selects metadata tags, and generates platform-specific variants.
   */
  platforms: {
    /** Email newsletter platform (Beehiiv, ConvertKit, or Substack). */
    newsletter?: "beehiiv" | "convertkit" | "substack";
    /** Social media platforms to format posts for. */
    social?: Array<"linkedin" | "twitter" | "instagram">;
    /** Course/LMS platform for module formatting. */
    course?: "kajabi" | "teachable" | "circle";
  };
  /** Optional schedule hint (e.g. "newsletter typically sends Tuesday 9am ET"). */
  schedule_context?: string;
}

export async function runPublishPackage(
  req: PublishPackageRequest,
): Promise<PublishPackage> {
  const systemPrompt = await loadSystemPrompt("publish-package");
  const client = getAnthropicClient();

  const userMessage = [
    "VOICE PROFILE:",
    JSON.stringify(req.profile, null, 2),
    "",
    "DRAFT PACKAGE:",
    JSON.stringify(req.draft, null, 2),
    "",
    "PLATFORMS:",
    JSON.stringify(req.platforms, null, 2),
    "",
    "SCHEDULE CONTEXT:",
    req.schedule_context ?? "(none provided)",
    "",
    "INSTRUCTIONS:",
    "- Return a PublishPackage JSON matching types/publish.ts.",
    `- Set creator_id="${req.profile.creator_id}".`,
    "- Echo the full current voice profile into current_profile.",
    "- Populate profile_update_signal with recommend_version_bump + changelog.",
    "- Flag any content deviating from the brief with [REVIEW REQUIRED] in",
    "  review_required_flags.",
    "- Return ONLY valid JSON — no prose, no markdown, no code fences.",
  ].join("\n");

  const msg = await client.messages.create({
    model: modelForTurn("publish-package"),
    max_tokens: 6144,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  });

  const text = extractText(msg);
  const raw = parseJsonResponse<Record<string, unknown>>(text);

  // Hydrate runtime-owned fields.
  if (!raw.creator_id) raw.creator_id = req.profile.creator_id;
  if (!raw.current_profile) raw.current_profile = req.profile;
  if (!Array.isArray(raw.social_posts)) raw.social_posts = [];
  if (!Array.isArray(raw.review_required_flags)) raw.review_required_flags = [];

  return publishPackageSchema.parse(raw);
}
