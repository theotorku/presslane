import { describe, it, expect } from "vitest";
import { applyUpdateSignal } from "../lib/profile-versioner.js";
import type { ProfileUpdateSignal } from "../types/publish.js";
import { makeProfile } from "./fixtures.js";

const fixedClock = () => "2026-04-01T12:00:00.000Z";

function signal(over: Partial<ProfileUpdateSignal> = {}): ProfileUpdateSignal {
  return {
    new_signature_phrases: [],
    phrases_to_avoid: [],
    recommend_version_bump: false,
    changelog: "",
    ...over,
  };
}

describe("applyUpdateSignal", () => {
  it("is a no-op when recommend_version_bump is false", () => {
    const current = makeProfile({ version: 3 });
    const result = applyUpdateSignal(current, signal(), fixedClock);
    expect(result.bumped).toBe(false);
    expect(result.profile).toBe(current);
    expect(result.profile.version).toBe(3);
  });

  it("increments version and updates timestamp on bump with changes", () => {
    const current = makeProfile({ version: 2 });
    const result = applyUpdateSignal(
      current,
      signal({
        recommend_version_bump: true,
        new_signature_phrases: ["let's zoom out"],
        changelog: "Added new opener",
      }),
      fixedClock,
    );
    expect(result.bumped).toBe(true);
    expect(result.profile.version).toBe(3);
    expect(result.profile.last_updated).toBe("2026-04-01T12:00:00.000Z");
    expect(result.profile.voice.signature_phrases).toContain("let's zoom out");
    expect(result.changelog).toContain("+1 signature phrase");
  });

  it("dedupes new signature phrases case-insensitively", () => {
    const current = makeProfile();
    const existingCount = current.voice.signature_phrases.length;
    const result = applyUpdateSignal(
      current,
      signal({
        recommend_version_bump: true,
        new_signature_phrases: ["HERE'S THE THING", "let's talk numbers"],
        changelog: "Dedup test",
      }),
      fixedClock,
    );
    expect(result.profile.voice.signature_phrases).toHaveLength(existingCount);
  });

  it("promotes phrases_to_avoid and removes them from signature_phrases", () => {
    const current = makeProfile({
      voice: {
        ...makeProfile().voice,
        signature_phrases: ["here's the thing", "deep dive"],
      },
    });
    const result = applyUpdateSignal(
      current,
      signal({
        recommend_version_bump: true,
        phrases_to_avoid: ["Deep Dive"],
        changelog: "Demoted deep dive",
      }),
      fixedClock,
    );
    expect(result.profile.voice.avoid_phrases).toContain("Deep Dive");
    expect(result.profile.voice.signature_phrases).not.toContain("deep dive");
  });

  it("bumps version with empty payload if signal insists", () => {
    const current = makeProfile({ version: 1 });
    const result = applyUpdateSignal(
      current,
      signal({ recommend_version_bump: true, changelog: "Quarterly refresh" }),
      fixedClock,
    );
    expect(result.bumped).toBe(true);
    expect(result.profile.version).toBe(2);
    expect(result.changelog).toContain("Quarterly refresh");
  });
});
