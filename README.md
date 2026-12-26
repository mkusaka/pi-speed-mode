# pi-speed-mode

Pi extension that sets the inference speed (`standard`, `fast`, or `ultrafast`) of the current model, independently of the model and thinking level. It adds the provider's speed field to requests and registers no models or providers.

Faster modes cost more. Check your provider's pricing first.

## Install

```sh
pi install git:github.com/mkusaka/pi-speed-mode
```

The npm package is not published yet. Once it is, use `pi install npm:pi-speed-mode`.

## Usage

```text
/speed-mode              choose from the modes the current model supports
/speed-mode fast
/speed-mode ultrafast
/speed-mode standard
```

```sh
pi --speed-mode fast
pi -p --model openai-codex/gpt-6.2-astra --speed-mode ultrafast "Implement ..."
```

Completion and validation follow the current provider and model. The footer shows `⚡ fast` or `⚡⚡ ultrafast` while a faster mode is on. It shows what is requested; the provider may still serve a request at standard speed.

Switching to a model that does not support the current mode turns it off and says so. It stays off when you switch back, and ultrafast never becomes fast by itself. If `--speed-mode` or `defaultMode` asks for a mode the model does not support, Pi prints a warning and runs at standard speed.

The mode is saved in the session. At startup the order is `--speed-mode`, the session's saved mode, project `defaultMode`, global `defaultMode`, `standard`.

## What is sent

| API                      | `fast`                     | `ultrafast`                 |
| ------------------------ | -------------------------- | --------------------------- |
| `openai-responses`       | `service_tier: "priority"` | `service_tier: "ultrafast"` |
| `openai-completions`     | `service_tier: "priority"` | `service_tier: "ultrafast"` |
| `openai-codex-responses` | `service_tier: "priority"` | `service_tier: "ultrafast"` |
| `anthropic-messages`     | `speed: "fast"`            | not supported               |

`standard` leaves the request unchanged, so an OpenAI project whose default service tier is Fast still runs fast.

## Supported models

The built-in table is [src/defaults.json](src/defaults.json), keyed by provider and model ID. It covers `openai`, `openai-codex`, and `anthropic`. Ultrafast is listed for `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, and `gpt-6-astra`. Models that are not listed only get `standard`. Whether your account or plan may use a mode is up to the provider.

Two Claude models are off by default:

- `claude-opus-5-6`: the direct Anthropic API has no fast mode for it; Google Cloud does.
- `claude-opus-5`: a research preview that needs access from Anthropic. If you have it, add the model to your config; the required beta is sent for you.

## Configuration

`~/.pi/agent/speed-mode.json` (global) and `.pi/speed-mode.json` (project, only when the project is trusted). Project settings win over global ones, and both win over the built-in table, model by model.

```json
{
  "defaultMode": "standard",
  "providers": {
    "openai": {
      "models": {
        "gpt-new-model": ["fast", "ultrafast"],
        "gpt-6-luna": []
      }
    },
    "openai-codex-2": {
      "extends": "openai-codex"
    },
    "my-claude-on-gcp": {
      "extends": "anthropic",
      "models": {
        "claude-opus-5-6": ["fast"]
      }
    }
  }
}
```

- An empty array turns faster modes off for that model.
- `extends` inherits another provider's models, including your additions to it. The request field follows the model's API, so the provider must use one of the APIs above.
- An invalid file is reported and ignored.

## Limitations

- Pi's cost display does not account for ultrafast or for Claude fast mode, so real cost is higher than shown. With ChatGPT sign-in (the `openai` or `openai-codex` provider), fast is not counted either: responses report `service_tier: "default"` even when the request ran faster.
- Virtual models are not supported: the requests they route to another model are left unchanged.

## Release

Publishing runs from `.github/workflows/publish.yml` with npm trusted publishing (OIDC, no token) and provenance. Bump `version` in `package.json`, commit, and push the matching `v<version>` tag. The workflow checks that the tag matches `package.json`, runs the checks through `prepack`, and skips versions already on npm.

## License

MIT
