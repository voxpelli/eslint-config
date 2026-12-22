# ConfigSrc brand

ConfigSrc is an experimental prototype. Its brand should look like a careful engineering tool, not
a product launch. Nothing below implies affiliation with ESLint, EditorConfig, TypeScript, dprint or
any other project named in the docs. ConfigSrc has no logo licensing, trademark filing or domain.

## Name

- **ConfigSrc** in prose: one word, capital C and S. It is pronounced "config source".
- **`.config-src`** is the file, always in code formatting.
- **`configsrc`** is the CLI and package name, always lowercase in code formatting.
- Never "Config-Src", "CONFIGSRC", "Config Source" (except to give the pronunciation), or "CS".

## Positioning

**ConfigSrc tells native tools where their configuration lives. The tools still decide what it
means.**

| It is | It is not |
|---|---|
| A redirect from a conventional filename to an installed file | A config language, a merge engine or a rule format |
| A small TOML file, the same for projects and distributions | A registry, a package manager or a runtime |
| A ponyfill that writes native stubs and owns only what it wrote | A task runner or an editor plugin |
| Inspectable: every answer has a trace | Magic: nothing is implicit |

The audience is maintainers of shared configuration (style guides, platform teams), tool and
language-server authors, and the projects that consume both.

## Voice

Plain, exact and calm, like a good man page with better manners.

- **State what is verified, and say how.** Write "Same diagnostics in the ESLint CLI, Node API and
  vscode-eslint (tested on Linux)", not "Works everywhere".
- **Name limits before anyone asks.** "Experimental", "not published" and "untested on Windows"
  appear wherever a reader could otherwise assume otherwise.
- **Short words, active verbs, no hype.** Avoid "revolutionary", "seamless", "magic",
  "blazing", "zero-config" and "AI-powered".
- **Engines own meaning.** Never imply ConfigSrc understands, validates or improves a tool's
  configuration.
- Sentence case for headings and labels. No exclamation marks in docs or CLI output.

CLI messages follow the same rules: what happened, which file, and what to do next (`remediation`).
Errors lead with their stable code (`DIRTY_OUTPUT`) so they can be searched for.

## Visual identity

### Mark

A **redirect arrow between two document corners**: a small page outline on the left (the
conventional filename), and a filled page on the right (the real file). A single right-angled arrow
runs between them. It is drawn from strokes on a 24-unit grid with a 2-unit stroke, so it survives
favicon sizes. The wordmark is "ConfigSrc" set in the display face, with the mark to its left at cap
height. The reference SVG is inline in `site/index.html`.

Don't rotate, outline, gradient-fill or animate the mark, and don't put it in a tool's logo.

### Colour

| Role | Light | Dark | Use |
|---|---|---|---|
| Reference blue (dominant) | `#1240e0` | field `#2a4ff0`, links and mark `#7d97ff` | Full-width fields, the mark, links |
| Paper | `#ffffff` | `#0a0d18` | Page ground |
| Ink | `#0b0d12` | `#eef1fb` | Text |
| Zone | `#eef2ff` | `#141a2e` | Code panels, quiet bands |
| Signal coral (accent) | `#e8452c` | `#ff6a4d` | One thing per screen that matters: a conflict, a drift, a key figure |

Text on Reference blue is always white. Coral is never used for body text on paper. Colour never
carries meaning alone: drift and conflict are also labelled in words.

### Type

| Role | Face | Fallback |
|---|---|---|
| Display (titles, wordmark) | Space Grotesk 600 | system-ui, sans-serif |
| Text | Inter 400/600 | system-ui, sans-serif |
| Code, filenames, CLI | JetBrains Mono 400 | ui-monospace, monospace |

All three are SIL Open Font License faces from Google Fonts. Titles are 32–52 px with line-height
1.05. Body text is 16–17 px with at most about 70 characters per line, and nothing is smaller than
13 px. Monospace is for code only, never for decorative labels.

### Imagery

Diagrams, not stock photos: file trees, arrows and the three consumers (CLI, API, editor) reading
the same file. Draw real filenames from the examples, and label things where they are, without a
legend.

## Accessibility

- WCAG 2.2 AA contrast for all text (computed, WCAG relative luminance). Light: white on `#1240e0`
  is 7.4:1 and ink on paper 19.4:1. Dark: white on `#2a4ff0` is 6.0:1, `#7d97ff` on `#0a0d18` 7.1:1, and
  text on ground 17.2:1. Coral `#e8452c` on white is only 3.95:1, so coral is used only for large text,
  figures and borders, never for body text.
- Visible focus rings (2 px Reference blue, offset 2 px), 44 px targets, and motion disabled under
  `prefers-reduced-motion`.

## Motion

Motion explains or connects; it never decorates, and it never asks for a decision. The whole
site has two beats.

| Beat | Where | What it shows | Budget |
|---|---|---|---|
| Diagram trace | Landing page hero | The connectors appear in causal order (extends, maps to, written by sync, imports, consumers, then the caption), each moving a few pixels in its own direction | Once per session, when the diagram is 40% visible; 1.5 s in total |
| Page transition | Landing page ↔ specification | The blue hero is one surface that changes height while its content dissolves; the rest of the page cross-fades | 420 ms; only when the hero is on screen on both sides |

Rules:

- Motion needs `prefers-reduced-motion: no-preference`. Otherwise everything appears in its final
  state, with nothing hidden; the same holds without JavaScript or in a browser without support.
- Nothing loops, and nothing moves while someone reads. The specification page has no in-page
  motion; only the page transition, which is navigation.
- Animate `opacity` and `transform`, plus the browser's own view-transition snapshots. Never layout.
- Ease out with `cubic-bezier(.2,.7,.2,1)`: fast start, soft landing. No bounce, no `ease`, no
  `linear` on anything longer than a hover.
- Never on a call to action: buttons show a focus ring and nothing else moves.
- The page transition is shared verbatim by both pages (`VIEW_TRANSITION_CSS` and
  `VIEW_TRANSITION_SCRIPT` in `tools/spec-page.js`); a unit test fails if they drift, because the
  browser skips the morph unless both documents opt in and name the same element.

## Templates

The landing page (`site/index.html`) is the reference implementation of this brand. Copy its CSS
custom properties rather than re-picking colours.
