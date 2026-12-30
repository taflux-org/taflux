---
type: Guide
title: "Translate the editor"
description: "How to add or change a text of the user interface in all four languages."
tags: [guide, translation, editor, i18n]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T10:30:00Z" }
x-doc-code:
  - packages/editor/scripts/gen-i18n-types.mjs
  - packages/editor/src/lib/i18n.tsx
  - packages/editor/src/locales/en-US.json
  - packages/knowledge-store/src/reasons.ts
---

# Translate the editor

The editor speaks Swiss German, US English, Swiss Italian and Swiss French (`de-CH`, `en-US`, `it-CH`,
`fr-CH`). Every visible text exists in all four languages. If one is missing, `pnpm typecheck` fails.

| What | Where |
| --- | --- |
| texts, one file per language | `packages/editor/src/locales/` |
| terms of taflux, such as «binding» | `packages/editor/src/lib/i18n.tsx` |
| names of the server messages | `packages/knowledge-store/src/reasons.ts` |

## The format of a text

```json
"vp.renameTitle": "Rename \"{term}\"",

"home.inbox": {
  "one": "{count} note in the inbox",
  "other": "{count} notes in the inbox"
}
```

- **Placeholders** are in braces. Their name must be the same in all languages.
- **Singular and plural** depend on `count`. `one` and `other` are always required. Italian and French can
  also have `many`, for a million and more.
- **A text contains no logic.** If a sentence has two variants, write two texts and let the code
  choose.

## Add a text

1. **Write it in `en-US.json`.** English is the source for the keys and the placeholders. A key begins
   with the short name of its panel, for example `vp.` for the vocabulary.
2. **Translate it in the other three files.** Use the quotation marks of the language: «…» in German and
   Italian, « … » with a narrow non-breaking space in French. It is easiest to copy them from an existing
   text.
3. **Run the generator.** It checks all four files and creates the types:

   ```bash
   pnpm i18n:gen
   ```

4. **Use it in the code:**

   ```tsx
   const { t } = useI18n();
   t("vp.exported", { count: terms.length });
   ```

   The compiler reports a key that does not exist and a value that is missing.

   If a value should be highlighted, use `tx` and name the element (`strong`, `em`, `code`, `kbd` or `mark`):

   ```tsx
   const { tx } = useI18n();
   tx("bt.noBundlesWhere", { path: { code: "bundles/" } });
   ```

A test that checks a visible text gets the English one, unless it sets another language.

Commit the created file `i18n-keys.generated.ts` as well.

If you are not sure about an Italian or French text, say so in the pull request instead of guessing.

## Add a message of the server

The server sends an English text for the model and also a fixed name (`reason`). The editor translates
this name.

1. Add the name and the names of its values to `reasons.ts`:

   ```ts
   term_locked: ["term", "kind"],
   ```

2. Pass both on where the error is thrown:

   ```ts
   throw new WriteRuleError(`"${term}" is locked in the ${kind} vocabulary`, {
     reason: "term_locked",
     params: { term, kind },
   });
   ```

3. Add the text `srv.term_locked` in all four languages.
4. Run `pnpm i18n:gen`, then `pnpm build`, then `pnpm test`.

The editor also translates two kinds of values: those whose name ends with `Value`, for example
`fromValue`, and `kind`. All others appear as the server sends them.

Findings about the knowledge base (`TREE_FINDING_REASONS`) and the reasons in the review list
(`REVIEW_REASONS`, texts under `rq.…`) work in the same way.

Code that reacts to a message must check the name with `errorReason(res)`, **never the text**.

## Add a value of taflux

The names of values such as «binding» are not in the language files but in `i18n.tsx`, because people also
type them into the search field. They must therefore be short, without spaces, and should never change
once they exist. An old name stays valid as an additional one.

| Table | Contains |
| --- | --- |
| `VALUE_LABEL` | names of values |
| `KEY_LABEL` | names of the search keys, such as «folder» |
| `AXIS_LABEL` | labels of the properties |
| `KEY_EXTRA_ALIASES`, `VALUE_EXTRA_ALIASES` | additional names, for example former ones |

A test fails if the same name means different things in two languages.

## What is never translated

- stored values, for example `human_only` in the header of a note,
- the content of notes and everything people or agents write,
- the terms of the vocabulary: the company chooses them itself,
- the phrase `DELETE ALL KNOWLEDGE`.

## Messages of the generator

| Message | Solution |
| --- | --- |
| `de-CH: missing vp.x` | Add the text in this language. |
| `de-CH: vp.x is not in en-US` | Add it in `en-US.json`, or delete it here. |
| `de-CH: vp.x has placeholders {a}, en-US has {b}` | Use the names from `en-US.json`. |
| `vp.x must be a plural object` or `must not be` | Use the same form as in English. |
| `vp.x: plural needs "other"` | Add the missing form. |
| `plural category "few" does not exist` | Use only the forms that the message lists. |
| `invalid JSON` | Often, a comma or a quotation mark is missing. |
| `vp.x: stray brace` | Correct or remove the brace. |
| `i18n-keys.generated.ts is out of date` | Run `pnpm i18n:gen`. |

## Decisions

- [ADR 0001](../../adr/0001-mehrsprachigkeit-ohne-i18n-bibliothek.md): several languages without a library

## See also

- [Editor](../building-blocks/editor.md)
- [Design system](../ux/design-system.md): wording and style
- [Change the code](change-the-code.md)
