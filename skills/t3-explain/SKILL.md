---
name: t3-explain
description: >-
  Explain a code change, fix, bug, design, or concept as a visual, step-by-step HTML page, rendered inline
  in T3 Code (html_preview, then html_render) or saved as a standalone HTML file in other harnesses. Use when
  the user asks to visualize, diagram, illustrate, or "walk me through" something, or says code, a diff, or
  an explanation is gibberish or hard to follow. Not for quick factual answers or when the user wants text only.
---

# t3-explain: visual explainers

Goal: one page that someone new to the system can follow from top to bottom, and an expert can skim in 20 seconds. Real code, real output, every term defined, one idea per section.

## 1. Gather real material first

- Read the actual code, diff, logs, test output, and generated artifacts before you design anything. Use real line numbers, real error text, and real before/after output. If you have to illustrate something you could not observe, label it **illustrative**.
- Write the story in one sentence before you build the page: what the system does, what broke or changed, why the obvious fix fails (if it does), what the fix does, and how you know it works.

## 2. Structure: numbered sections, one idea each

The default arc for a fix or change. Drop sections that don't apply, but keep the order.

1. **How it works.** A plain-language mental model of the part of the system involved.
2. **What broke / what changed.** A flow from cause to symptom.
3. **The trap.** The constraint that rules out the obvious fix. Include it only if one exists.
4. **The fix.** The mechanism, drawn as a diagram.
5. **The code, line by line.** The real lines with the key ones highlighted, plus a short note per line or range.
6. **Result.** Before and after (output, schema, UI, or metric), plus one line on how it was verified.

Other arcs:
- **Concept:** mental model, then parts, then how data flows, then one edge case, then code.
- **Diff walkthrough:** each file's purpose, then the flow before and after, then the risky lines.

## 3. Writing rules

- Each heading states the finding, not the topic: "Why we can't just add one entry", not "Merge behaviour".
- Define every term of art in the sentence where it first appears, for example "a Proxy, a JavaScript object that runs a function every time a property is read".
- Keep prose to three sentences or fewer per section. Let the visual carry the explanation.
- Use at most one status chip per section: `VALIDATED`, `WARNING`, or `BLOCKER`. Never bury a caveat. Show an unverified claim or a fragile dependency as `WARNING`.
- Leave out secrets, tokens, internal hostnames, and customer data.

## 4. Choose visuals that mirror the mechanism

`references/patterns.md` holds the vocabulary and markup. `assets/explainer-template.html` holds the CSS and one sample of each component. Copy the template and replace the samples.

| The mechanism is… | Use |
| :--- | :--- |
| A lookup, merge, config, permission, or state table | **Cell-state table**: present / missing / dropped / ours / inherited |
| A pipeline, or cause leading to a symptom | **Flow**: steps joined by arrows, with the failing step outlined |
| Branching, dispatch, or fallback | **Fork lanes**: input, then which path, then result |
| Code | **Annotated code**: highlighted lines plus a tag/note grid |
| A change to data, output, or UI | **Before/after panels** |
| Messages between actors | **Sequence rows**, or Mermaid if the harness renders it |

## 5. Render

**In T3 Code** (the `html_preview` and `html_render` tools exist; load them through tool search if they are deferred):
1. Write the page to a file in the session's scratch or temp directory.
2. Run `html_preview` on it in dark mode (the default) and in light mode. Fix wrapping, overflow, clipped text, and arrows left alone on a wrapped line. Preview at a width of 390 if the layout is dense.
3. Run `html_render` with the path and the `contentHeight` the preview reported.
4. In the reply, say only what the page doesn't, such as an open question or an offer. Don't describe the page.

The template already follows T3's frame rules: no background, border, or side padding on html, body, or the outer element; theme CSS variables; and no `vh` or `height: 100%`.

**In other harnesses:** add `class="standalone"` to `<body>`, which gives the page its own background, gutter, and light/dark palette. Save it as a `.html` file where the user asked, or in the temp directory, and give the absolute path. Open it with the platform opener only if the user asked. If the harness has its own page or artifact tool, publish through that instead.

## 6. Checklist before rendering

- Every code line shown exists at that line number, and every output shown is real or labelled illustrative.
- Every acronym and term of art is defined on first use.
- At phone width there is no horizontal page scroll. Tables and code scroll inside their own boxes.
- The page is readable in both light and dark mode.
