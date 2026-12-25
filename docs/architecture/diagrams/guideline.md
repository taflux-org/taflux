---
type: Guideline
title: "Diagram guideline"
description: "How diagrams in this documentation are described, drawn and checked."
tags: [diagrams, documentation]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T12:30:00Z" }
x-doc-code:
  - docs/architecture/diagrams/taflux_diagrams.py
  - docs/architecture/diagrams/generate.py
  - docs/architecture/tools/check.py
---

# Diagram guideline

Every diagram is described in a short Python file and drawn by a script as an
SVG file. Nobody edits an SVG file by hand. Colors and shapes come from the
[deployment scenarios](../../entwurf/bilder/scenarios/gen_scenarios.py), so all
pictures look alike.

## Add or change a diagram

1. Create or change a file in `src/`. The file `src/write_path.py` becomes
   `svg/write-path.svg`.
2. Draw all diagrams. Python 3.9 or newer is enough:

   ```bash
   python3 docs/architecture/diagrams/generate.py
   ```

3. Look at the picture and link it on the page, with a text that says what it
   shows.

A small example:

```python
from taflux_diagrams import Graph


def diagram():
    g = Graph("Title for screen readers", "What the picture shows, in one or two sentences.")
    g.tile("git", "git", 0, 0, "Git repository", "all notes")
    g.tile("index", "service", 1, 0, "Index service")
    g.link("git", "index", "data")
    return g
```

The two numbers are the column and the row. The script works out sizes and
lines.

## Which diagram for which question

| Question | Use | Example |
| --- | --- | --- |
| Who is connected to what? | `Graph` | [System context](../introduction/system-context.md) |
| Which parts are there, and how does data flow? | `Graph`, with a `frame` around the parts of one server | [mcp-server](../building-blocks/mcp-server.md) |
| Who does what, in which order? | `Sequence` | [The write path](../runtime/write-path.md) |
| What does a person do, and what does she decide? | `Graph` with the tiles `screen` and `decision` | [Confirm a section](../ux/user-flows/confirm-a-section.md) |

## Colors have a meaning

| Color | Stands for | Tiles |
| --- | --- | --- |
| Pink | the editor and its screens | `editor`, `screen` |
| Indigo | an endpoint | `endpoint` |
| Cyan | parts of the server, Git | `service`, `module`, `git`, `step` |
| Yellow | a database or a storage | `db` |
| Orange | a cloud model, an outside program, quarantine | `cloud_ai`, `program`, `stop` |
| Black | a local model as an agent | `local_ai` |
| Teal | a check, or a model server that taflux uses | `gate`, `model` |
| Blue | sign-in, a decision in a user flow | `idp`, `decision` |
| Green | the desired result | `ok` |

Color is never the only sign. Every tile also has words, and most have an icon.

## Line styles

| Style | Meaning |
| --- | --- |
| `data` | Data goes in the direction of the arrow. |
| `use` | Someone uses something. |
| `next` | The next step. |
| `sign_in` | Sign-in at the identity provider. |
| `planned` | Planned, not built. Use `planned=True` for tiles. |

The legend is added automatically and shows only the styles in the picture.

## Rules

- One picture answers one question. Up to about twelve tiles stay readable.
- Use the words of the [glossary](../glossary/trust-space.md) and of
  [the term list](../../glossar-de-en.md).
- The text of the page must be understandable without the picture.
- Use neutral names such as «cloud model». Name a product only as an example.

## What the script refuses

The script stops with a message if tiles overlap, a line runs through a tile, two
lines lie on top of each other, words cover something, or the picture is too wide
to read.

This command changes nothing and reports SVG files that no longer match their
description:

```bash
python3 docs/architecture/diagrams/generate.py --check
```

For a presentation, `--png <folder>` also writes PNG files. This needs the
package `cairosvg`.
