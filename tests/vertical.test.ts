import { describe, it, expect, beforeEach } from "vitest";
import { PresslaneVertical } from "../index.js";
import type { VerticalRuntime, RuntimeTrace, VoiceProfileStore } from "../lib/runtime-shim.js";
import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import type { DraftPackage } from "../types/draft.js";
import type { PublishPackage } from "../types/publish.js";
import { makeProfile, makeDraftPackage } from "./fixtures.js";

interface TraceEvent {
  level: "info" | "warn" | "error";
  event: string;
  context: Record<string, unknown>;
}

function makeRuntime(): { runtime: VerticalRuntime; traces: TraceEvent[]; profiles: Map<string, PXDLVoiceProfile> } {
  const traces: TraceEvent[] = [];
  const profiles = new Map<string, PXDLVoiceProfile>();
  const trace: RuntimeTrace = {
    async info(event, context) { traces.push({ level: "info", event, context: context ?? {} }); },
    async warn(event, context) { traces.push({ level: "warn", event, context: context ?? {} }); },
    async error(event, context) { traces.push({ level: "error", event, context: context ?? {} }); },
  };
  const voiceProfileStore: VoiceProfileStore = {
    async get(id) { return profiles.get(id) ?? null; },
    async put(p) { profiles.set(p.creator_id, p); },
  };
  return { runtime: { trace, voiceProfileStore }, traces, profiles };
}

describe("PresslaneVertical", () => {
  let harness: ReturnType<typeof makeRuntime>;
  let vertical: PresslaneVertical;

  beforeEach(() => {
    harness = makeRuntime();
    vertical = new PresslaneVertical(harness.runtime);
  });

  it("registers verticalId and turn map per spec §5", () => {
    expect(vertical.verticalId).toBe("presslane");
    expect(vertical.turns).toEqual({
      1: "voice-intake",
      2: "content-brief",
      3: "draft-generation",
      4: "publish-package",
    });
  });

  describe("Turn 1 — storeVoiceProfile", () => {
    it("persists the profile and emits a trace event", async () => {
      const profile = makeProfile({ version: 1 });
      await vertical.onTurnComplete(1, profile);
      expect(harness.profiles.get("creator_test")).toEqual(profile);
      expect(harness.traces).toContainEqual(
        expect.objectContaining({
          level: "info",
          event: "presslane.profile_stored",
        }),
      );
    });
  });

  describe("Turn 3 — checkDriftFlags", () => {
    it("emits drift warning when any format scores below 0.7", async () => {
      const draft: DraftPackage = makeDraftPackage({
        voice_confidence_scores: { newsletter: 0.5, linkedin_post: 0.9 },
      });
      await vertical.onTurnComplete(3, draft);
      const warn = harness.traces.find((t) => t.event === "presslane.drift_detected");
      expect(warn).toBeDefined();
      expect(warn?.level).toBe("warn");
      expect(warn?.context).toMatchObject({
        creator_id: "creator_test",
      });
    });

    it("does NOT emit when all formats score at/above threshold", async () => {
      const draft: DraftPackage = makeDraftPackage({
        voice_confidence_scores: { newsletter: 0.95, linkedin_post: 0.85 },
      });
      await vertical.onTurnComplete(3, draft);
      const warn = harness.traces.find((t) => t.event === "presslane.drift_detected");
      expect(warn).toBeUndefined();
    });
  });

  describe("Turn 4 — processProfileUpdateSignal", () => {
    const pkgWithSignal = (bump: boolean, phrases: string[] = []): PublishPackage => ({
      creator_id: "creator_test",
      current_profile: makeProfile({ version: 2 }),
      newsletter: null,
      social_posts: [],
      course_module: null,
      performance_prediction: {
        funnel_stage_resonance: "high",
        rationale: "Matches top open rate topics",
        upsell_conversion_likelihood: "medium",
        next_cycle_ab_test_topics: [],
      },
      profile_update_signal: {
        new_signature_phrases: phrases,
        phrases_to_avoid: [],
        recommend_version_bump: bump,
        changelog: "Test changelog",
      },
      review_required_flags: [],
    });

    it("bumps the profile and persists it when signal recommends", async () => {
      await vertical.onTurnComplete(4, pkgWithSignal(true, ["let's zoom out"]));
      const stored = harness.profiles.get("creator_test");
      expect(stored?.version).toBe(3);
      expect(stored?.voice.signature_phrases).toContain("let's zoom out");
      const info = harness.traces.find((t) => t.event === "presslane.profile_versioned");
      expect(info?.context).toMatchObject({ new_version: 3 });
    });

    it("is a no-op when recommend_version_bump is false", async () => {
      await vertical.onTurnComplete(4, pkgWithSignal(false));
      expect(harness.profiles.size).toBe(0);
      expect(harness.traces.find((t) => t.event === "presslane.profile_versioned")).toBeUndefined();
    });
  });

  describe("Turn 2 — no-op", () => {
    it("dispatches without error and without side effects", async () => {
      await vertical.onTurnComplete(2, { ignored: true });
      expect(harness.profiles.size).toBe(0);
      expect(harness.traces).toHaveLength(0);
    });
  });
});
