import type Anthropic from "@anthropic-ai/sdk";
import {
  voiceIntakeOutputSchema,
  type VoiceIntakeOutput,
} from "../types/voice-profile.js";
import {
  extractText,
  getAnthropicClient,
  loadSystemPrompt,
  modelForTurn,
  parseJsonResponse,
} from "../lib/client.js";

/**
 * Turn 1 — Voice Intake Agent.
 *
 * Runs a multi-turn interview with a creator to build their PXDL Voice
 * Profile. Unlike the other three turns (single-shot transformations), this
 * one is stateful: the operator feeds creator responses turn-by-turn and
 * checks `done` on each tick to know when the agent is ready to emit the
 * profile.
 *
 * Expected call pattern (from ProPlan OS runner):
 *
 *   const agent = new VoiceIntakeAgent(creatorId);
 *   const q1 = await agent.start();                    // first 3-4 questions
 *   const q2 = await agent.reply(creatorAnswer1);
 *   ...
 *   if (agent.done) {
 *     const profile = await agent.finalize();
 *   }
 */

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Configuration for a new Voice Intake interview session.
 */
export interface VoiceIntakeStartOptions {
  /** Unique creator identifier. Will be set as `creator_id` in the output profile. */
  creatorId: string;
  /**
   * Optional seed context injected as the first "user" message before the
   * interview starts. Use this for prior profiles, writing samples, or
   * onboarding questionnaire answers. Not treated as an interview answer.
   */
  seedContext?: string;
  /**
   * Maximum creator responses before the agent is forced to finalize.
   * Prevents runaway interviews. Default: 12.
   */
  maxTurns?: number;
}

const FINALIZE_MARKER = "[READY_TO_FINALIZE]";

export class VoiceIntakeAgent {
  readonly creatorId: string;
  private readonly maxTurns: number;
  private readonly history: ChatTurn[] = [];
  private systemPrompt: string | null = null;
  private _done = false;

  constructor(opts: VoiceIntakeStartOptions) {
    this.creatorId = opts.creatorId;
    this.maxTurns = opts.maxTurns ?? 12;
    if (opts.seedContext) {
      this.history.push({
        role: "user",
        content: `SEED CONTEXT (not an interview answer):\n${opts.seedContext}`,
      });
    }
  }

  get done(): boolean {
    return this._done;
  }

  get turnCount(): number {
    return this.history.filter((m) => m.role === "user").length;
  }

  /**
   * Kick off the interview. Returns the agent's opening block of 3-4 questions.
   */
  async start(): Promise<string> {
    this.systemPrompt = await loadSystemPrompt("voice-intake");
    const opening: ChatTurn = {
      role: "user",
      content: "Begin the voice intake interview. Ask your first set of questions.",
    };
    this.history.push(opening);
    return this.step();
  }

  /**
   * Feed a creator reply and get the next question block.
   *
   * If the agent signals it's ready to finalize (via FINALIZE_MARKER) or we
   * hit the max turn limit, `done` flips to true and the caller should call
   * finalize() instead of reply() again.
   */
  async reply(creatorAnswer: string): Promise<string> {
    if (this._done) {
      throw new Error("Interview already complete. Call finalize() instead.");
    }
    this.history.push({ role: "user", content: creatorAnswer });
    const next = await this.step();
    if (next.includes(FINALIZE_MARKER) || this.turnCount >= this.maxTurns) {
      this._done = true;
    }
    return next.replace(FINALIZE_MARKER, "").trim();
  }

  /**
   * Ask the model to emit the final PXDLVoiceProfile JSON based on the
   * interview history. Validates with Zod before returning.
   */
  async finalize(): Promise<VoiceIntakeOutput> {
    if (!this.systemPrompt) this.systemPrompt = await loadSystemPrompt("voice-intake");
    this.history.push({
      role: "user",
      content: [
        "Interview complete. Emit the final PXDLVoiceProfile JSON now.",
        `Use creator_id="${this.creatorId}" and version=1.`,
        "Return ONLY valid JSON — no prose, no markdown, no code fences.",
        "Populate every field you have evidence for. For unknowable fields,",
        "set them to null and list the field name in a root-level 'gaps' array.",
      ].join(" "),
    });

    const client = getAnthropicClient();
    const msg = await client.messages.create({
      model: modelForTurn("voice-intake"),
      max_tokens: 4096,
      system: this.systemPrompt,
      messages: this.history as Anthropic.Messages.MessageParam[],
    });
    const text = extractText(msg);
    const raw = parseJsonResponse<unknown>(text);

    // Coerce null → empty/default where Zod requires a value. The prompt
    // says "set to null for unknowable fields" but the profile schema is
    // strict. We preserve nulls in `gaps` and fill with defaults elsewhere.
    const hydrated = hydrateProfile(raw, this.creatorId);
    return voiceIntakeOutputSchema.parse(hydrated);
  }

  private async step(): Promise<string> {
    if (!this.systemPrompt) {
      this.systemPrompt = await loadSystemPrompt("voice-intake");
    }
    const client = getAnthropicClient();
    const msg = await client.messages.create({
      model: modelForTurn("voice-intake"),
      max_tokens: 1024,
      system: [
        this.systemPrompt,
        "",
        "If you have enough information to generate the profile (tone, 3+",
        "signature phrases/patterns, one analyzed sample, monetization context),",
        `append the literal token ${FINALIZE_MARKER} at the end of your next message.`,
      ].join("\n"),
      messages: this.history as Anthropic.Messages.MessageParam[],
    });
    const text = extractText(msg);
    this.history.push({ role: "assistant", content: text });
    return text;
  }
}

/**
 * Fill in defaults for null/missing optional fields so Zod validation passes.
 * The agent is instructed to return null for unknowable fields; this function
 * converts those into safe defaults and promotes the field names into `gaps`.
 */
function hydrateProfile(raw: unknown, creatorId: string): unknown {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Voice Intake returned non-object response");
  }
  const r = raw as Record<string, unknown>;
  const gaps = new Set<string>(Array.isArray(r.gaps) ? (r.gaps as string[]) : []);

  // Always anchor creator_id and version — these are runtime-owned fields.
  r.creator_id = creatorId;
  if (typeof r.version !== "number") r.version = 1;
  if (typeof r.last_updated !== "string") r.last_updated = new Date().toISOString();

  // Null-fill empty objects/arrays where the schema requires presence.
  const defaults: Array<[string, unknown]> = [
    ["identity", { name: "", niche: "", audience_description: "", content_mission: "" }],
    ["voice", {
      tone_keywords: [],
      avoid_phrases: [],
      signature_phrases: [],
      sentence_rhythm: "mixed",
      pov_default: "first",
      humor_register: "none",
    }],
    ["content_patterns", {
      newsletter_hook_style: "",
      cta_style: "",
      story_ratio: 0.5,
      preferred_formats: [],
    }],
    ["monetization", {
      products: [],
      funnel_stage_map: {
        awareness_topics: [],
        nurture_topics: [],
        conversion_topics: [],
      },
      upsell_trigger_topics: [],
    }],
    ["performance_signals", {
      top_open_rate_topics: [],
      top_click_topics: [],
      churn_risk_topics: [],
      last_benchmark_date: "",
    }],
  ];

  for (const [key, fallback] of defaults) {
    if (r[key] == null) {
      r[key] = fallback;
      gaps.add(key);
    }
  }

  r.gaps = Array.from(gaps);
  return r;
}
