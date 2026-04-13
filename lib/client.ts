import Anthropic from "@anthropic-ai/sdk";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Anthropic client factory and prompt loader.
 *
 * Per-turn model selection is environment-overridable so ProPlan OS operators
 * can swap in Haiku for volume or Opus for quality without code changes.
 */

export type TurnName =
  | "voice-intake"
  | "content-brief"
  | "draft-generation"
  | "publish-package";

const DEFAULT_MODELS: Record<TurnName, string> = {
  // Voice Intake synthesizes interview transcripts into the core moat primitive —
  // use the strongest model to avoid profile drift from day one.
  "voice-intake": "claude-opus-4-6",
  "content-brief": "claude-sonnet-4-6",
  "draft-generation": "claude-sonnet-4-6",
  // Publish Package does lightweight formatting and prediction — cheaper tier is fine.
  "publish-package": "claude-sonnet-4-6",
};

const ENV_MODEL_KEYS: Record<TurnName, string> = {
  "voice-intake": "PRESSLANE_MODEL_VOICE_INTAKE",
  "content-brief": "PRESSLANE_MODEL_CONTENT_BRIEF",
  "draft-generation": "PRESSLANE_MODEL_DRAFT_GENERATION",
  "publish-package": "PRESSLANE_MODEL_PUBLISH_PACKAGE",
};

export function modelForTurn(turn: TurnName): string {
  const override = process.env[ENV_MODEL_KEYS[turn]];
  return override && override.length > 0 ? override : DEFAULT_MODELS[turn];
}

let cachedClient: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
  if (cachedClient) return cachedClient;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Presslane agents require a Claude API key.",
    );
  }
  cachedClient = new Anthropic({ apiKey });
  return cachedClient;
}

/** Test-only: inject a mock Anthropic client. */
export function __setAnthropicClient(client: Anthropic | null): void {
  cachedClient = client;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const promptsDir = join(__dirname, "..", "prompts");

const promptCache = new Map<TurnName, string>();

/**
 * Load a turn's system prompt from prompts/*.md. These files are the source
 * of truth — they mirror §4 of Agent.md.txt verbatim and must never diverge.
 */
export async function loadSystemPrompt(turn: TurnName): Promise<string> {
  const cached = promptCache.get(turn);
  if (cached) return cached;
  const path = join(promptsDir, `${turn}.md`);
  const contents = await readFile(path, "utf8");
  promptCache.set(turn, contents);
  return contents;
}

/**
 * Extract the first text block from a Claude message. Presslane agents use
 * non-streaming structured output, so there's always exactly one text block.
 */
export function extractText(message: Anthropic.Messages.Message): string {
  for (const block of message.content) {
    if (block.type === "text") return block.text;
  }
  throw new Error("Claude response contained no text block");
}

/**
 * Strip markdown code fences that Claude sometimes wraps JSON in despite
 * the "no markdown wrapper" instruction. Defensive — the prompt says not to,
 * but we parse robustly anyway.
 */
export function parseJsonResponse<T = unknown>(text: string): T {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  const body = fencedMatch?.[1] ?? trimmed;
  return JSON.parse(body) as T;
}
