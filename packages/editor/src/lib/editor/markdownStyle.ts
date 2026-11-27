/**
 * How the editor writes Markdown: the store's remark-stringify options
 * (`STRINGIFY_OPTIONS` in `@taflux/knowledge-store`), so that saving a
 * section does not reformat what nobody touched: `-` stays `-`, `_x_` stays
 * `_x_`. Milkdown's defaults would turn every `-` list into `*` and produce a
 * diff in Git on every save.
 *
 * A copy, not an import: a value import from the store would pull Node-only
 * modules into the browser bundle. A test keeps both equal.
 */
export const EDITOR_STRINGIFY_OPTIONS = {
  bullet: "-",
  emphasis: "_",
  strong: "*",
  fence: "`",
  fences: true,
  rule: "-",
  listItemIndent: "one",
  setext: false,
  tightDefinitions: true,
  resourceLink: false,
} as const;
