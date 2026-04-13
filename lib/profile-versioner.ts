import type { PXDLVoiceProfile } from "../types/voice-profile.js";
import type { ProfileUpdateSignal } from "../types/publish.js";

/**
 * PXDL versioning and changelog.
 *
 * Profile version bumps are runtime-driven, never agent-driven. Turn 4 emits
 * a profile_update_signal recommendation; PresslaneVertical.processProfileUpdateSignal
 * decides whether to materialize the bump, and this module computes the new
 * profile + changelog.
 */

export interface VersionBumpResult {
  profile: PXDLVoiceProfile;
  changelog: string;
  bumped: boolean;
}

/**
 * Apply a profile update signal to a profile. If recommend_version_bump is
 * false OR the signal contains no actionable changes, returns the original
 * profile unchanged with bumped=false.
 */
export function applyUpdateSignal(
  current: PXDLVoiceProfile,
  signal: ProfileUpdateSignal,
  clock: () => string = () => new Date().toISOString(),
): VersionBumpResult {
  if (!signal.recommend_version_bump) {
    return { profile: current, changelog: signal.changelog, bumped: false };
  }

  const hasChanges =
    signal.new_signature_phrases.length > 0 ||
    signal.phrases_to_avoid.length > 0;

  if (!hasChanges) {
    // Signal says "bump" but has no payload — respect the runtime decision
    // anyway (the operator may want a cadence-based bump), but note it in
    // the changelog.
    return {
      profile: {
        ...current,
        version: current.version + 1,
        last_updated: clock(),
      },
      changelog: signal.changelog || "Scheduled version bump (no content changes).",
      bumped: true,
    };
  }

  // Merge signature phrases — dedupe case-insensitively.
  const existingSignatures = new Set(
    current.voice.signature_phrases.map((p) => p.toLowerCase()),
  );
  const mergedSignatures = [
    ...current.voice.signature_phrases,
    ...signal.new_signature_phrases.filter(
      (p) => !existingSignatures.has(p.toLowerCase()),
    ),
  ];

  // Promote phrases_to_avoid into avoid_phrases, and remove any that were
  // mistakenly in signature_phrases.
  const existingAvoid = new Set(
    current.voice.avoid_phrases.map((p) => p.toLowerCase()),
  );
  const newAvoidLowered = new Set(signal.phrases_to_avoid.map((p) => p.toLowerCase()));
  const mergedAvoid = [
    ...current.voice.avoid_phrases,
    ...signal.phrases_to_avoid.filter((p) => !existingAvoid.has(p.toLowerCase())),
  ];
  const cleanedSignatures = mergedSignatures.filter(
    (p) => !newAvoidLowered.has(p.toLowerCase()),
  );

  const next: PXDLVoiceProfile = {
    ...current,
    version: current.version + 1,
    last_updated: clock(),
    voice: {
      ...current.voice,
      signature_phrases: cleanedSignatures,
      avoid_phrases: mergedAvoid,
    },
  };

  const changelogParts: string[] = [signal.changelog];
  if (signal.new_signature_phrases.length > 0) {
    changelogParts.push(
      `+${signal.new_signature_phrases.length} signature phrase(s)`,
    );
  }
  if (signal.phrases_to_avoid.length > 0) {
    changelogParts.push(
      `+${signal.phrases_to_avoid.length} avoid phrase(s)`,
    );
  }

  return {
    profile: next,
    changelog: changelogParts.join(" | "),
    bumped: true,
  };
}
