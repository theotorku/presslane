import { VerticalBase, type VerticalRuntime } from "./lib/runtime-shim.js";
import type { PXDLVoiceProfile } from "./types/voice-profile.js";
import type { DraftPackage } from "./types/draft.js";
import type { PublishPackage } from "./types/publish.js";
import { DRIFT_THRESHOLD, formatsBelowThreshold } from "./lib/drift-detector.js";
import { applyUpdateSignal } from "./lib/profile-versioner.js";

// ─── Agent exports (thin wrappers so ProPlan OS runner can import them) ───
export { VoiceIntakeAgent } from "./agents/voice-intake.js";
export { runContentBrief } from "./agents/content-brief.js";
export { runDraftGeneration } from "./agents/draft-generation.js";
export { runPublishPackage } from "./agents/publish-package.js";

// ─── Type re-exports for downstream consumers ───
export type {
  PXDLVoiceProfile,
  ProductRef,
  FunnelStageMap,
  VoiceIntakeOutput,
} from "./types/voice-profile.js";
export type { ContentBrief, ContentFormat, FunnelStage, HookOption } from "./types/brief.js";
export type { DraftPackage, DraftFormat, DriftFlag } from "./types/draft.js";
export type { PublishPackage, ProfileUpdateSignal } from "./types/publish.js";

// ─── Runtime shim exports — ProPlan OS swaps these at integration time ───
export { VerticalBase, createInMemoryRuntime } from "./lib/runtime-shim.js";
export type { VerticalRuntime, RuntimeTrace, VoiceProfileStore } from "./lib/runtime-shim.js";

/**
 * PresslaneVertical — ProPlan OS registration for Vertical #2.
 *
 * Source of truth: Agent.md.txt §5. The ProPlan OS runner calls
 * `onTurnComplete(turn, output)` after each turn's agent returns; this class
 * dispatches to per-turn handlers that persist the voice profile, detect
 * drift, and process profile update signals.
 *
 * To drop into ProPlan OS production:
 *   1. Change `./lib/runtime-shim.js` import to the real `../../runtime/vertical-base`.
 *   2. Register the class via the ProPlan OS vertical registry.
 *   3. Remove lib/runtime-shim.ts from the package (keep only for local tests).
 */
export class PresslaneVertical extends VerticalBase {
  override verticalId = "presslane";
  override version = "1.0.0";

  override turns: Record<number, string> = {
    1: "voice-intake",
    2: "content-brief",
    3: "draft-generation",
    4: "publish-package",
  };

  constructor(runtime: VerticalRuntime) {
    super(runtime);
  }

  /**
   * Called by ProPlan OS runner on turn completion. Dispatches to per-turn
   * handlers. Turn 2 (brief) has no side-effects — just logged by the runner.
   */
  override async onTurnComplete(turn: number, output: unknown): Promise<void> {
    switch (turn) {
      case 1:
        await this.storeVoiceProfile(output as PXDLVoiceProfile);
        return;
      case 3:
        await this.checkDriftFlags(output as DraftPackage);
        return;
      case 4:
        await this.processProfileUpdateSignal(output as PublishPackage);
        return;
      default:
        // Turn 2 and any future turns — no-op.
        return;
    }
  }

  /**
   * Persist a newly-generated or refreshed voice profile. Called after Turn 1.
   */
  async storeVoiceProfile(profile: PXDLVoiceProfile): Promise<void> {
    await this.runtime.voiceProfileStore.put(profile);
    await this.runtime.trace.info("presslane.profile_stored", {
      vertical_id: this.verticalId,
      creator_id: profile.creator_id,
      version: profile.version,
    });
  }

  /**
   * Drift detection escalation — emit a warning trace when any format
   * scored below DRIFT_THRESHOLD (0.7). Operator dashboards subscribe to
   * `presslane.drift_detected` and surface low-confidence drafts for review.
   */
  async checkDriftFlags(draft: DraftPackage): Promise<void> {
    const lowConfidenceFormats = formatsBelowThreshold(
      draft.voice_confidence_scores,
      DRIFT_THRESHOLD,
    );
    if (lowConfidenceFormats.length === 0) return;

    await this.runtime.trace.warn("presslane.drift_detected", {
      vertical_id: this.verticalId,
      creator_id: draft.creator_id,
      profile_version: draft.profile_version,
      brief_hash: draft.brief_hash,
      formats: lowConfidenceFormats.map(([format, score]) => ({ format, score })),
      drift_flag_count: draft.drift_flags.length,
    });
  }

  /**
   * Process the profile_update_signal block from Turn 4. If the signal
   * recommends a version bump, materialize it via profile-versioner and
   * persist the new profile.
   *
   * Matches the §5 contract: reads current_profile from the publish package,
   * bumps version, and emits `presslane.profile_versioned` trace.
   */
  async processProfileUpdateSignal(pkg: PublishPackage): Promise<void> {
    const signal = pkg.profile_update_signal;
    if (!signal.recommend_version_bump) return;

    const { profile: nextProfile, changelog, bumped } = applyUpdateSignal(
      pkg.current_profile,
      signal,
    );
    if (!bumped) return;

    await this.runtime.voiceProfileStore.put(nextProfile);
    await this.runtime.trace.info("presslane.profile_versioned", {
      vertical_id: this.verticalId,
      creator_id: nextProfile.creator_id,
      new_version: nextProfile.version,
      changelog,
    });
  }
}
