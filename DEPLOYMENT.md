# Presslane — Deployment Guide

**ProPlan Solutions | ProPlan OS Vertical #2**
**Document version**: 1.0 | April 2026

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Environment Configuration](#environment-configuration)
- [Local Development](#local-development)
- [ProPlan OS Integration](#proplan-os-integration)
- [Database Setup](#database-setup)
- [Production Deployment](#production-deployment)
- [Monitoring and Alerting](#monitoring-and-alerting)
- [Scaling Considerations](#scaling-considerations)
- [Webhook Integration Setup](#webhook-integration-setup)
- [Troubleshooting](#troubleshooting)
- [Rollback Procedures](#rollback-procedures)
- [Security Checklist](#security-checklist)

---

## Prerequisites

### System Requirements

| Component | Minimum | Recommended |
|-----------|---------|-------------|
| Node.js | 20.x LTS | 22.x LTS |
| npm | 10.x | 10.x |
| Memory | 512MB | 1GB |
| Disk | 100MB (code + deps) | 500MB (with logs) |

### External Service Dependencies

| Service | Required | Purpose |
|---------|----------|---------|
| Anthropic API | Yes | Claude API for all four turn agents |
| ProPlan OS Runtime | Yes (production) | Vertical registration, trace system, storage |
| ScopeAI Runtime | Yes (production) | Vertical #1 must be deployed — shared runtime dependency |
| Supabase/SQLite | Yes (production) | Voice profile persistence |
| Beehiiv/ConvertKit | Optional | Newsletter webhook integration (v1.1) |
| Kajabi/Circle | Optional | Course platform webhook integration (v1.1) |

### API Key Requirements

| Key | Where to Obtain | Scope Needed |
|-----|----------------|--------------|
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) | Messages API access. Must support `claude-opus-4-6` and `claude-sonnet-4-6`. |

**Cost estimate**: ~$0.15 per content cycle (4 turns). At 30 cycles/month (Pro tier), ~$4.50/month in API costs per creator.

---

## Environment Configuration

### Required Variables

```bash
# Core — required for all deployments
ANTHROPIC_API_KEY=sk-ant-...         # Claude API key
```

### Optional Variables

```bash
# Model overrides — change which Claude model powers each turn
PRESSLANE_MODEL_VOICE_INTAKE=claude-opus-4-6       # Default: opus (quality-critical)
PRESSLANE_MODEL_CONTENT_BRIEF=claude-sonnet-4-6    # Default: sonnet
PRESSLANE_MODEL_DRAFT_GENERATION=claude-sonnet-4-6 # Default: sonnet
PRESSLANE_MODEL_PUBLISH_PACKAGE=claude-sonnet-4-6  # Default: sonnet

# ProPlan OS runtime (production only)
PROPLAN_OS_DATABASE_URL=postgresql://...            # Supabase/Postgres connection string
PROPLAN_OS_TRACE_ENDPOINT=https://...              # OpenTelemetry trace collector
PROPLAN_OS_TRACE_SERVICE_NAME=presslane            # Service name in traces

# Rate limiting (production only)
PRESSLANE_MAX_CONCURRENT_CYCLES=10                 # Max simultaneous Turn 2-4 executions
PRESSLANE_RATE_LIMIT_PER_CREATOR=5                 # Max cycles per creator per hour
```

### Model Selection Rationale

| Turn | Default Model | Why | When to Override |
|------|--------------|-----|------------------|
| Voice Intake | `claude-opus-4-6` | Profile quality is the moat. Extraction accuracy directly impacts all downstream content. | Override to Sonnet only if cost is prohibitive during beta. |
| Content Brief | `claude-sonnet-4-6` | Structured transformation — Sonnet handles brief generation reliably. | Override to Opus for high-value agency clients. |
| Draft Generation | `claude-sonnet-4-6` | Best quality/cost ratio for content generation. | Override to Opus if drift scores are consistently <0.8. |
| Publish Package | `claude-sonnet-4-6` | Lightweight formatting and prediction. | Override to Haiku for cost savings (test quality first). |

---

## Local Development

### Quick Start

```bash
# Clone and install
cd presslane
npm install

# Set up environment
cp .env.example .env
# Edit .env: set ANTHROPIC_API_KEY

# Verify the build
npm run typecheck     # Should exit cleanly
npm test              # Should show 34/34 tests passing

# Build to dist/
npm run build
```

### Running with the In-Memory Runtime

For local development without ProPlan OS:

```typescript
import {
  PresslaneVertical,
  createInMemoryRuntime,
  VoiceIntakeAgent,
  runContentBrief,
  runDraftGeneration,
  runPublishPackage,
} from "./index.js";

// In-memory runtime — profiles stored in a Map, traces go to console
const runtime = createInMemoryRuntime();
const vertical = new PresslaneVertical(runtime);

// Now run turns as documented in README.md
```

The in-memory runtime:
- Stores voice profiles in a `Map<string, PXDLVoiceProfile>` (lost on restart)
- Emits trace events to `console.info/warn/error`
- Does not persist anything to disk or database

### Running a Single Turn

```bash
# Run only the drift detector tests
npx vitest run tests/drift-detector.test.ts

# Run tests in watch mode for rapid iteration
npm run test:watch

# Type-check without building
npm run typecheck
```

---

## ProPlan OS Integration

### Step 1: Import Swap

Change the VerticalBase import in `index.ts` from the local shim to the ProPlan OS runtime:

```typescript
// BEFORE (local development)
import { VerticalBase, type VerticalRuntime } from "./lib/runtime-shim.js";

// AFTER (ProPlan OS production)
import { VerticalBase, type VerticalRuntime } from "../../runtime/vertical-base";
```

### Step 2: Register the Vertical

In the ProPlan OS vertical registry (typically `runtime/registry.ts`):

```typescript
import { PresslaneVertical } from "../verticals/presslane/index.js";

registry.register("presslane", PresslaneVertical);
```

### Step 3: Verify Runtime Contract

The `VerticalRuntime` interface Presslane expects:

```typescript
interface VerticalRuntime {
  trace: {
    info(event: string, context?: Record<string, unknown>): Promise<void>;
    warn(event: string, context?: Record<string, unknown>): Promise<void>;
    error(event: string, context?: Record<string, unknown>): Promise<void>;
  };
  voiceProfileStore: {
    get(creatorId: string): Promise<PXDLVoiceProfile | null>;
    put(profile: PXDLVoiceProfile): Promise<void>;
  };
}
```

ProPlan OS must implement this interface. If the production runtime has a different shape, add an adapter layer — do not modify the Presslane interface.

### Step 4: Remove the Shim

Once ProPlan OS integration is verified, remove `lib/runtime-shim.ts` from the production package. Keep it in the repo for test use — update `tsconfig.json` to exclude it from the production build if needed.

---

## Database Setup

### Voice Profile Storage Schema

Presslane profiles are JSON documents persisted through the `VoiceProfileStore` interface. For Supabase/Postgres:

```sql
CREATE TABLE presslane_voice_profiles (
  creator_id   TEXT PRIMARY KEY,
  version      INTEGER NOT NULL DEFAULT 1,
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  profile      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for version history queries
CREATE INDEX idx_profiles_creator_version
  ON presslane_voice_profiles(creator_id, version);

-- Row-level security (if using Supabase)
ALTER TABLE presslane_voice_profiles ENABLE ROW LEVEL SECURITY;
```

### Profile Version History (Optional)

For audit trails and rollback capability:

```sql
CREATE TABLE presslane_profile_history (
  id           BIGSERIAL PRIMARY KEY,
  creator_id   TEXT NOT NULL,
  version      INTEGER NOT NULL,
  profile      JSONB NOT NULL,
  changelog    TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(creator_id, version)
);

-- Trigger to auto-archive on version bump
CREATE OR REPLACE FUNCTION archive_profile_version()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO presslane_profile_history (creator_id, version, profile, changelog)
  VALUES (NEW.creator_id, NEW.version, NEW.profile, 'Auto-archived on version bump');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER profile_version_archive
  AFTER UPDATE ON presslane_voice_profiles
  FOR EACH ROW
  WHEN (OLD.version IS DISTINCT FROM NEW.version)
  EXECUTE FUNCTION archive_profile_version();
```

### Content Cycle Audit Log (Optional)

For tracing cycles end-to-end:

```sql
CREATE TABLE presslane_content_cycles (
  id              BIGSERIAL PRIMARY KEY,
  creator_id      TEXT NOT NULL,
  profile_version INTEGER NOT NULL,
  brief_hash      TEXT,
  turn            INTEGER NOT NULL,          -- 1-4
  status          TEXT NOT NULL DEFAULT 'started', -- started, completed, failed
  input_summary   JSONB,
  output_summary  JSONB,
  drift_score     REAL,                      -- Turn 3 only
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at    TIMESTAMPTZ
);

CREATE INDEX idx_cycles_creator ON presslane_content_cycles(creator_id, started_at DESC);
```

---

## Production Deployment

### Deployment Checklist

```
[ ] ANTHROPIC_API_KEY is set and valid (test with a simple messages.create call)
[ ] ProPlan OS runtime is deployed and ScopeAI (Vertical #1) is registered
[ ] Database tables created (voice_profiles at minimum)
[ ] VerticalBase import swapped from shim to ProPlan OS runtime
[ ] PresslaneVertical registered in the vertical registry
[ ] Trace endpoint configured and receiving events
[ ] Rate limits configured (PRESSLANE_MAX_CONCURRENT_CYCLES)
[ ] Health check endpoint returns 200
[ ] Drift threshold confirmed at 0.7 (DRIFT_THRESHOLD constant)
[ ] Voice Intake max turns set appropriately (default 12)
[ ] npm run build succeeds with no errors
[ ] npm run typecheck succeeds with no errors
```

### Build for Production

```bash
# Clean build
npm run clean
npm run build

# The dist/ directory contains the compiled output
ls dist/
# index.js, index.d.js, agents/, types/, lib/
```

### Health Check

The ProPlan OS runner should expose a health check that includes Presslane's registration status:

```typescript
// Example health check response
{
  "status": "healthy",
  "verticals": {
    "scopeai": { "version": "1.0.0", "status": "registered" },
    "presslane": { "version": "1.0.0", "status": "registered" }
  },
  "dependencies": {
    "anthropic_api": "reachable",
    "database": "connected"
  }
}
```

---

## Monitoring and Alerting

### Trace Events to Monitor

Presslane emits three trace events through the ProPlan OS trace system:

| Event | Level | When | Alert Threshold |
|-------|-------|------|-----------------|
| `presslane.profile_stored` | info | After Turn 1 stores a voice profile | No alert needed — log only |
| `presslane.drift_detected` | warn | After Turn 3 when any format scores <0.7 | Alert if >30% of cycles trigger drift in a 24h window |
| `presslane.profile_versioned` | info | After Turn 4 bumps a profile version | Alert if version bumps >3/week per creator (possible instability) |

### Key Metrics to Dashboard

| Metric | Source | Healthy Range | Alert |
|--------|--------|---------------|-------|
| Content cycles completed/hour | Content cycle audit log | 5-50/hour (depends on user base) | <1/hour during business hours = possible outage |
| Average drift score (Turn 3) | voice_confidence_scores | 0.75-0.95 | Mean <0.7 over 24h = agent quality regression |
| Turn 3 p95 latency | Trace timing | <30s | >60s = model timeout or congestion |
| Turn 1 completion rate | Started vs. finalized cycles | >60% | <40% = interview UX problem |
| API error rate | Anthropic SDK errors | <2% | >5% = API key issue or rate limit |
| Profile version churn | Profile history table | 1-2 bumps/creator/month | >4 bumps/month = drift detector or versioner instability |

### Recommended Alert Rules

```yaml
# Pseudo-config for alerting (adapt to your stack: Datadog, Grafana, etc.)

alerts:
  - name: high_drift_rate
    condition: "count(presslane.drift_detected) / count(turn_3_completed) > 0.3"
    window: 24h
    severity: warning
    action: "Review drift detector thresholds and recent agent output quality"

  - name: api_error_spike
    condition: "error_rate(anthropic_api_calls) > 0.05"
    window: 1h
    severity: critical
    action: "Check ANTHROPIC_API_KEY validity and Anthropic status page"

  - name: turn_latency_degraded
    condition: "p95(turn_3_latency) > 60s"
    window: 30m
    severity: warning
    action: "Check concurrent cycle count and consider model downgrade to Haiku"

  - name: zero_cycles
    condition: "count(content_cycles_completed) == 0"
    window: 2h
    during: "business_hours"
    severity: critical
    action: "Check ProPlan OS runner health and Presslane vertical registration"
```

---

## Scaling Considerations

### Concurrency Model

Each content cycle (Turns 2-4) makes one Claude API call per turn. Voice Intake (Turn 1) makes N calls where N = interview exchanges (typically 4-8).

| Load Level | Concurrent Cycles | API Calls/min | Recommendation |
|-----------|-------------------|---------------|----------------|
| Low (beta) | 1-5 | 5-20 | Default config. No special handling. |
| Medium (100 users) | 5-15 | 20-60 | Set `PRESSLANE_MAX_CONCURRENT_CYCLES=15`. |
| High (500+ users) | 15-50 | 60-200 | Queue cycles. Implement per-creator rate limiting. |

### Bottleneck: Claude API Rate Limits

Anthropic rate limits vary by tier. At scale:
- **Tier 1** (default): 60 requests/min, 100K tokens/min — supports ~15 concurrent cycles
- **Tier 2**: 1000 requests/min — supports ~250 concurrent cycles
- **Tier 4**: 4000 requests/min — supports ~1000 concurrent cycles

**Recommendation**: Request Tier 2 before public beta. Tier 4 before GA.

### Bottleneck: Voice Profile Writes

Profile writes happen twice per cycle (Turn 1: store, Turn 4: version bump). At 500 cycles/hour:
- ~1000 writes/hour to the profiles table
- Postgres handles this trivially
- Add connection pooling (PgBouncer or Supabase pooler) at 1000+ users

### Cost Scaling

| Users | Avg Cycles/mo | API Cost/mo | Revenue/mo (blended $75 ARPU) | Gross Margin |
|-------|--------------|-------------|-------------------------------|-------------|
| 100 | 1,500 | $225 | $7,500 | 97% |
| 500 | 7,500 | $1,125 | $37,500 | 97% |
| 1,000 | 15,000 | $2,250 | $75,000 | 97% |
| 5,000 | 75,000 | $11,250 | $375,000 | 97% |

Claude API costs are negligible relative to revenue at all projected scales.

---

## Webhook Integration Setup

### Beehiiv (v1.1)

```bash
# Webhook endpoint (implemented in lib/integrations/beehiiv.ts)
POST /webhooks/presslane/beehiiv

# Beehiiv dashboard configuration:
# 1. Go to Settings > Integrations > Webhooks
# 2. Add webhook URL: https://your-domain.com/webhooks/presslane/beehiiv
# 3. Select events: email.sent, email.opened, email.clicked, subscriber.unsubscribed
# 4. Copy the webhook signing secret to PRESSLANE_BEEHIIV_WEBHOOK_SECRET
```

### ConvertKit (v1.1)

```bash
# Webhook endpoint
POST /webhooks/presslane/convertkit

# ConvertKit configuration:
# 1. Go to Settings > Advanced > Webhooks
# 2. Add subscriber events for: subscribe, unsubscribe, sequence_complete
# 3. Point to: https://your-domain.com/webhooks/presslane/convertkit
```

### Data Flow

```
Platform webhook → Handler validates + extracts metrics →
  Write to performance_event table →
    Nightly aggregation job →
      Update voice profile performance_signals
```

Webhook handlers must be idempotent. Deduplicate by event ID before writing to `performance_event`.

---

## Troubleshooting

### Common Issues

**"ANTHROPIC_API_KEY is not set"**
- The `getAnthropicClient()` function throws if the key is missing
- Verify: `echo $ANTHROPIC_API_KEY` (should start with `sk-ant-`)
- Check for whitespace or newline characters in the env var

**Voice Intake never reaches `done` state**
- The `maxTurns` safety limit prevents runaway interviews (default: 12)
- If the agent isn't signaling `[READY_TO_FINALIZE]`, check the system prompt in `prompts/voice-intake.md`
- Verify the creator is providing substantive answers (short answers = more interview rounds)

**Drift scores are consistently low (<0.7)**
- Check `avoid_phrases` in the profile — overly broad phrases (e.g. "the") will flag everything
- Review `GENERIC_AI_TELLS` in `lib/drift-detector.ts` — some may be too aggressive for certain niches
- Consider overriding the draft model to Opus for higher voice fidelity

**Zod validation errors on agent output**
- Claude sometimes wraps JSON in code fences — `parseJsonResponse` strips these, but verify
- Check that `creator_id` and `profile_version` are being hydrated (agents sometimes omit runtime-owned fields)
- Run the failing output through the relevant schema manually to identify the exact field

**Turn 4 never bumps the profile version**
- The agent must set `recommend_version_bump: true` in `profile_update_signal`
- If the signal has no payload (no new phrases, no avoid phrases), the bump still applies
- Check that `processProfileUpdateSignal` is receiving the full `PublishPackage` object

---

## Rollback Procedures

### Rolling Back a Profile Version

If a profile version bump introduced bad data (wrong phrases in signature or avoid lists):

```sql
-- Find the previous version
SELECT version, profile, created_at
FROM presslane_profile_history
WHERE creator_id = 'creator_abc'
ORDER BY version DESC
LIMIT 5;

-- Restore the previous version
UPDATE presslane_voice_profiles
SET version = 2,
    profile = (SELECT profile FROM presslane_profile_history
               WHERE creator_id = 'creator_abc' AND version = 2),
    last_updated = NOW()
WHERE creator_id = 'creator_abc';
```

### Rolling Back a Deployment

```bash
# If the new deployment introduced agent regressions:

# 1. Revert to previous deployment (ProPlan OS handles this via its deploy pipeline)
# 2. Verify the rollback:
npm run typecheck
npm test

# 3. Check that the vertical is still registered:
# Hit the health check endpoint and verify presslane status = "registered"

# 4. Run a smoke test cycle if ANTHROPIC_API_KEY is available
```

### Emergency: Disable Presslane Without Affecting ScopeAI

In the ProPlan OS registry, deregister the vertical:

```typescript
registry.deregister("presslane");
// ScopeAI continues running unaffected
```

This stops all new content cycles but does not affect stored profiles or existing data.

---

## Security Checklist

### Pre-Launch

```
[ ] ANTHROPIC_API_KEY stored in secret manager (not env file in production)
[ ] Database connections use TLS
[ ] Webhook endpoints validate signing secrets
[ ] Voice profiles containing PII are encrypted at rest
[ ] API rate limiting prevents abuse of free Voice Intake (Turn 1)
[ ] Creator data is tenant-isolated (no cross-creator profile access)
[ ] Audit log captures all profile reads and writes
```

### Ongoing

```
[ ] Rotate ANTHROPIC_API_KEY quarterly
[ ] Review webhook signing secrets after platform integration updates
[ ] Monitor for unexpected profile access patterns (potential data leak)
[ ] Keep @anthropic-ai/sdk updated for security patches
[ ] Review Zod schemas when updating agent prompts (schema drift)
```

### Data Handling

- Voice profiles contain creator PII (name, niche, audience description)
- Content drafts may contain sensitive business information
- Performance signals reveal engagement metrics (competitive intelligence)
- All data must be tenant-isolated per `creator_id`
- Agency tier must enforce access control across their managed profiles

---

*ProPlan Solutions | Presslane Deployment Guide v1.0 | April 2026*
