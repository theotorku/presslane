import type { PXDLVoiceProfile } from "../types/voice-profile.js";

/**
 * Runtime shim — defines the VerticalBase contract Presslane extends.
 *
 * In production, ProPlan OS provides VerticalBase from `../../runtime/vertical-base`
 * with full trace/storage/auth wiring. This shim lets Presslane compile and
 * test in isolation. Swap the import in `index.ts` when dropping the vertical
 * into the ProPlan OS monorepo.
 *
 * The shape here MUST match ProPlan OS's actual VerticalBase — any drift will
 * break the vertical registration at runtime.
 */

export interface TraceContext {
  creator_id?: string;
  vertical_id?: string;
  [key: string]: unknown;
}

export interface RuntimeTrace {
  info(event: string, context?: TraceContext): Promise<void>;
  warn(event: string, context?: TraceContext): Promise<void>;
  error(event: string, context?: TraceContext): Promise<void>;
}

/**
 * Persistence layer for PXDL Voice Profiles. In production, ProPlan OS
 * implements this with SQLite or Supabase. The in-memory shim uses a Map.
 */
export interface VoiceProfileStore {
  /** Retrieve a profile by creator ID. Returns null if no profile exists. */
  get(creatorId: string): Promise<PXDLVoiceProfile | null>;
  /** Persist a profile (insert or upsert by creator_id). */
  put(profile: PXDLVoiceProfile): Promise<void>;
}

/**
 * The runtime environment injected into every vertical. Provides trace
 * emission and voice profile persistence. ProPlan OS supplies a production
 * implementation; use `createInMemoryRuntime()` for local dev and tests.
 */
export interface VerticalRuntime {
  /** Structured event emitter — info, warn, error levels. */
  trace: RuntimeTrace;
  /** PXDL Voice Profile storage. */
  voiceProfileStore: VoiceProfileStore;
}

/**
 * ProPlan OS VerticalBase — turns map + onTurnComplete dispatch.
 *
 * ProPlan OS calls onTurnComplete after each turn's agent returns. Subclasses
 * (PresslaneVertical) implement storage, drift checks, and versioning.
 */
export abstract class VerticalBase {
  abstract verticalId: string;
  abstract version: string;
  abstract turns: Record<number, string>;

  constructor(public readonly runtime: VerticalRuntime) {}

  abstract onTurnComplete(turn: number, output: unknown): Promise<void>;
}

/**
 * Minimal in-memory runtime — for tests and local dev. ProPlan OS swaps this
 * for SQLite/Supabase + OpenTelemetry trace sinks.
 */
export function createInMemoryRuntime(): VerticalRuntime {
  const profiles = new Map<string, PXDLVoiceProfile>();
  return {
    trace: {
      async info(event, context) {
        // eslint-disable-next-line no-console
        console.info(`[presslane.trace.info] ${event}`, context ?? {});
      },
      async warn(event, context) {
        // eslint-disable-next-line no-console
        console.warn(`[presslane.trace.warn] ${event}`, context ?? {});
      },
      async error(event, context) {
        // eslint-disable-next-line no-console
        console.error(`[presslane.trace.error] ${event}`, context ?? {});
      },
    },
    voiceProfileStore: {
      async get(creatorId) {
        return profiles.get(creatorId) ?? null;
      },
      async put(profile) {
        profiles.set(profile.creator_id, profile);
      },
    },
  };
}
