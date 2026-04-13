# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install              # Install dependencies
npm run typecheck        # Type-check without emitting (tsc --noEmit)
npm test                 # Run all tests (vitest run)
npm run test:watch       # Run tests in watch mode
npx vitest run tests/drift-detector.test.ts  # Run a single test file
npm run build            # Compile to dist/
npm run clean            # Remove dist/
```

Tests do not call the Claude API — they exercise deterministic logic only. No `ANTHROPIC_API_KEY` needed for tests.

## Product framing

Presslane is **ProPlan OS Vertical #2** — an AI-native content operating system for coaches, course creators, and ghostwriting agencies. It sits on the shared ProPlan OS runtime and depends on the ScopeAI runtime (Vertical #1) being deployed first. Do not design Presslane as a standalone app; it extends `VerticalBase` and registers turn handlers with the ProPlan OS runner.

For local development, `lib/runtime-shim.ts` provides an in-memory `VerticalBase` implementation. When dropping into ProPlan OS, change one import in `index.ts` from `./lib/runtime-shim.js` to `../../runtime/vertical-base`.

The moat is the **PXDL Voice Profile** — a per-creator fingerprint (tone, rhythm, signature/avoid phrases, funnel map, performance signals) that is versioned on every publish cycle and drift-checked on every draft. Treat the voice profile as the core data primitive; most logic is upstream or downstream of it.

## Four-turn orchestration (load-bearing architecture)

Presslane mirrors ScopeAI's discovery->scoping->pricing->document pattern with four turns that must execute in order. Each turn has a dedicated agent, system prompt, Zod schema, and runtime hook:

1. **Voice Intake** (`agents/voice-intake.ts`) — multi-turn interview that builds/refreshes a `PXDLVoiceProfile`. Uses `VoiceIntakeAgent` class with `start()` / `reply()` / `finalize()`. Interview protocol: 3-4 questions per exchange, never invent phrases, flag gaps in a root-level `gaps` array.
2. **Content Brief** (`agents/content-brief.ts`) — single-shot `runContentBrief()`. Turns a raw topic into a `ContentBrief` or returns a clarification question. Must trace every element back to the profile; deviations get a `[DEVIATION]` flag.
3. **Draft Generation** (`agents/draft-generation.ts`) — single-shot `runDraftGeneration()`. Executes the brief across all requested formats, runs agent self-audit + independent drift pass (`lib/drift-detector.ts`), returns a `DraftPackage` with `voice_confidence_score` (0-1) per format.
4. **Publish Package** (`agents/publish-package.ts`) — single-shot `runPublishPackage()`. Finalizes distribution-ready assets with platform metadata, performance prediction, and a `profile_update_signal` block. **Never auto-publishes.**

The system prompts in `prompts/*.md` mirror Agent.md.txt section 4 verbatim and are the source of truth. Agent code loads them at runtime via `lib/client.ts:loadSystemPrompt()`.

## Runtime integration contract

`index.ts` exports `PresslaneVertical` extending `VerticalBase`. The runtime calls `onTurnComplete(turn, output)` after each turn. Dispatch:

- **Turn 1 -> `storeVoiceProfile`** (persist new/updated PXDL via `voiceProfileStore.put`)
- **Turn 2 -> no-op** (brief logged by runner, no side-effects)
- **Turn 3 -> `checkDriftFlags`** (emit `presslane.drift_detected` trace when any format scores <0.7)
- **Turn 4 -> `processProfileUpdateSignal`** (apply `profile-versioner.applyUpdateSignal`, persist bumped profile, emit `presslane.profile_versioned` trace)

New turn handlers must be added to both the `turns` map and the `onTurnComplete` switch.

## Dual-layer drift detection

Turn 3 drafts are scored twice:
1. **Agent self-audit** (in-prompt) — voice confidence + drift flags in the response JSON
2. **Independent rule-based pass** (`lib/drift-detector.ts`) — avoid-phrase scan, rhythm check, humor mismatch, generic-AI-voice tells

Final score = `min(agent_score, rule_score)`. Threshold is 0.7. Below that, trace a warning. Do not silently retry.

## Key invariants when editing agents

- **Voice fidelity is non-negotiable in Turn 3.** The `avoid_phrases` list must be scanned against output before returning; signature phrases must be used naturally (never forced); humor register and default POV must match the profile exactly.
- **Agents return JSON, not prose.** All four turns output structured JSON validated by Zod schemas in `types/`. Voice Intake returns raw JSON with no markdown wrapper.
- **Profile versioning is the runtime's job, not the agent's.** Turn 4 emits a `profile_update_signal` recommendation; only `processProfileUpdateSignal` actually bumps the version.
- **Model defaults are environment-overridable.** Opus for Voice Intake, Sonnet for Turns 2-4. Override via `PRESSLANE_MODEL_*` env vars. See `.env.example`.

## Platform integrations (not yet built)

Webhook handlers for Beehiiv, ConvertKit, Kajabi, and Circle (`lib/integrations/`) will feed a `performance_event` table in `runtime/trace`. A nightly job aggregates them into `performance_signals` on the voice profile. This feedback loop is the Layer 1 moat — do not short-circuit it with in-memory state.

## Deferred to v2 (do not implement unless asked)

Real-time drift alerts, approval workflows, agency client portal, animated content previews, and any fine-tuned model layer. Scope creep into these will derail the phased build timeline.
