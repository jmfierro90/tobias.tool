# Roadmap

Status reflects implemented code, not aspiration.

## Milestone 0 — Foundation (in progress)

Objective: establish contracts, CLI, diagnostics, documentation, and a secure local runtime. Acceptance: build and tests pass, `doctor` reports actionable prerequisites, outputs are schema-controlled. Remaining dependency: SQLite-backed project persistence. Risk: cross-platform binary discovery.

## Milestone 1 — AI-directed proof of concept (in progress)

Objective: complete repository-to-video generation. Implemented: analysis, bounded exploration, OpenAI structured direction, mock direction, approval, capture, render, probe, manifest. Acceptance still requires a successful real-model run and verified MP4 on a machine with Chromium and FFmpeg. Risk: application-specific locators and transient UI state.

## Milestone 2 — Capture and media reliability (planned)

Add authenticated session reuse, explicit mutation policy, cursor choreography, focused recapture, posters, contact sheets, robust animation waits, and retry limits. Acceptance: deterministic replay and actionable quality failures across two independent apps.

## Milestone 3 — Director Studio MVP (planned)

Add React/Vite/Tailwind/shadcn UI, Fastify API, SSE progress, project management, storyboard approval, screening room, and export controls. Acceptance: UI and CLI drive the same core services.

## Milestone 4 — Real-world validation (planned)

Validate Maese and another architecture without core special cases. Document access, discovered/captured features, failures, intervention, cost, duration, and measured media quality.

## Milestone 5 — Open-source release (planned)

Harden onboarding, CI, packaging, accessibility, and Windows/Linux/macOS behavior. No package or repository will be published without explicit authorization.
