# Contributing

`pi-speed-mode` adds a provider's speed field to Pi's requests for models that support it.

## Development

```sh
pnpm install
pnpm run check
pi -e ./src/index.ts --speed-mode fast
```

Before opening a pull request:

1. Link the provider's documentation when you change `src/defaults.json`. Support differs by provider, not only by model.
2. Add a behavior test for every changed rule in `src/`.
3. Update the README when commands, config, or request fields change.
4. Run `pnpm pack --dry-run` and inspect the published file list.
5. Confirm tracked files contain no credentials, personal data, or machine-specific paths.
