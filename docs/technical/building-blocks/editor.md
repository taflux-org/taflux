---
type: Building Block
title: "Editor"
description: "The user interface for people: how it reaches the server, what it keeps in the browser, and how the code is divided."
tags: [building-block, editor, browser]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T18:00:00Z" }
x-doc-code:
  - packages/editor/package.json
  - packages/editor/src/main.tsx
  - packages/editor/src/App.tsx
  - packages/editor/src/lib/mcp-client.ts
  - packages/editor/src/lib/adapter.ts
  - packages/editor/src/lib/route.ts
  - packages/editor/src/lib/preferences.ts
  - packages/editor/src/lib/search-cache.ts
  - packages/editor/src/lib/i18n.tsx
  - packages/editor/src/panels/MarkdownField.tsx
  - docker/rpxy/editor.toml
  - compose.yaml
  - Dockerfile
---

# Editor

People use the editor to read, write, review and confirm. It is a web application
that runs completely in the browser. It has no access to files or databases. For
everything it shows or changes, it calls a tool of the endpoint `taflux-editor`.

![The browser talks to the gateway; the gateway forwards tool calls and sign-in to taflux-editor and all other requests to a web server with static files](../diagrams/svg/editor-delivery.svg)

- **gateway-editor** gives the browser one address.
- **editor-ui** delivers the files of the application. They are the same for every
  person and contain no knowledge.
- **taflux-editor** answers the tool calls. It is an
  [endpoint](mcp-server.md) of its own, because only an endpoint for people offers
  tools such as `confirm_section`.

## What happens at the start

1. The editor asks `/auth/me` who is signed in. If nobody is signed in and
   sign-in is switched on, it shows the sign-in page.
2. It connects to `/mcp`.
3. It loads the numbers for the start page. The server takes them from the
   directory. The editor never loads all notes.

The editor uses the same protocol as the agents. It also gets no special rights: the
endpoint checks the person at every call. If the editor hides a button, this is only
for convenience.

## What the browser keeps

A search can itself be confidential, for example if it contains a name. The editor
therefore stores as little as possible:

| What | Where | How long |
| --- | --- | --- |
| Language and display settings | `localStorage` | until the person changes them |
| Recent searches | `sessionStorage` | until the tab is closed |
| Answers of the search by meaning | memory of the tab | one hour by default, or until the person saves something |

The address of a page contains only the kind of page, the view and a section ID. It
contains neither search text nor file names.

## How the code is divided

| Folder | Content |
| --- | --- |
| `src/App.tsx`, `src/shell/` | The frame of the application: start page, results list, detail page, windows |
| `src/panels/` | One file per area, for example the note, the search field or the settings |
| `src/lib/` | Connection to the server, addresses, search expressions, permissions for the display |
| `src/lib/editor/` | The text editor for Markdown, based on Milkdown |
| `src/locales/` | All texts, one file per language: `de-CH`, `en-US`, `it-CH`, `fr-CH` |

The user interface is built with React. No visible text is written directly in the
code. The type check and the tests fail if a text is missing in
one of the four languages.

Panels do not know how the connection to the server works. They receive a function
`callTool`. Tests use this to run a panel without a server.

## Decisions

- [ADR 0001](../../adr/0001-mehrsprachigkeit-ohne-i18n-bibliothek.md): several languages without a library
- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in
- [ADR 0024](../../adr/0024-editor-listen-vom-server-aus-dem-verzeichnis.md): the lists come from the server
- [ADR 0094](../../adr/0094-app-shell-split-into-src-shell-without-a-change-of-behaviour.md): the folder `src/shell/`

## See also

- [Confirm a section](../ux/user-flows/confirm-a-section.md)
- [mcp-server](mcp-server.md)
- [Design system](../ux/design-system.md)
- [Information architecture](../ux/information-architecture.md)
- [Translate the editor](../guides/translate-the-editor.md)
