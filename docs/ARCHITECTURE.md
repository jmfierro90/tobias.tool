# Architecture

```mermaid
flowchart LR
  CLI --> Core
  Studio[Future Studio] --> Core
  Core --> Repo[Repository analyzer]
  Core --> Explorer[Browser explorer]
  Core --> AI[AI director]
  Core --> Capture[Capture engine]
  Core --> Render[FFmpeg renderer]
  Repo --> Evidence[(JSON artifacts)]
  Explorer --> Evidence
  AI --> Storyboard[(Storyboard)]
  Storyboard --> Capture
  Capture --> Raw[(Raw footage)]
  Raw --> Render
  Render --> Export[(Trailer + manifest)]
```

AI chooses from evidence and emits Zod-validated plans. Browser execution and rendering remain deterministic. The model cannot execute shell commands, JavaScript, or access arbitrary files. `packages/core` is the shared orchestration boundary for CLI and future Studio.

The current filesystem state record is deliberately simple. SQLite becomes appropriate when resumable projects, concurrent jobs, and Studio queries arrive.
