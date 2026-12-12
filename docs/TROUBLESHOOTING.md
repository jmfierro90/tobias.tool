# Troubleshooting

- `pnpm not found`: enable Corepack or install pnpm 10.
- Chromium executable missing: run `pnpm exec playwright install chromium`.
- `ffmpeg` or `ffprobe` not found: install FFmpeg and add its binary directory to `PATH`.
- Storyboard stops: this is the approval gate; review it, then opt in with `--auto-approve`.
- Locator failure: inspect `reports/captures.json`; the live application changed or the observed label was ambiguous.
- OpenAI failure: verify the key, configured model, account access, and structured-output capability.
