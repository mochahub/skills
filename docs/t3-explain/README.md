# t3-explain

Turns "explain this to me" into a short, numbered visual page: how the system works, what broke, why the obvious fix fails, what the fix does, the real code line by line, and before/after evidence. In [T3 Code](https://t3.codes) the page renders inline in the thread. Other harnesses save it as a standalone HTML file.

![Sample explainer rendered from the bundled template](images/sample.png)

## Install

```bash
npx skills@latest add zahin-mohammad/skills --skill t3-explain -g
```

When developing locally, symlink `skills/t3-explain` into each harness's skills directory instead (see the repo README).

## Use

Ask for it directly ("explain this fix visually", "walk me through this diff", "this code looks like gibberish, visualize it"), or invoke the skill by name.

## What's in the skill

| Path | Purpose |
| :--- | :--- |
| `skills/t3-explain/SKILL.md` | Workflow: gather real material, section arc, writing rules, render steps, checklist |
| `skills/t3-explain/references/patterns.md` | Visual vocabulary: when to use each component and its states |
| `skills/t3-explain/assets/explainer-template.html` | Self-contained CSS and one sample of every component |

## Theming

The template reads T3 Code's theme variables (`--foreground`, `--card`, `--primary`, …) when they exist, and falls back to a built-in neutral light/dark palette otherwise. Add `class="standalone"` to `<body>` outside T3 to give the page its own background and gutter.
