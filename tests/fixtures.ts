import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import type { ContentBrief } from "../types/brief.js";
import type { DraftPackage } from "../types/draft.js";

/**
 * Shared test fixtures — a minimal but valid voice profile and downstream
 * artifacts. Keep these in sync with the Zod schemas.
 */

export function makeProfile(overrides: Partial<PXDLVoiceProfile> = {}): PXDLVoiceProfile {
  return {
    creator_id: "creator_test",
    version: 1,
    last_updated: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Creator",
      niche: "B2B SaaS growth",
      audience_description: "Early-stage founders doing their own marketing.",
      content_mission: "Make growth feel operational, not vibes-based.",
    },
    voice: {
      tone_keywords: ["direct", "warm", "analytical"],
      avoid_phrases: ["unleash", "game-changer", "revolutionize"],
      signature_phrases: ["here's the thing", "let's talk numbers"],
      sentence_rhythm: "short",
      pov_default: "first",
      humor_register: "dry",
    },
    content_patterns: {
      newsletter_hook_style: "contrarian opening stat",
      cta_style: "soft ask, one link only",
      story_ratio: 0.4,
      preferred_formats: ["newsletter", "linkedin_post"],
    },
    monetization: {
      products: [
        {
          name: "Growth Operating System",
          type: "course",
          price_point: 499,
          funnel_stage: "conversion",
          cta_url: "https://example.com/gos",
        },
      ],
      funnel_stage_map: {
        awareness_topics: ["growth mindset"],
        nurture_topics: ["channel experiments"],
        conversion_topics: ["hiring a growth lead"],
      },
      upsell_trigger_topics: ["hiring a growth lead"],
    },
    performance_signals: {
      top_open_rate_topics: ["contrarian takes"],
      top_click_topics: ["case studies"],
      churn_risk_topics: [],
      last_benchmark_date: "2026-01-01",
    },
    ...overrides,
  };
}

export function makeBrief(overrides: Partial<ContentBrief> = {}): ContentBrief {
  return {
    creator_id: "creator_test",
    profile_version: 1,
    core_angle: "Why most growth hires fail in the first 90 days",
    target_reader_moment: "Just signed an offer letter for a growth lead.",
    funnel_stage: "conversion",
    primary_format: "newsletter",
    secondary_formats: ["linkedin_post"],
    hook_options: [
      { text: "78% of growth hires miss their first quarter target.", type: "stat" },
      { text: "My first growth hire lasted 11 weeks.", type: "story" },
      { text: "Everyone says to hire T-shaped — that's wrong.", type: "contrarian" },
    ],
    structural_outline: [
      {
        heading: "The 90-day trap",
        intent: "Set up the stakes",
        key_points: ["Most hires can't find the metric that matters", "Founders don't protect them"],
      },
    ],
    cta: "Grab the Growth Operating System course if you want the full playbook.",
    upsell_flag: true,
    upsell_product_name: "Growth Operating System",
    estimated_read_time_minutes: 4,
    deviations: [],
    ...overrides,
  };
}

export function makeDraftPackage(overrides: Partial<DraftPackage> = {}): DraftPackage {
  return {
    creator_id: "creator_test",
    profile_version: 1,
    brief_hash: "abcd1234",
    drafts: [
      {
        format: "newsletter",
        subject_line_variants: [
          { text: "Why growth hires fail", type: "curiosity" },
          { text: "Protect your growth hire", type: "benefit" },
          { text: "Your new growth lead is already failing", type: "pattern_interrupt" },
        ],
        preview_text: "Here's the thing. Most growth hires are set up to lose.",
        body: "Here's the thing. Let's talk numbers. 78% miss quarter one.",
        cta_placement: "end",
      },
    ],
    voice_confidence_scores: { newsletter: 0.9 },
    drift_flags: [],
    ...overrides,
  };
}
