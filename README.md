# DomScan CLI

Official command-line client for the [DomScan API](https://domscan.net).

Requires Node.js 18.18 or newer.

## Install

```bash
npm install -g https://github.com/estevecastells/domscan-cli/releases/latest/download/domscan-cli.tgz
```

Run the same command to upgrade, then confirm the installed version:

```bash
domscan --version
```

## Quick Start

```bash
# Show all API operations from the live OpenAPI spec
domscan list

# Target a local DomScan server
domscan --local get-open-api-spec

# Call an authenticated API operation
export DOMSCAN_API_KEY=dsk_your_key_here
domscan check-domain-availability --name acme --tlds com,io

# Use the generic fallback caller
domscan call /v1/status --query name=acme --query tlds=com,io
```

## Base URL Selection

- Default: `https://domscan.net`
- Local: `--local` -> `http://127.0.0.1:8787`
- Custom: `--base-url https://staging.example.com`

You can also set `DOMSCAN_BASE_URL`.

## Authentication

For authenticated endpoints, provide either:

```bash
domscan --api-key dsk_your_key_here get-domain-health --domain example.com
```

or:

```bash
export DOMSCAN_API_KEY=dsk_your_key_here
domscan get-domain-health --domain example.com
```

## Useful Commands

```bash
domscan help
domscan list --search ssl
domscan docs get-domain-health
domscan get-tld-detail --tld io
domscan call /v1/prices/bulk --method POST --body '{"tlds":["com","io"]}'
```

## Output

JSON responses are formatted for the terminal by default. Use `--compact` for one-line JSON or `--raw` to print the response body unchanged.

Save successful responses, including CSV batch downloads, directly to a file:

```bash
domscan get-api-batch-results \
  --job-id job_123 \
  --format csv \
  --output results.csv
```

Existing files are protected. Add `--force` only when you intend to replace the output file.

## Resources

- [API documentation](https://domscan.net/docs)
- [CLI releases](https://github.com/estevecastells/domscan-cli/releases)
- [Issues](https://github.com/estevecastells/domscan-cli/issues)

## Related DomScan repositories

- **[domscan-mcp](https://github.com/estevecastells/domscan-mcp)** — Hosted MCP server wrapper for Claude, Cursor, VS Code, Codex and other AI agents
- **[domscan-sdk](https://github.com/estevecastells/domscan-sdk)** — Official DomScan API SDKs for Node.js, Python, Go, Ruby, PHP, Java, C#, Kotlin, Swift and Rust
- **[whois-parser-next](https://github.com/estevecastells/whois-parser-next)** — Community-maintained Ruby WHOIS parser sponsored by DomScan
- **[awesome-domain-intelligence](https://github.com/estevecastells/awesome-domain-intelligence)** — Curated list of tools, APIs and datasets for DNS, WHOIS/RDAP, SSL and brand protection
