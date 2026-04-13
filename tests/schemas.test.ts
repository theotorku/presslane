import { describe, it, expect } from "vitest";
import { pxdlVoiceProfileSchema, voiceIntakeOutputSchema } from "../types/voice-profile.js";
import { contentBriefSchema } from "../types/brief.js";
import { draftPackageSchema } from "../types/draft.js";
import { publishPackageSchema } from "../types/publish.js";
import { makeProfile, makeBrief, makeDraftPackage } from "./fixtures.js";

describe("Zod schemas", () => {
  it("pxdlVoiceProfileSchema accepts the canonical fixture", () => {
    expect(() => pxdlVoiceProfileSchema.parse(makeProfile())).not.toThrow();
  });

  it("pxdlVoiceProfileSchema rejects missing identity block", () => {
    const bad = { ...makeProfile() } as Record<string, unknown>;
    delete bad.identity;
    expect(() => pxdlVoiceProfileSchema.parse(bad)).toThrow();
  });

  it("pxdlVoiceProfileSchema rejects story_ratio outside [0,1]", () => {
    const profile = makeProfile();
    profile.content_patterns.story_ratio = 1.5;
    expect(() => pxdlVoiceProfileSchema.parse(profile)).toThrow();
  });

  it("voiceIntakeOutputSchema defaults gaps to empty array", () => {
    const { gaps: _drop, ...profileOnly } = {
      ...makeProfile(),
      gaps: [] as string[],
    };
    const parsed = voiceIntakeOutputSchema.parse(profileOnly);
    expect(parsed.gaps).toEqual([]);
  });

  it("contentBriefSchema requires exactly 3 hook options", () => {
    const brief = makeBrief();
    const tooFew = { ...brief, hook_options: brief.hook_options.slice(0, 2) };
    expect(() => contentBriefSchema.parse(tooFew)).toThrow();
  });

  it("draftPackageSchema accepts a minimal newsletter draft", () => {
    expect(() => draftPackageSchema.parse(makeDraftPackage())).not.toThrow();
  });

  it("publishPackageSchema requires current_profile", () => {
    const pkg = {
      creator_id: "creator_test",
      newsletter: null,
      social_posts: [],
      course_module: null,
      performance_prediction: {
        funnel_stage_resonance: "high",
        rationale: "x",
        upsell_conversion_likelihood: "not_applicable",
        next_cycle_ab_test_topics: [],
      },
      profile_update_signal: {
        new_signature_phrases: [],
        phrases_to_avoid: [],
        recommend_version_bump: false,
        changelog: "",
      },
      review_required_flags: [],
    };
    expect(() => publishPackageSchema.parse(pkg)).toThrow();
  });
});
