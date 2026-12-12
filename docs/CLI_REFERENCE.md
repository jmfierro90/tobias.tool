# CLI reference

`pnpm tobias doctor` checks Node, pnpm, FFmpeg, FFprobe, optional OpenAI configuration, and workspace access.

`pnpm tobias generate --url <http-url> --repo <directory>` analyzes and writes a storyboard with the mock provider. Options: `--provider mock|openai`, `--model <id>`, `--output <directory>`, `--duration <seconds>`, and `--auto-approve`. Without explicit approval, execution stops safely after writing the storyboard.
