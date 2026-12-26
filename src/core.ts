import defaults from "./defaults.json" with { type: "json" };

export const SPEED_MODES = ["standard", "fast", "ultrafast"] as const;
export type SpeedMode = (typeof SPEED_MODES)[number];
type FastMode = Exclude<SpeedMode, "standard">;

export interface ProviderConfig {
  /** Inherit another provider's model table, including the user's additions to it. */
  extends?: string;
  models?: Record<string, FastMode[]>;
}
export type Providers = Record<string, ProviderConfig>;
export interface Config {
  defaultMode?: SpeedMode;
  providers?: Providers;
}
/** The fields of a Pi model that decide speed support. */
export interface ModelRef {
  provider: string;
  id: string;
  api: string;
}

type RequestFields = Partial<Record<FastMode, Record<string, string>>>;

/** "priority" is the older name of the "fast" tier. ChatGPT sign-in rejects "fast". */
const OPENAI_FIELDS: RequestFields = {
  fast: { service_tier: "priority" },
  ultrafast: { service_tier: "ultrafast" },
};

/** Request fields per API. The provider table decides whether a model may use them. */
const REQUEST_FIELDS: Record<string, RequestFields> = {
  "openai-responses": OPENAI_FIELDS,
  "openai-completions": OPENAI_FIELDS,
  "openai-codex-responses": OPENAI_FIELDS,
  "anthropic-messages": { fast: { speed: "fast" } },
};

const FAST_MODE_BETA = "fast-mode-2026-02-01";
/** Research preview: needs the beta and account access, so it is not in defaults.json. */
const FAST_MODE_BETA_MODELS = ["claude-opus-5"];

export function isSpeedMode(value: unknown): value is SpeedMode {
  return (SPEED_MODES as readonly unknown[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses a speed-mode.json file. Throws on anything it does not understand. */
export function parseConfig(text: string): Config {
  const config: unknown = JSON.parse(text);
  if (!isRecord(config)) throw new Error("expected a JSON object");
  if (config.defaultMode !== undefined && !isSpeedMode(config.defaultMode)) {
    throw new Error(`defaultMode must be one of ${SPEED_MODES.join(", ")}`);
  }
  const providers = config.providers ?? {};
  if (!isRecord(providers)) throw new Error("providers must be an object");
  for (const [name, provider] of Object.entries(providers)) {
    if (!isRecord(provider)) throw new Error(`providers.${name} must be an object`);
    if (provider.extends !== undefined && typeof provider.extends !== "string") {
      throw new Error(`providers.${name}.extends must be a provider name`);
    }
    const models = provider.models ?? {};
    if (!isRecord(models)) throw new Error(`providers.${name}.models must be an object`);
    for (const [id, modes] of Object.entries(models)) {
      if (
        !Array.isArray(modes) ||
        !modes.every((mode) => isSpeedMode(mode) && mode !== "standard")
      ) {
        throw new Error(
          `providers.${name}.models["${id}"] must be an array of "fast" and "ultrafast"`,
        );
      }
    }
  }
  return config as Config;
}

/** Merges provider tables onto the built-in one, model by model. Later configs win. */
export function mergeProviders(...configs: Config[]): Providers {
  const merged: Providers = { ...(defaults as Providers) };
  for (const { providers } of configs) {
    for (const [name, provider] of Object.entries(providers ?? {})) {
      merged[name] = {
        ...merged[name],
        ...provider,
        models: { ...merged[name]?.models, ...provider.models },
      };
    }
  }
  return merged;
}

/** Modes the model accepts. "standard" always works; unknown models get nothing else. */
export function supportedModes(providers: Providers, model: ModelRef | undefined): SpeedMode[] {
  const fields = model && REQUEST_FIELDS[model.api];
  if (!fields) return ["standard"];
  const seen = new Set<string>();
  let name: string | undefined = model.provider;
  let modes: FastMode[] | undefined;
  while (name !== undefined && !modes && !seen.has(name)) {
    seen.add(name);
    modes = providers[name]?.models?.[model.id];
    name = providers[name]?.extends;
  }
  return SPEED_MODES.filter(
    (mode) => mode === "standard" || (modes?.includes(mode) && fields[mode] !== undefined),
  );
}

/**
 * Returns the payload with the speed fields added, or undefined to send it unchanged.
 * The payload's model must be the selected one: extensions and virtual models can send others.
 */
export function applySpeedMode(
  payload: unknown,
  mode: SpeedMode,
  providers: Providers,
  model: ModelRef | undefined,
): Record<string, unknown> | undefined {
  if (mode === "standard" || !model || !isRecord(payload) || payload.model !== model.id) {
    return undefined;
  }
  if (!supportedModes(providers, model).includes(mode)) return undefined;
  const next = { ...payload, ...REQUEST_FIELDS[model.api]?.[mode] };
  if (model.api !== "anthropic-messages" || !FAST_MODE_BETA_MODELS.includes(model.id)) return next;
  // Not the anthropic-beta header: setting that replaces every beta Pi would send, OAuth included.
  const betas = Array.isArray(payload.betas) ? payload.betas : [];
  return { ...next, betas: [...new Set([...betas, FAST_MODE_BETA])] };
}
