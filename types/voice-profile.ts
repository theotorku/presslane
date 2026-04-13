import { z } from "zod";

/**
 * PXDL Voice Profile — Presslane's core data primitive.
 *
 * Stored per creator, versioned on every publish cycle, drift-detected on
 * every Turn 3 output. A better base model cannot replicate this without
 * the proprietary profile layer — it IS the moat.
 *
 * Source of truth: Agent.md.txt §3
 */

/**
 * A creator product referenced in the monetization section.
 * Maps a specific offering to its funnel stage and CTA destination.
 */
export const productRefSchema = z.object({
  /** Display name of the product (e.g. "Growth Operating System"). */
  name: z.string(),
  /** Product category — determines how Turn 4 formats recommendations. */
  type: z.enum(["course", "coaching", "community", "digital_product", "service"]),
  /** Price in USD. Used by Turn 4 for upsell conversion likelihood estimates. */
  price_point: z.number().nonnegative(),
  /** Where this product sits in the content funnel. */
  funnel_stage: z.enum(["awareness", "nurture", "conversion"]),
  /** Destination URL for CTA links. Empty string if no public URL yet. */
  cta_url: z.string().url().or(z.literal("")),
});
/** A creator product referenced in the monetization section. */
export type ProductRef = z.infer<typeof productRefSchema>;

/**
 * Maps content topics to funnel stages. Used by Turn 2 to classify briefs
 * and by Turn 3 to align CTAs to the correct funnel position.
 */
export const funnelStageMapSchema = z.object({
  /** Topics that attract new audience members. */
  awareness_topics: z.array(z.string()),
  /** Topics that deepen engagement with existing subscribers. */
  nurture_topics: z.array(z.string()),
  /** Topics that drive purchase decisions. */
  conversion_topics: z.array(z.string()),
});
/** Maps content topics to funnel stages (awareness, nurture, conversion). */
export type FunnelStageMap = z.infer<typeof funnelStageMapSchema>;

/**
 * Full PXDL Voice Profile schema. Each field group captures a different
 * facet of the creator's content fingerprint:
 *
 * - `identity` — who they are and who they serve
 * - `voice` — how they sound (the drift-detection target)
 * - `content_patterns` — structural preferences across formats
 * - `monetization` — products and funnel architecture
 * - `performance_signals` — historical engagement data for predictions
 */
export const pxdlVoiceProfileSchema = z.object({
  /** Unique creator identifier. Set by the runtime, not the agent. */
  creator_id: z.string().min(1),
  /** Monotonically increasing. Bumped by profile-versioner, never by agents. */
  version: z.number().int().positive(),
  /** ISO-8601 timestamp of last profile update. */
  last_updated: z.string(),

  /** Creator identity — who they are and who they write for. */
  identity: z.object({
    /** Creator's display name. */
    name: z.string(),
    /** Content niche (e.g. "B2B SaaS growth", "somatic healing"). */
    niche: z.string(),
    /** Description of the target reader/subscriber. */
    audience_description: z.string(),
    /** The "why" behind their content — what change they want to create. */
    content_mission: z.string(),
  }),

  /** Voice fingerprint — the primary drift-detection target. */
  voice: z.object({
    /** Descriptive adjectives (e.g. ["direct", "warm", "analytical"]). */
    tone_keywords: z.array(z.string()),
    /** Phrases the creator explicitly dislikes. Scanned absolutely in Turn 3. */
    avoid_phrases: z.array(z.string()),
    /** Recurring idioms, openers, sign-offs the creator wants preserved. */
    signature_phrases: z.array(z.string()),
    /** Typical sentence length pattern. Checked by drift-detector heuristics. */
    sentence_rhythm: z.enum(["short", "medium", "long", "mixed"]),
    /** Default narrative point of view. */
    pov_default: z.enum(["first", "second", "third"]),
    /** Humor style. "none" means zero levity — enforced in drift detection. */
    humor_register: z.enum(["none", "dry", "warm", "self-deprecating"]),
  }),

  /** Structural content preferences across formats. */
  content_patterns: z.object({
    /** How the creator typically opens newsletters (e.g. "contrarian opening stat"). */
    newsletter_hook_style: z.string(),
    /** CTA placement/style preference (e.g. "soft ask, one link only"). */
    cta_style: z.string(),
    /** Proportion of narrative vs. tactical content, 0-1. */
    story_ratio: z.number().min(0).max(1),
    /** Content structure preferences (e.g. ["numbered list", "case study"]). */
    preferred_formats: z.array(z.string()),
  }),

  /** Product catalog and funnel architecture. */
  monetization: z.object({
    /** All products/offerings the creator sells. */
    products: z.array(productRefSchema),
    /** Topic-to-funnel-stage mapping for content classification. */
    funnel_stage_map: funnelStageMapSchema,
    /** Topics that warrant a soft product mention in content. */
    upsell_trigger_topics: z.array(z.string()),
  }),

  /** Historical engagement data — fed by platform webhook integrations. */
  performance_signals: z.object({
    /** Topics that drove highest email open rates. */
    top_open_rate_topics: z.array(z.string()),
    /** Topics that drove highest link click rates. */
    top_click_topics: z.array(z.string()),
    /** Topics correlated with subscriber unsubscribes. */
    churn_risk_topics: z.array(z.string()),
    /** Date of last performance data aggregation. */
    last_benchmark_date: z.string(),
  }),
});
/** The full PXDL Voice Profile — Presslane's core data primitive. */
export type PXDLVoiceProfile = z.infer<typeof pxdlVoiceProfileSchema>;

/**
 * Voice Intake agent output — profile plus gaps array for fields that could
 * not be populated from the interview. The runtime decides whether to accept
 * the profile with gaps or loop back for more interview turns.
 */
export const voiceIntakeOutputSchema = pxdlVoiceProfileSchema.extend({
  gaps: z.array(z.string()).default([]),
});
export type VoiceIntakeOutput = z.infer<typeof voiceIntakeOutputSchema>;
