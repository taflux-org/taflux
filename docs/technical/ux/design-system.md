---
type: Design System
title: "Design system"
description: "Colors, type, icons and wording of the editor, and the rules behind them."
tags: [ux, editor, design, accessibility]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/editor/src/styles.css
  - packages/editor/src/lib/icons.tsx
  - packages/editor/src/lib/i18n.tsx
  - packages/editor/src/lib/ui/ActionModal.tsx
  - packages/editor/src/lib/ui/FolderTreeView.tsx
  - packages/editor/src/lib/ui/Tooltips.tsx
  - packages/editor/package.json
---

# Design system

The editor should look quiet, like a printed page. Text is the most important thing on it.
All values are in one file, `packages/editor/src/styles.css`.

## Colors

Color has only two meanings: **do this** and **something is wrong**. Classification, validity
and the other properties of a section are shown as text, because they are facts and not
warnings.

| Name | Value | Use |
| --- | --- | --- |
| `--accent` | `#2f6f6a`, green | the main button, links, the focus frame |
| `--warn` | `#a6452f`, red | contradictions and errors |
| `--ink` | `#23201a` | text |
| `--ink-soft` | `#57503f` | less important text |
| `--ink-mute` | `#726a59` | additional information |
| `--paper` | `#f6f4ee` | background, and what one operates |
| `--raised` | `#fffefa` | background of what was found |
| `--hl` | `#f3e2b9` | marked search words |

There is no dark mode.

## Type

| Name | Use | Font |
| --- | --- | --- |
| `--sans` | user interface | IBM Plex Sans |
| `--serif` | some headings and text | Newsreader |
| `--mono` | IDs, keys, code | IBM Plex Mono |

The editor does not load fonts from the internet. Such a request would tell an outside
company when someone opens the editor. If a font is not installed, the browser uses a
similar one.

## Icons and components

- Icons are simple lines. An icon never stands for something on its own: there is always a
  text or a title.
- Bundles and folders have different icons, because only a bundle decides who may read.
- Dialogs, menus and trees use the library Ark UI. It provides the behavior for keyboard and
  screen readers. The look comes from taflux.

## Wording

- The editor uses the same word for the same thing everywhere. The
  [term list](../../glossar-de-en.md) is binding.
- A button says what happens: «Release», not «OK».
- If something is not possible, the editor gives the reason and says who can help.
- The highlighted button is the safe choice. In quarantine this is «Release», not «Release
  and confirm».
- Every text exists in `de-CH`, `en-US`, `it-CH` and `fr-CH`. Stored values stay in English.

## Accessibility

- Everything important can be done with the keyboard. The focus is visible.
- Animations are switched off if the person has asked the operating system for less motion.
- All text colors have a contrast of at least 4.5 to 1 on the main backgrounds, as the guideline WCAG (level AA)
  requires for small text. A test checks this. **Known gap:** on the selected row where one
  chooses a folder, `--ink-mute` only reaches 4.4.
- The editor has not been tested as a whole with a screen reader.

## Decisions

- [ADR 0001](../../adr/0001-mehrsprachigkeit-ohne-i18n-bibliothek.md): several languages
- [ADR 0093](../../adr/0093-one-folder-tree-for-every-place-ark-tree-view-inbox-left-out.md): one folder tree everywhere

## See also

- [Information architecture](information-architecture.md)
- [Editor](../building-blocks/editor.md)
- [Translate the editor](../guides/translate-the-editor.md)
