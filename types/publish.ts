import { z } from "zod";
import { pxdlVoiceProfileSchema } from "./voice-profile.js";

/**
 * Publish Package — Turn 4 output. Distribution-ready assets with platform
 * metadata, performance prediction, and a profile_update_signal block that
 * the runtime uses to decide whether to bump the profile version.
 *
 * CRITICAL: Never auto-publishes. Returned for creator review.
 * Source of truth: Agent.md.txt §4 Turn 4
 */

/**
 * Newsletter distribution metadata — selected subject line, send time,
 * A/B test config, and platform segmentation tags.
 */
export const newsletterPublishSchema = z.object({
  /** Chosen subject line from the 3 variants generated in Turn 3. */
  final_subject_line: z.string(),
  /** Why this subject line was selected over the alternatives. */
  subject_line_reasoning: z.string(),
  /** ISO-8601 recommended send time based on audience and historical signals. */
  recommended_send_time_iso: z.string(),
  /** Optional A/B test setup. Null if no test is recommended this cycle. */
  ab_test: z.object({
    /** What's being tested — subject line or CTA. */
    variable: z.enum(["subject_line", "cta"]),
    /** Control variant text. */
    variant_a: z.string(),
    /** Test variant text. */
    variant_b: z.string(),
    /** What we expect to learn from this test. */
    hypothesis: z.string(),
  }).nullable(),
  /** Beehiiv / ConvertKit segmentation tags for targeted delivery. */
  platform_tags: z.array(z.string()),
});

/**
 * Social media post distribution metadata — platform-formatted body,
 * posting time, and cross-promotion scheduling notes.
 */
export const socialPublishSchema = z.object({
  /** Target social platform. */
  platform: z.enum(["linkedin", "twitter", "instagram"]),
  /** Platform-formatted body (e.g. LinkedIn double-newlines, Twitter threading). */
  formatted_body: z.string(),
  /** ISO-8601 recommended posting time for this platform. */
  recommended_post_time_iso: z.string(),
  /** Cross-promotion timing (e.g. "post 2 days after newsletter"). Null if standalone. */
  cross_promotion_note: z.string().nullable(),
});

/**
 * Course module distribution metadata — formatted for LMS import with
 * optional video script and a worksheet reflection prompt.
 */
export const coursePublishSchema = z.object({
  /** Target LMS platform. */
  platform: z.enum(["kajabi", "teachable", "circle"]),
  /** LMS-formatted body (markdown for Kajabi/Teachable). */
  formatted_body: z.string(),
  /** Video script outline if the creator records modules. Null if text-only. */
  video_script_outline: z.string().nullable(),
  /** One reflection question for the student worksheet. */
  worksheet_prompt: z.string(),
});

/**
 * Performance prediction for this content cycle — funnel resonance,
 * upsell likelihood, and recommended A/B test topics for the next cycle.
 */
export const performancePredictionSchema = z.object({
  /** How well this content will resonate at its funnel stage. */
  funnel_stage_resonance: z.enum(["high", "medium", "low"]),
  /** Explanation for the resonance prediction. */
  rationale: z.string(),
  /** Upsell conversion likelihood if upsell_flag was true. "not_applicable" otherwise. */
  upsell_conversion_likelihood: z.enum(["high", "medium", "low", "not_applicable"]),
  /** Topics to A/B test in the next content cycle based on performance_signals. */
  next_cycle_ab_test_topics: z.array(z.string()),
});

/**
 * Profile update recommendation from Turn 4. The runtime (not the agent)
 * decides whether to materialize these changes via profile-versioner.
 */
export const profileUpdateSignalSchema = z.object({
  /** New signature phrases surfaced during this content cycle. */
  new_signature_phrases: z.array(z.string()).default([]),
  /** Phrases that felt forced and should be moved to avoid_phrases. */
  phrases_to_avoid: z.array(z.string()).default([]),
  /** Whether the runtime should increment the profile version. */
  recommend_version_bump: z.boolean(),
  /** Free-text summary of what changed — persisted in the trace event. */
  changelog: z.string(),
});
/** Profile update signal — recommendation from Turn 4 to the runtime. */
export type ProfileUpdateSignal = z.infer<typeof profileUpdateSignalSchema>;

/**
 * The full Publish Package — Turn 4 output. Contains distribution-ready
 * assets across all platforms, performance predictions, profile update
 * recommendations, and review flags. Never auto-publishes.
 */
export const publishPackageSchema = z.object({
  /** Creator this package targets. */
  creator_id: z.string().min(1),
  /** Full current voice profile — echoed so the runtime can apply updates. */
  current_profile: pxdlVoiceProfileSchema,

  /** Newsletter distribution metadata. Null if newsletter wasn't in the brief. */
  newsletter: newsletterPublishSchema.nullable(),
  /** Social post metadata — one entry per platform. Empty if no social formats. */
  social_posts: z.array(socialPublishSchema).default([]),
  /** Course module metadata. Null if course wasn't in the brief. */
  course_module: coursePublishSchema.nullable(),

  /** AI-generated performance prediction for this content cycle. */
  performance_prediction: performancePredictionSchema,
  /** Recommendation for voice profile updates — runtime decides whether to apply. */
  profile_update_signal: profileUpdateSignalSchema,

  /**
   * Items flagged with [REVIEW REQUIRED] — content that deviates from the
   * brief or needs human approval before distribution.
   */
  review_required_flags: z.array(z.string()).default([]),
});
/** The full Publish Package — Turn 4 output. Never auto-publishes. */
export type PublishPackage = z.infer<typeof publishPackageSchema>;
