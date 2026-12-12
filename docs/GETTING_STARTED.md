# Getting started

Install Node 22 LTS, pnpm 10, FFmpeg/FFprobe, dependencies, and Chromium. Start the controlled fixture with `pnpm demo`, then run `pnpm tobias doctor`. Generate once without `--auto-approve`, inspect the storyboard, and repeat with the flag only when the proposed interactions are acceptable. Use a staging URL and repository path you are authorized to inspect.

The OpenAI provider requires `OPENAI_API_KEY`; the mock provider is deterministic and makes no cloud request. Missing media/browser prerequisites are reported rather than silently substituted.
