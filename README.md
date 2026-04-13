# Presslane

**AI-Native Content Operating System for Coaches & Course Creators**
ProPlan Solutions | ProPlan OS Vertical #2 | Node.js / TypeScript

Presslane serves coaches, course creators, and ghostwriting agencies with **voice-preserving content intelligence at scale**. The defensible moat is a creator's PXDL Voice Profile — built during onboarding and drift-corrected on every publish cycle. A better base model cannot replicate this without the proprietary profile layer.

---

## Table of Contents

- [Architecture](#architecture)
- [Four-Turn Orchestration](#four-turn-orchestration)
- [PXDL Voice Profile](#pxdl-voice-profile)
- [Setup](#setup)
- [Environment Variables](#environment-variables)
- [Development](#development)
- [Usage](#usage)
  - [Turn 1 — Voice Intake](#turn-1--voice-intake)
  - [Turn 2 — Content Brief](#turn-2--content-brief)
  - [Turn 3 — Draft Generation](#turn-3--draft-generation)
  - [Turn 4 — Publish Package](#turn-4--publish-package)
  - [Full Pipeline](#full-pipeline)
- [Runtime Integration (ProPlan OS)](#runtime-integration-proplan-os)
- [Drift Detection](#drift-detection)
- [Profile Versioning](#profile-versioning)
- [Platform Formatters](#platform-formatters)
- [Directory Structure](#directory-structure)
- [Pricing Tiers](#pricing-tiers)
- [Roadmap](#roadmap)

---

## Architecture

Presslane is a **ProPlan OS vertical** — it extends the shared `VerticalBase` runtime and registers four sequential turn agents. It is not a standalone application.

```
                        ProPlan OS Runtime
                     ┌─────────────────────┐
                     │   VerticalBase       │
                     │   ├─ ScopeAI (V1)    │
                     │   └─ Presslane (V2) ◄┼── this repo
                     │       ├─ Turn 1-4    │
                     │       ├─ Drift check │
                     │       └─ Profile ver │
                     └─────────────────────┘
                              │
                     ┌────────┴────────┐
                     │  Claude API     │
                     │  (Anthropic SDK)│
                     └─────────────────┘
```

**Dependency**: ScopeAI (Vertical #1) must be deployed first. Presslane shares the ProPlan OS runner, trace system, and storage layer with ScopeAI.

For local development and testing, a **runtime shim** (`lib/runtime-shim.ts`) provides an in-memory implementation of `VerticalBase` so Presslane compiles and runs in isolation.

---

## Four-Turn Orchestration

Presslane processes content through four sequential turns, mirroring ScopeAI's discovery-scoping-pricing-document architecture:

```
Turn 1: VOICE INTAKE      → Build / refresh PXDL Voice Profile
Turn 2: CONTENT BRIEF     → Structured topic + audience + goal alignment
Turn 3: DRAFT GENERATION  → Multi-format output from one brief
Turn 4: PUBLISH PACKAGE   → Final assets + distribution metadata
```

Each turn has:
- A **dedicated agent** in `agents/` — calls Claude with a system prompt and structured JSON input
- A **system prompt** in `prompts/` — copied verbatim from the architecture spec (source of truth)
- A **Zod schema** in `types/` — validates agent output at runtime
- A **runtime hook** in `index.ts` — dispatches side-effects (storage, drift checks, versioning)

Turns execute in strict order. Turn 1 is multi-turn (interview); Turns 2-4 are single-shot transformations.

---

## PXDL Voice Profile

The Voice Profile is Presslane's **core data primitive**. It captures everything needed to generate content that sounds like a specific creator:

| Section | Contents |
|---------|----------|
| **identity** | Name, niche, audience, content mission |
| **voice** | Tone keywords, avoid/signature phrases, sentence rhythm, POV, humor register |
| **content_patterns** | Hook style, CTA style, story ratio, preferred formats |
| **monetization** | Products, funnel stage map, upsell trigger topics |
| **performance_signals** | Open rate topics, click topics, churn risk topics |

Profiles are versioned (`version: number`) and timestamped (`last_updated: ISO string`). Version bumps are recommended by Turn 4's `profile_update_signal` but only materialized by the runtime — agents never mutate profiles directly.

Full schema: [`types/voice-profile.ts`](types/voice-profile.ts)

---

## Setup

**Prerequisites**: Node.js >= 20, npm

```bash
# Clone and install
cd presslane
npm install

# Copy environment template
cp .env.example .env
# Edit .env and set ANTHROPIC_API_KEY
```

---

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ANTHROPIC_API_KEY` | Yes | — | Claude API key. All four turn agents require this. |
| `PRESSLANE_MODEL_VOICE_INTAKE` | No | `claude-opus-4-6` | Model override for Turn 1. |
| `PRESSLANE_MODEL_CONTENT_BRIEF` | No | `claude-sonnet-4-6` | Model override for Turn 2. |
| `PRESSLANE_MODEL_DRAFT_GENERATION` | No | `claude-sonnet-4-6` | Model override for Turn 3. |
| `PRESSLANE_MODEL_PUBLISH_PACKAGE` | No | `claude-sonnet-4-6` | Model override for Turn 4. |

Default model selection rationale:
- **Voice Intake uses Opus** — the PXDL profile is the moat primitive; extraction quality directly impacts all downstream content. Justify the cost.
- **Other turns use Sonnet** — brief generation, drafting, and packaging are structured transformations where Sonnet's quality-to-cost ratio is optimal.

---

## Development

```bash
# Type-check (no emit)
npm run typecheck

# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run a single test file
npx vitest run tests/drift-detector.test.ts

# Build to dist/
npm run build

# Clean build artifacts
npm run clean
```

**Test suite**: 34 tests across 5 files covering drift detection, profile versioning, schema validation, platform formatting, and the PresslaneVertical runtime dispatch. Tests do not call the Claude API — they exercise deterministic logic only.

---

## Usage

All agents are exported from the package root:

```typescript
import {
  VoiceIntakeAgent,
  runContentBrief,
  runDraftGeneration,
  runPublishPackage,
  PresslaneVertical,
  createInMemoryRuntime,
} from "@proplan-os/presslane";
```

### Turn 1 — Voice Intake

Voice Intake is the only multi-turn agent. It interviews the creator to build their PXDL Voice Profile.

```typescript
import { VoiceIntakeAgent } from "@proplan-os/presslane";

const agent = new VoiceIntakeAgent({
  creatorId: "creator_abc",
  // Optional: seed with prior profile or writing samples
  seedContext: "Here's my latest newsletter: ...",
  // Optional: max interview exchanges before forced finalize (default 12)
  maxTurns: 10,
});

// Start the interview — returns the agent's first 3-4 questions
const questions = await agent.start();
console.log(questions);

// Feed creator responses, get follow-up questions
let followUp = await agent.reply("I write about B2B SaaS growth...");
followUp = await agent.reply("My tone is direct but warm...");

// Check if the agent has gathered enough signal
if (agent.done) {
  const profile = await agent.finalize();
  // profile is a validated PXDLVoiceProfile with a `gaps` array
  console.log(`Profile v${profile.version}, gaps: ${profile.gaps}`);
}
```

**Key behaviors**:
- Asks 3-4 focused questions per exchange (never more)
- Probes for specificity — "warm and direct" triggers follow-up for examples
- Analyzes writing samples structurally (sentence length, opening pattern, CTA style)
- Flags contradictions between stated voice and actual samples
- Won't finalize until it has: tone, 3+ signature phrases, one analyzed sample, monetization context
- Sets unpopulated fields to defaults and lists them in the `gaps` array

### Turn 2 — Content Brief

Single-shot transformation: (profile, topic) -> structured brief. May return a clarifying question if the topic is ambiguous.

```typescript
import { runContentBrief } from "@proplan-os/presslane";

const result = await runContentBrief({
  profile,  // PXDLVoiceProfile from Turn 1
  topic: "Why most growth hires fail in the first 90 days",
  requested_formats: ["newsletter", "linkedin_post"],
});

if (result.kind === "clarification") {
  // Topic was ambiguous — agent asks one clarifying question
  console.log(result.question);
} else {
  // Full ContentBrief ready for Turn 3
  const { brief } = result;
  console.log(brief.core_angle);        // "Why most growth hires fail..."
  console.log(brief.hook_options);       // 3 hooks: stat, story, contrarian
  console.log(brief.funnel_stage);       // "conversion"
  console.log(brief.upsell_flag);        // true (topic in upsell_trigger_topics)
  console.log(brief.deviations);         // [] or [{field, reason}]
}
```

**Key behaviors**:
- Every brief element must be traceable to the Voice Profile
- Deviations are flagged with `[DEVIATION]` + reasoning in the `deviations` array
- Generates 3 hook options labeled by type (stat, story, contrarian, question)
- Never generates draft content — brief only

### Turn 3 — Draft Generation

Single-shot: (profile, brief) -> production-ready drafts with voice confidence scoring.

```typescript
import { runDraftGeneration } from "@proplan-os/presslane";

const draftPackage = await runDraftGeneration({
  profile,
  brief,
  // Optional: override formats (defaults to brief.primary + brief.secondary)
  formats: ["newsletter", "linkedin_post"],
});

// Per-format voice confidence (0-1)
console.log(draftPackage.voice_confidence_scores);
// { newsletter: 0.92, linkedin_post: 0.85 }

// Any drift flags that fired
console.log(draftPackage.drift_flags);
// [{ format: "linkedin_post", kind: "rhythm_mismatch", detail: "..." }]

// Access individual drafts
for (const draft of draftPackage.drafts) {
  switch (draft.format) {
    case "newsletter":
      console.log(draft.subject_line_variants);  // 3 variants
      console.log(draft.body);                    // 400-800 words
      break;
    case "linkedin_post":
      console.log(draft.hook_line);              // Scroll-stopping opener
      console.log(draft.body);                    // 150-300 words
      break;
  }
}
```

**Key behaviors**:
- Opens every piece using a hook from the brief, in the creator's hook style
- Matches sentence rhythm, signature phrases, humor register, POV from the profile
- Scans output against `avoid_phrases` before returning
- Runs agent self-audit, then an **independent deterministic drift pass** (`lib/drift-detector.ts`)
- Final scores are `min(agent_score, rule_score)` — never trusts the agent to be harder on itself

### Turn 4 — Publish Package

Single-shot: (profile, drafts) -> distribution-ready assets with platform metadata and profile update recommendations.

```typescript
import { runPublishPackage } from "@proplan-os/presslane";

const publishPkg = await runPublishPackage({
  profile,
  draft: draftPackage,
  platforms: {
    newsletter: "beehiiv",
    social: ["linkedin", "twitter"],
    course: "kajabi",
  },
  schedule_context: "Newsletter typically sends Tuesday 9am ET",
});

// Newsletter distribution metadata
console.log(publishPkg.newsletter?.final_subject_line);
console.log(publishPkg.newsletter?.recommended_send_time_iso);
console.log(publishPkg.newsletter?.ab_test);  // { variable, variant_a, variant_b, hypothesis }

// Social post formatting
for (const post of publishPkg.social_posts) {
  console.log(post.platform, post.recommended_post_time_iso);
}

// Performance prediction
console.log(publishPkg.performance_prediction.funnel_stage_resonance);

// Profile update recommendation (runtime decides whether to apply)
console.log(publishPkg.profile_update_signal.recommend_version_bump);
console.log(publishPkg.profile_update_signal.new_signature_phrases);
console.log(publishPkg.profile_update_signal.changelog);

// Items needing human review before publishing
console.log(publishPkg.review_required_flags);
```

**Key behaviors**:
- **Never auto-publishes** — returns the package for creator review
- Flags content deviating from the brief with `[REVIEW REQUIRED]`
- Emits a `profile_update_signal` recommending whether to bump the voice profile version
- The runtime (not the agent) materializes version bumps

### Full Pipeline

Running all four turns through the PresslaneVertical runtime integration:

```typescript
import {
  PresslaneVertical,
  createInMemoryRuntime,
  VoiceIntakeAgent,
  runContentBrief,
  runDraftGeneration,
  runPublishPackage,
} from "@proplan-os/presslane";

// In production, ProPlan OS provides the runtime. For local dev:
const runtime = createInMemoryRuntime();
const vertical = new PresslaneVertical(runtime);

// Turn 1: Voice Intake
const intake = new VoiceIntakeAgent({ creatorId: "creator_abc" });
const q = await intake.start();
// ... interview loop ...
const profile = await intake.finalize();
await vertical.onTurnComplete(1, profile); // persists profile, emits trace

// Turn 2: Content Brief
const briefResult = await runContentBrief({
  profile,
  topic: "Why growth hires fail",
  requested_formats: ["newsletter", "linkedin_post"],
});
if (briefResult.kind === "clarification") throw new Error(briefResult.question);
const { brief } = briefResult;
await vertical.onTurnComplete(2, brief); // no-op (logged by runner)

// Turn 3: Draft Generation
const drafts = await runDraftGeneration({ profile, brief });
await vertical.onTurnComplete(3, drafts); // drift check -> trace.warn if <0.7

// Turn 4: Publish Package
const pkg = await runPublishPackage({
  profile,
  draft: drafts,
  platforms: { newsletter: "beehiiv", social: ["linkedin"] },
});
await vertical.onTurnComplete(4, pkg); // profile version bump if recommended
```

---

## Runtime Integration (ProPlan OS)

`PresslaneVertical` extends `VerticalBase` and wires turn completion hooks:

| Turn | Hook | Side-effect |
|------|------|-------------|
| 1 | `storeVoiceProfile` | Persists new/refreshed PXDL profile to `voiceProfileStore` |
| 2 | *(no-op)* | Brief is logged by the runner but has no side-effects |
| 3 | `checkDriftFlags` | Emits `presslane.drift_detected` trace warning if any format scores < 0.7 |
| 4 | `processProfileUpdateSignal` | Bumps profile version and persists if signal recommends |

**Trace events** emitted (subscribe to these in the operator dashboard):

| Event | Level | When |
|-------|-------|------|
| `presslane.profile_stored` | info | After Turn 1 persists a profile |
| `presslane.drift_detected` | warn | After Turn 3 if any format < 0.7 confidence |
| `presslane.profile_versioned` | info | After Turn 4 bumps a profile version |

**To drop into ProPlan OS production**:
1. Change the import in `index.ts` from `./lib/runtime-shim.js` to `../../runtime/vertical-base`
2. Register the class via the ProPlan OS vertical registry
3. Remove `lib/runtime-shim.ts` from the package

---

## Drift Detection

Voice drift is detected at two levels:

### 1. Agent Self-Audit (in-prompt)

The Draft Generation agent runs a self-audit after generating all formats:
- Does the output sound like the creator or like a generic AI writer?
- Are any `avoid_phrases` present?
- Is the CTA aligned to the funnel stage?

Unresolved drift is reported in the `drift_flags` array with a `voice_confidence_score` per format.

### 2. Independent Rule-Based Pass (`lib/drift-detector.ts`)

After the agent returns, a deterministic heuristic layer runs independently:

| Check | Penalty | Description |
|-------|---------|-------------|
| `avoid_phrase_hit` | -0.25 each | Case-insensitive scan against `voice.avoid_phrases` |
| `rhythm_mismatch` | -0.15 | Average sentence length vs. target rhythm (short/medium/long) |
| `humor_mismatch` | -0.10 | Excess exclamations when `humor_register` is "none" |
| `generic_ai_voice` | -0.05 each (max -0.20) | Stock AI phrases: "delve into", "game-changer", "leverage", etc. |

Final confidence = `min(agent_score, rule_score)` — we never trust the agent to be more critical than the heuristics.

**Threshold**: 0.7. Below this, `presslane.drift_detected` fires and escalates to the operator dashboard.

---

## Profile Versioning

Profile versions increment through a controlled pipeline:

```
Turn 4 agent → profile_update_signal recommendation
                        │
        PresslaneVertical.processProfileUpdateSignal()
                        │
        lib/profile-versioner.ts → applyUpdateSignal()
                        │
              ┌─────────┴─────────┐
              │ recommend_bump?   │
              │   false → no-op   │
              │   true  → apply:  │
              │   • version++     │
              │   • merge phrases │
              │   • dedupe        │
              │   • persist       │
              │   • emit trace    │
              └───────────────────┘
```

**Merge rules**:
- New signature phrases are deduplicated case-insensitively against existing ones
- Phrases promoted to `avoid_phrases` are also removed from `signature_phrases`
- If `recommend_version_bump` is true but the signal has no payload, the bump still applies (supports cadence-based versioning)

---

## Platform Formatters

`lib/platform-formatter.ts` provides deterministic formatting helpers that agents can rely on:

| Function | Description |
|----------|-------------|
| `truncatePreviewText(text, max?)` | Beehiiv truncates preview text to 150 chars. Adds ellipsis. |
| `formatForLinkedin(body)` | Double-newline paragraph separation for LinkedIn API. |
| `formatForTwitterThread(body, maxLen?)` | Splits into 280-char chunks with thread numbering. |
| `formatCourseModuleMarkdown(draft)` | Stitches course module fields into Kajabi/Teachable markdown. |
| `hashBrief(brief)` | Deterministic FNV-1a hash for trace correlation between brief and draft. |

---

## Directory Structure

```
presslane/
├── index.ts                      # PresslaneVertical class, all re-exports
├── package.json                  # @proplan-os/presslane
├── tsconfig.json                 # ES2022, strict, ESM
├── vitest.config.ts              # Test runner config
├── .env.example                  # Environment variable template
├── Agent.md.txt                  # Architecture spec (source of truth)
├── CLAUDE.md                     # Claude Code guidance
│
├── agents/                       # One file per turn
│   ├── voice-intake.ts           # Turn 1: multi-turn interview → PXDLVoiceProfile
│   ├── content-brief.ts          # Turn 2: single-shot → ContentBrief
│   ├── draft-generation.ts       # Turn 3: single-shot → DraftPackage
│   └── publish-package.ts        # Turn 4: single-shot → PublishPackage
│
├── types/                        # Zod schemas + inferred TypeScript types
│   ├── voice-profile.ts          # PXDLVoiceProfile, ProductRef, FunnelStageMap
│   ├── brief.ts                  # ContentBrief, HookOption, OutlineSection
│   ├── draft.ts                  # DraftPackage, DraftFormat (discriminated union), DriftFlag
│   └── publish.ts                # PublishPackage, ProfileUpdateSignal
│
├── prompts/                      # System prompts (verbatim from Agent.md.txt §4)
│   ├── voice-intake.md           # Turn 1 prompt
│   ├── content-brief.md          # Turn 2 prompt
│   ├── draft-generation.md       # Turn 3 prompt
│   └── publish-package.md        # Turn 4 prompt
│
├── lib/                          # Shared utilities
│   ├── client.ts                 # Anthropic client factory, prompt loader, JSON parser
│   ├── drift-detector.ts         # Rule-based voice confidence scoring
│   ├── profile-versioner.ts      # PXDL version bumping and phrase merging
│   ├── platform-formatter.ts     # Beehiiv / LinkedIn / Twitter / Kajabi formatters
│   └── runtime-shim.ts           # VerticalBase interface (swap for ProPlan OS in prod)
│
└── tests/                        # Vitest unit tests (34 tests, 5 files)
    ├── fixtures.ts               # makeProfile(), makeBrief(), makeDraftPackage()
    ├── drift-detector.test.ts    # Avoid phrases, rhythm, AI tells, thresholds
    ├── profile-versioner.test.ts # Version bumps, dedup, phrase promotion
    ├── schemas.test.ts           # Zod validation: acceptance and rejection
    ├── platform-formatter.test.ts# Truncation, LinkedIn, Twitter threads, hashing
    └── vertical.test.ts          # PresslaneVertical turn dispatch and trace events
```

---

## Pricing Tiers

Presslane inherits ProPlan OS billing. A **profile** is one creator's PXDL Voice Profile plus associated content history.

| Tier | Price | Content Cycles/mo | Profiles | Target |
|------|-------|-------------------|----------|--------|
| Starter | $49/mo | 8 | 1 | Solo creator |
| Pro | $99/mo | 30 | 3 | Creator + team |
| Agency | $249/mo | Unlimited | 15 | Ghostwriting operations |

---

## Roadmap

### v1.0 (current build — Weeks 1-6 of 8-week plan)

- [x] PXDL Voice Profile schema with Zod validation
- [x] Voice Intake agent (multi-turn interview)
- [x] Content Brief agent (single-shot with clarification flow)
- [x] Draft Generation agent with dual-layer drift detection
- [x] Publish Package agent with profile update signals
- [x] PresslaneVertical runtime integration (onTurnComplete dispatch)
- [x] Profile versioner with phrase merge/dedup
- [x] Platform formatters (Beehiiv, LinkedIn, Twitter, Kajabi)
- [x] 34 unit tests passing

### v1.1 (Weeks 7-8)

- [ ] Beehiiv webhook handler (`POST /webhooks/presslane/beehiiv`)
- [ ] ConvertKit webhook handler (`POST /webhooks/presslane/convertkit`)
- [ ] Performance signal aggregation nightly job
- [ ] End-to-end test: onboarding -> 3 content cycles -> profile version bump

### v2.0 (deferred)

- [ ] Real-time voice drift alerts (Slack/email when score < 0.7)
- [ ] Content calendar state machine with approval workflows
- [ ] Client portal for agency tier (creator reviews without platform access)
- [ ] Motion/React animated content preview
- [ ] Fine-tuned model layer on anonymized publish-to-performance dataset

---

*ProPlan Solutions | Presslane v0.1.0 | Runtime: ProPlan OS | Claude API: @anthropic-ai/sdk*
