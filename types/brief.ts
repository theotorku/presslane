import { z } from "zod";

/**
 * Content Brief — Turn 2 output. A complete creative and strategic spec
 * that the Draft Agent executes against. Every element must be traceable
 * to the Voice Profile; unavoidable deviations get a [DEVIATION] flag.
 *
 * Source of truth: Agent.md.txt §4 Turn 2
 */

/** Content funnel position — used to align CTAs and classify content purpose. */
export const funnelStageSchema = z.enum(["awareness", "nurture", "conversion"]);
/** Content funnel position: awareness, nurture, or conversion. */
export type FunnelStage = z.infer<typeof funnelStageSchema>;

/**
 * All content output formats Presslane supports. The brief's primary_format
 * determines the main output; secondary_formats get additional drafts.
 */
export const contentFormatSchema = z.enum([
  "newsletter",
  "linkedin_post",
  "course_module",
  "email_sequence",
  "landing_page_section",
  "twitter_post",
  "instagram_caption",
]);
/** A content output format (newsletter, linkedin_post, etc.). */
export type ContentFormat = z.infer<typeof contentFormatSchema>;

/**
 * An opening hook option. The Content Brief agent generates exactly 3,
 * each labeled by type so the creator can choose the best opener.
 */
export const hookOptionSchema = z.object({
  /** The hook text, written in the creator's voice. */
  text: z.string(),
  /** Hook strategy — stat, story, contrarian statement, or question. */
  type: z.enum(["stat", "story", "contrarian", "question"]),
});
/** An opening hook option with a labeled strategy type. */
export type HookOption = z.infer<typeof hookOptionSchema>;

/**
 * A section in the content outline. Captures structure without prose —
 * the Draft Agent fills in the actual content.
 */
export const outlineSectionSchema = z.object({
  /** Section heading (may appear in final output depending on format). */
  heading: z.string(),
  /** What this section accomplishes — not full prose, just the intent. */
  intent: z.string(),
  /** Bullet points to cover in this section. */
  key_points: z.array(z.string()),
});
/** A section in the structural outline (heading, intent, key points). */
export type OutlineSection = z.infer<typeof outlineSectionSchema>;

/**
 * The full Content Brief schema — Turn 2 output. Contains everything the
 * Draft Agent needs to produce voice-matched content without further input.
 * Exactly 3 hook options required. At least 1 outline section required.
 */
export const contentBriefSchema = z.object({
  /** Creator this brief targets. Must match the profile's creator_id. */
  creator_id: z.string().min(1),
  /** Profile version this brief was generated against (for trace correlation). */
  profile_version: z.number().int().positive(),

  /** The specific take, not the topic. "How I lost a $50K client" not "client retention". */
  core_angle: z.string(),
  /** What the reader is experiencing right now that makes this content timely. */
  target_reader_moment: z.string(),
  /** Where this content sits in the funnel — drives CTA and upsell logic. */
  funnel_stage: funnelStageSchema,
  /** Main output format for this brief. */
  primary_format: contentFormatSchema,
  /** Additional formats to generate alongside the primary. */
  secondary_formats: z.array(contentFormatSchema),
  /** Exactly 3 opening hooks in the creator's voice, labeled by strategy type. */
  hook_options: z.array(hookOptionSchema).length(3),
  /** Section-by-section skeleton — structure without prose. */
  structural_outline: z.array(outlineSectionSchema).min(1),
  /** Single, specific CTA aligned to funnel stage and voice profile CTA style. */
  cta: z.string(),
  /** True if the topic appears in the profile's upsell_trigger_topics. */
  upsell_flag: z.boolean(),
  /** Product name to soft-mention if upsell_flag is true; null otherwise. */
  upsell_product_name: z.string().nullable(),
  /** Predicted reading time for the primary format, in minutes. */
  estimated_read_time_minutes: z.number().positive(),

  /**
   * Deviations from the voice profile with reasoning. The Turn 2 prompt
   * requires every brief element to be traceable to the profile; unavoidable
   * deviations are flagged here with a [DEVIATION] label and explanation.
   */
  deviations: z.array(z.object({
    /** Which brief field deviated from the profile. */
    field: z.string(),
    /** Why the deviation was necessary. */
    reason: z.string(),
  })).default([]),
});
/** The full Content Brief — Turn 2 output. */
export type ContentBrief = z.infer<typeof contentBriefSchema>;
