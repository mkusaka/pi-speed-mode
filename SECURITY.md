# Security policy

## Trust model

`pi-speed-mode` runs with the local user's permissions. Install only packages and versions you trust.

The extension reads `speed-mode.json` from the Pi agent directory and, for trusted projects only, from the project's `.pi` directory. A project config can turn on faster modes, which cost more. The extension makes no network requests of its own; it changes the speed fields of requests Pi already sends.

## Supported versions

Security fixes target the latest published package version.

## Report a vulnerability

Use GitHub private vulnerability reporting for this repository. Do not open a public issue for an undisclosed vulnerability.
