import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONFIG_DIR_NAME,
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import {
  applySpeedMode,
  type Config,
  isSpeedMode,
  mergeProviders,
  type ModelRef,
  parseConfig,
  type SpeedMode,
  supportedModes,
} from "./core.ts";

const NAME = "speed-mode";
const STATUS: Record<SpeedMode, string | undefined> = {
  standard: undefined,
  fast: "⚡ fast",
  ultrafast: "⚡⚡ ultrafast",
};

function notify(ctx: ExtensionContext, message: string, type: "info" | "warning" | "error"): void {
  if (ctx.hasUI) ctx.ui.notify(message, type);
  // Print and JSON modes have no UI, and stdout is the program's output.
  else console.error(`${NAME}: ${message}`);
}

function loadConfig(path: string, ctx: ExtensionContext): Config {
  try {
    return parseConfig(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      notify(ctx, `Ignoring ${path}: ${(error as Error).message}`, "error");
    }
    return {};
  }
}

/** The mode last chosen in this session, or undefined if it was never changed. */
function savedMode(ctx: ExtensionContext): SpeedMode | undefined {
  const entry = ctx.sessionManager
    .getEntries()
    .findLast((entry) => entry.type === "custom" && entry.customType === NAME);
  const mode = entry?.type === "custom" ? (entry.data as { mode?: unknown })?.mode : undefined;
  return isSpeedMode(mode) ? mode : undefined;
}

export default function speedMode(pi: ExtensionAPI) {
  let providers = mergeProviders();
  let mode: SpeedMode = "standard";
  // Argument completion gets no context, so remember the selected model.
  let model: ModelRef | undefined;

  function setMode(next: SpeedMode, ctx: ExtensionContext): void {
    mode = next;
    pi.appendEntry(NAME, { mode });
    ctx.ui.setStatus(NAME, STATUS[mode]);
  }

  /** Turns the mode off when the model cannot use it. It stays off until chosen again. */
  function disableIfUnsupported(ctx: ExtensionContext): void {
    if (supportedModes(providers, model).includes(mode)) return;
    const label = mode === "fast" ? "Fast" : "Ultrafast";
    setMode("standard", ctx);
    notify(ctx, `${label} disabled: ${model?.id ?? "no model"} does not support it.`, "warning");
  }

  pi.registerFlag(NAME, {
    description: "Inference speed: standard, fast, or ultrafast",
    type: "string",
  });

  pi.on("session_start", (event, ctx) => {
    const global = loadConfig(join(getAgentDir(), `${NAME}.json`), ctx);
    // Faster modes cost more, so an untrusted project must not turn them on.
    const project = ctx.isProjectTrusted()
      ? loadConfig(join(ctx.cwd, CONFIG_DIR_NAME, `${NAME}.json`), ctx)
      : {};
    providers = mergeProviders(global, project);
    model = ctx.model;

    const flag = pi.getFlag(NAME);
    if (flag !== undefined && !isSpeedMode(flag)) {
      notify(ctx, `Ignoring --${NAME} ${flag}: use standard, fast, or ultrafast.`, "error");
    }
    const flagMode = isSpeedMode(flag) ? flag : undefined;
    const saved = savedMode(ctx);
    // The flag outlives reloads and session switches, so it only beats a saved choice at startup.
    const chosen = event.reason === "startup" ? (flagMode ?? saved) : (saved ?? flagMode);
    const initial = chosen ?? project.defaultMode ?? global.defaultMode ?? "standard";
    if (initial !== (saved ?? "standard")) setMode(initial, ctx);
    else {
      mode = initial;
      ctx.ui.setStatus(NAME, STATUS[mode]);
    }
    disableIfUnsupported(ctx);
  });

  pi.on("model_select", (event, ctx) => {
    model = event.model;
    disableIfUnsupported(ctx);
  });

  pi.on("before_provider_request", (event, ctx) =>
    applySpeedMode(event.payload, mode, providers, ctx.model),
  );

  pi.registerCommand(NAME, {
    description: "Set the inference speed for the current model",
    getArgumentCompletions: (prefix) => {
      const items = supportedModes(providers, model)
        .filter((value) => value.startsWith(prefix))
        .map((value) => ({ value, label: value }));
      return items.length > 0 ? items : null;
    },
    handler: async (args, ctx) => {
      const supported = supportedModes(providers, ctx.model);
      const requested =
        args.trim() ||
        (ctx.hasUI ? await ctx.ui.select(`Speed mode (now: ${mode})`, supported) : mode);
      if (requested === undefined) return;
      const next = supported.find((value) => value === requested);
      if (!next) {
        const name = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "no model";
        notify(
          ctx,
          `"${requested}" is not available for ${name}. Available: ${supported.join(", ")}.`,
          "error",
        );
        return;
      }
      if (next !== mode) setMode(next, ctx);
      notify(ctx, `Speed mode: ${mode}`, "info");
    },
  });
}
