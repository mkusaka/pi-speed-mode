import assert from "node:assert/strict";
import test from "node:test";
import { applySpeedMode, mergeProviders, parseConfig, supportedModes } from "../src/core.ts";

const openai = (id: string) => ({ provider: "openai", id, api: "openai-responses" });
const codex = (id: string) => ({ provider: "openai-codex", id, api: "openai-codex-responses" });
const claude = (id: string) => ({ provider: "anthropic", id, api: "anthropic-messages" });
const builtin = mergeProviders();

test("supports modes per provider and model", () => {
  assert.deepEqual(supportedModes(builtin, codex("gpt-6.2-astra")), [
    "standard",
    "fast",
    "ultrafast",
  ]);
  assert.deepEqual(supportedModes(builtin, openai("gpt-6.3-astra")), ["standard", "fast"]);
  assert.deepEqual(supportedModes(builtin, claude("claude-opus-5-5")), ["standard", "fast"]);
  assert.deepEqual(supportedModes(builtin, claude("claude-opus-5-6")), ["standard"]);
  assert.deepEqual(supportedModes(builtin, openai("unknown")), ["standard"]);
  assert.deepEqual(supportedModes(builtin, undefined), ["standard"]);
  assert.deepEqual(supportedModes(builtin, { ...openai("gpt-6.2-sol"), api: "other-api" }), [
    "standard",
  ]);
});

test("later configs override single models and extends inherits the merged table", () => {
  const providers = mergeProviders(
    {
      providers: {
        "openai-codex": { models: { "gpt-new": ["fast"], "gpt-6-sol": ["fast", "ultrafast"] } },
        "openai-codex-2": { extends: "openai-codex", models: { "gpt-6.2-sol": [] } },
        loop: { extends: "loop" },
      },
    },
    { providers: { "openai-codex": { models: { "gpt-6-sol": [] } } } },
  );
  const second = (id: string) => ({ ...codex(id), provider: "openai-codex-2" });
  assert.deepEqual(supportedModes(providers, codex("gpt-6-sol")), ["standard"]);
  assert.deepEqual(supportedModes(providers, codex("gpt-6-luna")), ["standard", "fast"]);
  assert.deepEqual(supportedModes(providers, second("gpt-new")), ["standard", "fast"]);
  assert.deepEqual(supportedModes(providers, second("gpt-6.2-sol")), ["standard"]);
  assert.deepEqual(supportedModes(providers, { ...codex("x"), provider: "loop" }), ["standard"]);
});

test("a custom Anthropic endpoint can enable a model the direct API rejects", () => {
  const providers = mergeProviders({
    providers: { gcp: { extends: "anthropic", models: { "claude-opus-5-6": ["fast"] } } },
  });
  const model = { ...claude("claude-opus-5-6"), provider: "gcp" };
  assert.deepEqual(supportedModes(providers, model), ["standard", "fast"]);
});

test("adds the request fields of each API", () => {
  const apply = (mode: "fast" | "ultrafast", model: ReturnType<typeof openai>) =>
    applySpeedMode({ model: model.id, stream: true }, mode, builtin, model);
  const id = "gpt-6.2-sol";
  assert.deepEqual(apply("fast", openai(id)), {
    model: id,
    stream: true,
    service_tier: "priority",
  });
  assert.deepEqual(apply("fast", codex(id)), {
    model: id,
    stream: true,
    service_tier: "priority",
  });
  assert.deepEqual(apply("ultrafast", codex(id)), {
    model: id,
    stream: true,
    service_tier: "ultrafast",
  });
  assert.deepEqual(apply("fast", claude("claude-opus-5-5")), {
    model: "claude-opus-5-5",
    stream: true,
    speed: "fast",
  });
});

test("leaves other requests unchanged", () => {
  const model = openai("gpt-6.3-astra");
  assert.equal(applySpeedMode({ model: model.id }, "standard", builtin, model), undefined);
  assert.equal(applySpeedMode({ model: model.id }, "ultrafast", builtin, model), undefined);
  assert.equal(applySpeedMode({ model: "gpt-6-luna" }, "fast", builtin, model), undefined);
  assert.equal(applySpeedMode({ model: model.id }, "fast", builtin, undefined), undefined);
});

test("keeps Pi's betas when a model needs the fast mode beta", () => {
  const providers = mergeProviders({
    providers: { anthropic: { models: { "claude-opus-5": ["fast"] } } },
  });
  assert.deepEqual(
    applySpeedMode(
      { model: "claude-opus-5", betas: ["oauth-2025-04-20"] },
      "fast",
      providers,
      claude("claude-opus-5"),
    ),
    {
      model: "claude-opus-5",
      speed: "fast",
      betas: ["oauth-2025-04-20", "fast-mode-2026-02-01"],
    },
  );
});

test("rejects invalid config", () => {
  assert.deepEqual(parseConfig('{"defaultMode":"fast"}'), { defaultMode: "fast" });
  for (const text of [
    "{",
    "[]",
    '{"defaultMode":"turbo"}',
    '{"providers":[]}',
    '{"providers":{"openai":{"extends":1}}}',
    '{"providers":{"openai":{"models":{"m":"fast"}}}}',
    '{"providers":{"openai":{"models":{"m":["standard"]}}}}',
  ]) {
    assert.throws(() => parseConfig(text), text);
  }
});
