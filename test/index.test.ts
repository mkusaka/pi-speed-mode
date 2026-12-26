import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import speedMode from "../src/index.ts";

const astra = { provider: "openai-codex", id: "gpt-6.2-astra", api: "openai-codex-responses" };
const fastOnly = { ...astra, id: "gpt-6.3-astra" };

/** Loads the extension against a fake Pi whose session entries survive a reload. */
function setup(options: { flag?: string; global?: object; project?: object; trusted?: boolean }) {
  const agentDir = mkdtempSync(join(tmpdir(), "speed-mode-agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "speed-mode-cwd-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
  if (options.global) {
    writeFileSync(join(agentDir, "speed-mode.json"), JSON.stringify(options.global));
  }
  if (options.project) {
    mkdirSync(join(cwd, ".pi"));
    writeFileSync(join(cwd, ".pi", "speed-mode.json"), JSON.stringify(options.project));
  }
  const entries: object[] = [];
  const notices: string[] = [];
  const state = { status: undefined as string | undefined };
  let handlers: Record<string, any> = {};
  let command: any;
  const ctx: any = {
    cwd,
    model: astra,
    hasUI: true,
    isProjectTrusted: () => options.trusted ?? true,
    sessionManager: { getEntries: () => entries },
    ui: {
      notify: (message: string) => notices.push(message),
      setStatus: (_key: string, text: string | undefined) => (state.status = text),
      select: async (_title: string, choices: string[]) => choices.at(-1),
    },
  };
  return {
    notices,
    state,
    start(reason: string, model = ctx.model) {
      handlers = {};
      ctx.model = model;
      speedMode({
        on: (name: string, handler: unknown) => (handlers[name] = handler),
        registerFlag: () => {},
        getFlag: () => options.flag,
        registerCommand: (_name: string, value: unknown) => (command = value),
        appendEntry: (customType: string, data: unknown) =>
          entries.push({ type: "custom", customType, data }),
      } as any);
      handlers.session_start({ reason }, ctx);
    },
    select(model: typeof astra) {
      ctx.model = model;
      handlers.model_select({ model }, ctx);
    },
    run: (args: string) => command.handler(args, ctx),
    complete: (prefix: string) =>
      command.getArgumentCompletions(prefix)?.map((item: { value: string }) => item.value),
    tier: () =>
      handlers.before_provider_request({ payload: { model: ctx.model.id } }, ctx)?.service_tier,
  };
}

test("completes and validates against the current model", async () => {
  const pi = setup({});
  pi.start("startup");
  assert.deepEqual(pi.complete(""), ["standard", "fast", "ultrafast"]);
  await pi.run("fast");
  assert.equal(pi.tier(), "priority");
  pi.select(fastOnly);
  assert.deepEqual(pi.complete(""), ["standard", "fast"]);
  assert.equal(pi.complete("u"), undefined);
  await pi.run("ultrafast");
  assert.match(pi.notices.at(-1)!, /"ultrafast" is not available for openai-codex\/gpt-6\.3-astra/);
  assert.equal(pi.tier(), "priority");
  assert.equal(pi.state.status, "⚡ fast");
});

test("no argument opens the selector", async () => {
  const pi = setup({});
  pi.start("startup");
  await pi.run("");
  assert.equal(pi.tier(), "ultrafast");
});

test("an unsupported model turns the mode off for good, even across a reload", () => {
  const pi = setup({ flag: "ultrafast" });
  pi.start("startup");
  assert.equal(pi.tier(), "ultrafast");
  pi.select(fastOnly);
  assert.deepEqual(pi.notices, ["Ultrafast disabled: gpt-6.3-astra does not support it."]);
  assert.equal(pi.state.status, undefined);
  pi.select(astra);
  assert.equal(pi.tier(), undefined);
  pi.start("reload");
  assert.equal(pi.tier(), undefined);
});

test("initial mode: flag, then session, then project, then global", async () => {
  const configs = { global: { defaultMode: "ultrafast" }, project: { defaultMode: "fast" } };
  const project = setup(configs);
  project.start("startup");
  assert.equal(project.tier(), "priority");

  const untrusted = setup({ ...configs, trusted: false });
  untrusted.start("startup");
  assert.equal(untrusted.tier(), "ultrafast");

  const flag = setup({ ...configs, flag: "standard" });
  flag.start("startup");
  assert.equal(flag.tier(), undefined);
  await flag.run("ultrafast");
  flag.start("reload");
  assert.equal(flag.tier(), "ultrafast");
  flag.start("startup");
  assert.equal(flag.tier(), undefined);
});

test("reports an invalid flag and an invalid config, then runs at standard speed", () => {
  const pi = setup({ flag: "turbo", global: { defaultMode: "turbo" } });
  pi.start("startup");
  assert.equal(pi.notices.length, 2);
  assert.equal(pi.tier(), undefined);
});
