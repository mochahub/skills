# Visual vocabulary

Every component below has a working sample in `../assets/explainer-template.html`. Copy the markup from there. This file covers when to use each component and the states it supports.

## Section header

```html
<h2><span class="n">2</span> Setting one key wiped the section <span class="chip bad">BLOCKER</span></h2>
<p>One to three sentences. Define each new term inline.</p>
```

- Number the sections so the reader can refer to them ("see step 3").
- Chips: `chip ok` for `VALIDATED`, `chip warn` for `WARNING` or `TRAP`, and `chip bad` for `BLOCKER` or `BROKEN`. Use one per section at most.

## Cell-state table

Use it for lookups, merges, config layering, permission matrices, feature flags, or cache contents: anything that has rows and keys. The same table is often shown two or three times (before, broken, fixed) with only the cell states changing. That repetition is the explanation.

| Class | Meaning |
| :--- | :--- |
| *(none)* | present / works |
| `missing` | dashed outline, red text: nothing there |
| `dropped` | faded and struck through: it existed but was lost |
| `ours` | accent outline: what we added or override |
| `inherited` | alternate outline: falls through to an existing value |

Wrap it in `<div class="scroll">` so wide tables scroll inside their own box.

## Flow

A cause-to-symptom chain or a pipeline. Three to five steps work best.

- `.step` holds a small `<b>` label (the stage name) followed by content, often a `<code>`.
- Add `bad` to the step where it goes wrong and to every step it breaks after that. Use `good` for success and `alt` for a fallback path.
- Arrows are `<div class="arrow">→</div>`. At phone width the flow stacks vertically and the arrows rotate.

## Fork lanes

Use them for dispatch, fallback, routing, or if/else logic. Each lane is one input (`.q`), an arrow, and the step it reaches. Two or three lanes is enough.

## Annotated code

```html
<pre class="code"><div class="ln hl"><span>13</span><span>code…</span></div></pre>
<div class="notes"><span class="tag">L13</span><span>Why this line matters.</span></div>
```

- Use real line numbers from the file. Skip unrelated lines and add a `ln gap` row with `…` in its place.
- Highlight (`hl`) only the lines the notes discuss. Each note says *why* the line exists, not what it does.
- Escape `<`, `>`, and `&` in the code.

## Before/after panels

Two `.panel` boxes inside `.cols`, each with an `<h3>` and a chip. Trim both sides to the part that changed, and keep their shape parallel so the difference is obvious. They stack at phone width.

## Sequence rows

Use them for messages between two or three actors (client, server, database). Each row is `actor`, `msg`, `actor`. Add `back` on `msg` for a reply. For more than three actors or more than six messages, use Mermaid if the harness renders it. Otherwise split the sequence into several flows.

## Verified line

`<p class="verified">Verified: …</p>` closes the page with how you checked it: the command and its real result. If something is not verified, say so with a `WARNING` chip instead of a verified line.

## Layout pitfalls

- A flow step with long unbroken code can wrap the row. Steps use `min-width: 0` and `overflow-wrap: anywhere`, so shorten the code before shrinking the font.
- Don't put fixed pixel widths on steps or panels. Let them flex.
- Charts get fixed pixel heights. Never use `vh` or `height: 100%`.
