# Provider configuration

Run `pnpm studio` and open `http://127.0.0.1:4174`. **Continue with ChatGPT** is the primary local flow. It uses dynamic client registration, OAuth/OIDC with PKCE, a loopback callback, verified ID tokens, and the explicitly granted `chatgpt.tokens.use.direct` scope. Eligible Plus and Pro accounts can power Responses API requests from their ChatGPT plan without an API key.

OpenRouter, OpenAI API, Anthropic Claude, and Google Gemini remain advanced BYOK options. Credentials and ChatGPT tokens are stored in the operating system credential vault and never written to project files, logs, browser storage, or exports.

The CLI accepts `--provider chatgpt|openrouter|openai|anthropic|google` and a provider-specific `--model`. Environment variables remain available for CI: `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and `GEMINI_API_KEY`. `--provider mock` remains deterministic and free. Model IDs are configuration, never business-logic constants. Each selected model must support structured output.
