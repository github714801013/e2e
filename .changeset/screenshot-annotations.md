---
"@e2e-dev/core": patch
"e2e": patch
---

`app.screenshot` takes an optional second argument, `{ annotations }`: each `{ target, label }` pair draws a red box and a numbered Chinese-capable label on the saved PNG, and a target that matches none or several nodes is skipped with a warning while the screenshot still saves. The `screenshot` session tool in `e2e mcp` takes the same `annotations` beside `path`, in `locate`'s JSON target syntax; annotations without `path` are `INVALID_ARGUMENT`. Without a headless Chromium the compositor falls back to red boxes and numbers, and `locator.screenshot` and the agent's own screenshots carry no annotations.
