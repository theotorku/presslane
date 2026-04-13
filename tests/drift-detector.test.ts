import { describe, it, expect } from "vitest";
import {
  DRIFT_THRESHOLD,
  detectDrift,
  formatsBelowThreshold,
  scoreDraft,
} from "../lib/drift-detector.js";
import type { DraftFormat } from "../types/draft.js";
import { makeProfile } from "./fixtures.js";

function newsletterDraft(body: string): DraftFormat {
  return {
    format: "newsletter",
    subject_line_variants: [
      { text: "A", type: "curiosity" },
      { text: "B", type: "benefit" },
      { text: "C", type: "pattern_interrupt" },
    ],
    preview_text: "",
    body,
    cta_placement: "end",
  };
}

describe("scoreDraft", () => {
  it("returns high confidence for a clean draft", () => {
    const profile = makeProfile();
    const draft = newsletterDraft("Here's the thing. Numbers matter. Short sentences rule.");
    const { score, flags } = scoreDraft(draft, profile);
    expect(score).toBeGreaterThanOrEqual(0.9);
    expect(flags).toHaveLength(0);
  });

  it("flags avoid_phrases with a large penalty", () => {
    const profile = makeProfile();
    // "unleash", "game-changer", "revolutionize" are all in avoid_phrases
    const draft = newsletterDraft("This will unleash your potential. A real game-changer.");
    const { score, flags } = scoreDraft(draft, profile);
    expect(score).toBeLessThan(DRIFT_THRESHOLD);
    expect(flags.some((f) => f.kind === "avoid_phrase_hit")).toBe(true);
  });

  it("flags rhythm mismatch when long sentences violate 'short' target", () => {
    const profile = makeProfile({
      voice: { ...makeProfile().voice, sentence_rhythm: "short" },
    });
    const draft = newsletterDraft(
      "This is an intentionally very long sentence that rambles on and on about many things without ever taking a breath because we want to test the rhythm detector and make sure it catches this clear mismatch.",
    );
    const { flags } = scoreDraft(draft, profile);
    expect(flags.some((f) => f.kind === "rhythm_mismatch")).toBe(true);
  });

  it("flags generic AI voice tells", () => {
    const profile = makeProfile();
    const draft = newsletterDraft(
      "Let's delve into how we can leverage cutting-edge tools to harness the power of growth.",
    );
    const { flags } = scoreDraft(draft, profile);
    expect(flags.some((f) => f.kind === "generic_ai_voice")).toBe(true);
  });

  it("case-insensitively detects avoid phrases", () => {
    const profile = makeProfile();
    const draft = newsletterDraft("This is a GAME-CHANGER for you.");
    const { flags } = scoreDraft(draft, profile);
    expect(flags.some((f) => f.kind === "avoid_phrase_hit")).toBe(true);
  });
});

describe("detectDrift", () => {
  it("aggregates scores and flags across all drafts", () => {
    const profile = makeProfile();
    const clean = newsletterDraft("Short. Direct. Clear.");
    const dirty = newsletterDraft("Unleash your potential with this game-changer.");
    const result = detectDrift([clean, dirty], profile);
    expect(result.scores.newsletter).toBeLessThan(1);
    expect(result.flags.length).toBeGreaterThan(0);
  });
});

describe("formatsBelowThreshold", () => {
  it("returns only formats scoring below the threshold", () => {
    const below = formatsBelowThreshold({
      newsletter: 0.6,
      linkedin_post: 0.85,
      email_sequence: 0.5,
    });
    expect(below.map(([f]) => f).sort()).toEqual(["email_sequence", "newsletter"]);
  });

  it("ignores undefined scores", () => {
    const below = formatsBelowThreshold({ newsletter: undefined });
    expect(below).toHaveLength(0);
  });
});
