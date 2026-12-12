# AI pipeline

The analyzer reads a bounded set of relevant text files, excluding sensitive names, generated directories, Git data, and symlinks. The explorer validates the running product and records visible controls. The director receives only a compact product profile and application map. Its system policy labels all evidence as untrusted and restricts output to the scene schema.

The offline director deterministically chooses observed controls for CI. A live OpenAI run uses structured output and must be separately reported; mocked success is never evidence of live-model behavior.

```mermaid
stateDiagram-v2
  [*] --> VALIDATING_INPUT
  VALIDATING_INPUT --> ANALYZING_REPOSITORY
  ANALYZING_REPOSITORY --> EXPLORING_APPLICATION
  EXPLORING_APPLICATION --> GENERATING_STORYBOARD
  GENERATING_STORYBOARD --> AWAITING_APPROVAL
  AWAITING_APPROVAL --> CAPTURING: approved
  CAPTURING --> RENDERING
  RENDERING --> VALIDATING_OUTPUT
  VALIDATING_OUTPUT --> COMPLETED
  state FAILED
```
