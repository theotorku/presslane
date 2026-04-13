import { z } from "zod";
import { contentFormatSchema } from "./brief.js";

/**
 * Draft Package — Turn 3 output. Production-ready drafts for each requested
 * format, voice-matched to the creator's PXDL profile, with drift audit.
 *
 * Source of truth: Agent.md.txt §4 Turn 3
 */

/**
 * Newsletter draft — 400-800 words with 3 subject line variants and a
 * preview text snippet. Format rules per Agent.md.txt §4 Turn 3.
 */
export const newsletterDraftSchema = z.object({
  format: z.literal("newsletter"),
  /** 3 subject line variants: curiosity, benefit, pattern interrupt. */
  subject_line_variants: z.array(z.object({
    /** The subject line text. */
    text: z.string(),
    /** Subject line strategy type. */
    type: z.enum(["curiosity", "benefit", "pattern_interrupt"]),
  })).length(3),
  /** Email preview/preheader text. */
  preview_text: z.string(),
  /** Newsletter body (intro + 3-5 sections + CTA). Target: 400-800 words. */
  body: z.string(),
  /** Where the CTA appears in the body (e.g. "end", "after section 3"). */
  cta_placement: z.string(),
});
/** Newsletter draft with subject line variants and preview text. */
export type NewsletterDraft = z.infer<typeof newsletterDraftSchema>;

/**
 * LinkedIn post draft — hook line + short body (150-300 words) + CTA.
 * No hashtags unless the voice profile explicitly includes them.
 */
export const linkedinPostDraftSchema = z.object({
  format: z.literal("linkedin_post"),
  /** Standalone, scroll-stopping opening line. */
  hook_line: z.string(),
  /** Post body, 150-300 words. */
  body: z.string(),
  /** Single CTA at the close. */
  cta: z.string(),
});
/** LinkedIn post draft with hook line and CTA. */
export type LinkedinPostDraft = z.infer<typeof linkedinPostDraftSchema>;

/**
 * Course module draft — structured for Kajabi/Teachable/Circle import.
 * Includes a learning objective, concept explanation, example, action step,
 * and transition text to the next module.
 */
export const courseModuleDraftSchema = z.object({
  format: z.literal("course_module"),
  /** What the student will be able to do after this module. */
  learning_objective: z.string(),
  /** Student-facing concept explanation. */
  concept_explanation: z.string(),
  /** One illustrative example or case study. */
  example: z.string(),
  /** One concrete action step for the student. */
  action_step: z.string(),
  /** Bridging text connecting this module to the next. */
  transition_to_next: z.string(),
});
/** Course module draft structured for LMS import. */
export type CourseModuleDraft = z.infer<typeof courseModuleDraftSchema>;

/**
 * Email draft (nurture or conversion) — 200-400 words with subject,
 * preview text, body, and a single CTA.
 */
export const emailDraftSchema = z.object({
  format: z.literal("email_sequence"),
  /** Email subject line. */
  subject: z.string(),
  /** Email preview/preheader text. */
  preview_text: z.string(),
  /** Email body, 200-400 words. */
  body: z.string(),
  /** Single CTA with link placement per the profile's cta_style. */
  cta: z.string(),
});
/** Email draft for nurture or conversion sequences. */
export type EmailDraft = z.infer<typeof emailDraftSchema>;

/**
 * Generic draft for formats without specialized structure (landing page
 * sections, Twitter posts, Instagram captions).
 */
export const genericDraftSchema = z.object({
  /** The output format — landing_page_section, twitter_post, or instagram_caption. */
  format: z.enum(["landing_page_section", "twitter_post", "instagram_caption"]),
  /** Draft content body. */
  body: z.string(),
  /** Optional CTA (not all formats need one). */
  cta: z.string().optional(),
});
/** Generic draft for landing pages, tweets, and Instagram captions. */
export type GenericDraft = z.infer<typeof genericDraftSchema>;

/**
 * Discriminated union of all draft formats. The `format` field determines
 * which shape the draft takes. Use a switch/case on `draft.format` to
 * narrow the type.
 */
export const draftFormatSchema = z.discriminatedUnion("format", [
  newsletterDraftSchema,
  linkedinPostDraftSchema,
  courseModuleDraftSchema,
  emailDraftSchema,
  genericDraftSchema,
]);
/** Any single draft — discriminated union on the `format` field. */
export type DraftFormat = z.infer<typeof draftFormatSchema>;

/**
 * A drift flag raised by the agent self-audit or the independent
 * rule-based drift detector. Each flag identifies a specific voice
 * fidelity issue in a specific format.
 */
export const driftFlagSchema = z.object({
  /** Which format the drift was detected in. */
  format: contentFormatSchema,
  /** Category of drift. See lib/drift-detector.ts for heuristic details. */
  kind: z.enum([
    "avoid_phrase_hit",
    "rhythm_mismatch",
    "humor_mismatch",
    "pov_mismatch",
    "cta_style_mismatch",
    "generic_ai_voice",
  ]),
  /** Human-readable description of the specific issue found. */
  detail: z.string(),
});
/** A voice drift flag — format, category, and description. */
export type DriftFlag = z.infer<typeof driftFlagSchema>;

/**
 * The full Draft Package — Turn 3 output. Contains all generated drafts,
 * per-format confidence scores, drift flags, and a brief hash for trace
 * correlation. At least 1 draft required.
 */
export const draftPackageSchema = z.object({
  /** Creator this draft targets. Must match the profile's creator_id. */
  creator_id: z.string().min(1),
  /** Profile version drafts were generated against (for trace correlation). */
  profile_version: z.number().int().positive(),
  /** Deterministic FNV-1a hash of the brief — links draft back to its brief in traces. */
  brief_hash: z.string(),
  /** Generated drafts — at least one, one per requested format. */
  drafts: z.array(draftFormatSchema).min(1),
  /**
   * Per-format voice confidence (0-1). Final score is min(agent, rules).
   * Anything below 0.7 triggers drift escalation in
   * PresslaneVertical.checkDriftFlags via runtime.trace.warn.
   */
  voice_confidence_scores: z.record(contentFormatSchema, z.number().min(0).max(1)),
  /** Drift flags from both agent self-audit and independent rule-based pass. */
  drift_flags: z.array(driftFlagSchema).default([]),
});
/** The full Draft Package — Turn 3 output with drafts, scores, and drift flags. */
export type DraftPackage = z.infer<typeof draftPackageSchema>;
