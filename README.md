# tobIAs — Showcase Directoir

**Your code. Your product. Directed by AI.**

tobIAs is an open-source, local-first developer tool that studies a repository and its running web application, identifies showcase-worthy interactions, turns them into validated browser scenes, captures real footage, and renders a product trailer. The spelling **Showcase Directoir** and capitalization **tobIAs** are intentional.

This repository currently contains the Milestone 1 CLI vertical slice. It produces real browser recordings and an MP4 when its runtime prerequisites are installed. It does not simulate Studio progress or claim unimplemented providers.

## What works

- Safe, bounded local repository inspection with sensitive-file and symlink exclusions.
- Live application inspection using Chromium and observable DOM evidence.
- Structured storyboard generation through OpenAI or a deterministic offline director.
- An explicit approval gate before browser interactions occur.
- Validated declarative scene actions—no model-generated JavaScript or shell commands.
- 1920×1080 Playwright capture, screenshots, deterministic FFmpeg composition, FFprobe validation.
- Persisted stage, analysis, storyboard, capture report, quality report, and public manifest.
- A controlled interactive demo and deterministic unit tests.

## Prerequisites

- Node.js 22 LTS (Node 24 is accepted for development but is not an LTS baseline).
- pnpm 10.
- FFmpeg and FFprobe on `PATH`.
- Chromium installed through Playwright.
- A user-owned provider credential for model-directed runs, configured securely in Studio.

## Quick start

```bash
corepack enable
pnpm install
pnpm exec playwright install chromium
pnpm demo
```

Open the BYOK provider selector:

```bash
pnpm studio
```

Visit `http://127.0.0.1:4174`. The recommended path is **Continue with ChatGPT**: eligible Plus and Pro users authorize local plan usage through OpenAI's public OAuth/OIDC flow without configuring an API key. OpenRouter, OpenAI API, Claude and Gemini remain available under advanced connections. OAuth tokens and API credentials are stored in the operating system credential vault, never in this repository.

The Vercel-style GitHub repository selector uses a GitHub App and a minimal authentication broker. Registration and deployment are documented in [GitHub App integration](docs/GITHUB_APP.md).

In another terminal:

```bash
pnpm tobias doctor
pnpm tobias generate --url http://127.0.0.1:4173 --repo . --provider mock
```

The first run stops at the storyboard approval checkpoint. Inspect `output/direction/storyboard.json`, then authorize browser actions:

```bash
pnpm tobias generate --url http://127.0.0.1:4173 --repo . --provider mock --auto-approve
```

For a real AI-directed storyboard after connecting a provider in Studio:

```bash
pnpm tobias generate --url https://your-app.example --repo ../your-app --provider openai --model gpt-5-mini
```

Cloud inference receives the structured product profile and the observed application map, not arbitrary full repository contents. Source documents are treated as untrusted evidence. Review [Security and privacy](docs/SECURITY_AND_PRIVACY.md) before using private code.

## Output

Generated artifacts follow a stable layout under `output/`: analysis, direction, raw recordings, screenshots, trailers, reports, execution state, and `manifest.json`. Raw footage remains separate from the rendered trailer.

## Current limitations

- The polished React Studio, authenticated session handoff, cancellation API, SSE server, SQLite persistence, recapture loop, and additional AI providers remain planned.
- The offline director is evidence-based but heuristic; it exists for repeatable tests and zero-cost evaluation, not as a substitute for the AI workflow.
- Capture uses Playwright's stable recording API at 30 FPS. Actual media properties are reported rather than overstated.
- Audio is intentionally omitted.

See [Getting started](docs/GETTING_STARTED.md), [architecture](docs/ARCHITECTURE.md), [CLI reference](docs/CLI_REFERENCE.md), [roadmap](ROADMAP.md), and [contributing](CONTRIBUTING.md).

## License

Original project code is proposed under the [MIT License](LICENSE). Dependencies retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).
