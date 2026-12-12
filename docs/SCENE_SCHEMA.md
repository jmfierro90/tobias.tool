# Scene schema

A scene has a stable ID, title, description, start URL, rationale, visual-impact score, expected outcome, bounded duration, and no more than 20 actions. Supported actions are `click`, `hover`, `fill`, `waitForVisible`, and `hold`. Locator strategies are `role`, `text`, `label`, `testId`, and last-resort `css`.

No action can run JavaScript, shell commands, filesystem operations, network requests, or coordinate clicks. Mutation approval is currently at storyboard level; fine-grained mutation policy is planned.
