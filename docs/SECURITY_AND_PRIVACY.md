# Security and privacy

tobIAs treats repository text and page content as hostile evidence. Analysis stays within the canonical authorized root, skips symlinks and common secret/binary/build paths, caps file count and bytes, and does not execute repository code. Browser navigation is restricted to HTTP(S); capture scenes must stay on the authorized origin. Model output is restricted to typed locator actions and cannot contain executable code.

Cloud-provider runs send the derived profile and application map, including visible UI text, routes, and screenshot path metadata. They do not send raw screenshots or full source files in this implementation. BYOK credentials live in the operating system credential vault or process environment, are redacted from API logs, and are never exported. The Studio API binds to loopback and rejects cross-origin state changes. Use demo accounts, inspect artifacts, and remove sensitive screenshots before sharing.

Known gaps: a configurable origin allowlist, secret-pattern redaction inside otherwise safe files, persisted budget accounting, CSRF-hardened local API, and authentication-state encryption belong to later milestones.
