---
id: spiffe://aal/case-001/subject/console-ui-five-bug
asserted: "Five related UI defects in the Ourobores console: topology no-resize, chat color parity, projects collapseable, light-mode coverage gaps, accent color not theming."
source: user
method: observed
confidence: unverified
verify: "Visual inspection after fixes: resize window -> canvas reflows; user/AI chat bubbles distinct color; projects rail collapses; light mode covers topology + log + menu tab; accent color ripples to all frames."
---

# Case: Console UI Five-Bug Investigation

**Status:** Open

## Symptoms

1. Live topology (CanvasModule) does not resize with the window.
2. Live log needs user chats and AI chats in visually distinct color frames.
3. Projects rail tab needs to be collapseable.
4. Light mode is incomplete: topology and live log are not updated; active menu tab is not updated.
5. Chosen menu/accent color does not update all frame coloring -- should function as a full theme.

## Suspects

- [[Suspect - Topology No Resize]]
- [[Suspect - Chat Color Frames]]
- [[Suspect - Projects Rail Collapseable]]
- [[Suspect - Light Mode Coverage Gaps]]
- [[Suspect - Accent Color Theming]]
