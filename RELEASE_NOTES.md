DomScan CLI v0.2.0 refreshes the command-line client for the current DomScan API.

Install or upgrade:

```bash
npm install -g https://github.com/estevecastells/domscan-cli/releases/latest/download/domscan-cli.tgz
```

Changes:

- Save successful responses, including CSV batch downloads, with `--output <file>`.
- Protect existing output files by default, with an explicit `--force` override.
- Check output paths before making API requests so an existing file cannot waste a paid request.
- Updated package metadata and documentation for v0.2.0.
- Replaced outdated Worker references with current local server guidance.
- Retained OpenAPI-driven commands plus `list`, `docs`, and generic `call` modes.
- Added automated tests across Node.js 18.18, 20, and 22.
