import type { AlignType, ListItem, PhrasingContent, Root, RootContent, Table } from "mdast";
import { createContext, type JSX, type ReactNode, useContext } from "react";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/**
 * The Markdown renderer for resting sections: the same GFM dialect the editor
 * (Milkdown) and the store (remark-gfm) speak, so tables and task lists look
 * like tables and checkboxes here too, not like pipes and brackets.
 *
 * It parses with remark into a syntax tree and builds React elements from
 * it. It never sets HTML: raw HTML in a body is shown as text. Links are
 * only rendered for http(s), mailto and relative targets; a `javascript:` URL
 * would run in the editor's authenticated origin. Images are never loaded
 * (the editor makes no requests beyond its own server); their alt text is
 * shown instead.
 *
 * Checkboxes are display only. Ticking one changes the text, which is an
 * edit: that happens in the editor, where saving and review apply.
 *
 * Quarantined text does not use this renderer (see `QuarantinePanel`).
 */
/**
 * What a link to a section does (`…#sec-…`, `/path.md#sec-…`,
 * `taflux://bnd_…/sec-…`; ADR 0098).
 * Such a target is an address in the knowledge base, not a page: opened in
 * a new tab it led nowhere. The host shows the section.
 */
export const SectionLinkContext = createContext<((sectionId: string) => void) | null>(null);

/**
 * A link target that names a section: after `#`, or as the last path segment
 * of `taflux://bnd_…/sec-…`. The former `bnd_…:sec-…` is no address any more
 * and stays an ordinary (broken) link.
 */
export const SECTION_TARGET = /(?:^|[#/])(sec-[0-9a-f]{4,})$/;

function SectionLink(props: { sectionId: string; children: ReactNode }): JSX.Element {
  const go = useContext(SectionLinkContext);
  if (!go) return <span className="seclink">{props.children}</span>;
  return (
    <a
      className="seclink"
      href={`#/note/${props.sectionId}`}
      onClick={(e) => {
        e.preventDefault();
        go(props.sectionId);
      }}
    >
      {props.children}
    </a>
  );
}

export function Prose(props: { text: string; className?: string }): JSX.Element {
  const tree = parser.parse(props.text.replace(/\r\n/g, "\n")) as Root;
  return <div className={props.className ?? "prose"}>{blocks(tree.children)}</div>;
}

const parser = unified().use(remarkParse).use(remarkGfm);

const SAFE_HREF = /^(https?:|mailto:|\/|\.{0,2}\/|#|[\w.-]+\.md(#[\w-]+)?$)/i;

function blocks(nodes: RootContent[]): ReactNode[] {
  return nodes.map((node, i) => block(node, i));
}

function block(node: RootContent, key: number): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p key={key}>{inline(node.children)}</p>;
    case "heading":
      // A body has no headings (the commit gate refuses them); if one is
      // there anyway, it is shown as a strong line, not as structure.
      return (
        <p key={key}>
          <strong>{inline(node.children)}</strong>
        </p>
      );
    case "code":
      return (
        <pre key={key} className="prose-code">
          {node.value}
        </pre>
      );
    case "blockquote":
      return <blockquote key={key}>{blocks(node.children)}</blockquote>;
    case "list": {
      const items = node.children.map((item, j) => listItem(item, j));
      const task = node.children.some((item) => typeof item.checked === "boolean");
      const cls = task ? "task-list" : undefined;
      return node.ordered ? (
        <ol key={key} className={cls} start={node.start ?? undefined}>
          {items}
        </ol>
      ) : (
        <ul key={key} className={cls}>
          {items}
        </ul>
      );
    }
    case "table":
      return table(node, key);
    case "thematicBreak":
      return <hr key={key} />;
    case "html":
      return (
        <p key={key} className="prose-raw">
          {node.value}
        </p>
      );
    case "definition":
    case "footnoteDefinition":
      // Reference definitions are resolved where they are used; footnote
      // bodies are rare in notes and shown as plain text.
      return node.type === "footnoteDefinition" ? (
        <div key={key} className="prose-footnote">
          [^{node.identifier}] {blocks(node.children)}
        </div>
      ) : null;
    default:
      return null;
  }
}

function listItem(item: ListItem, key: number): ReactNode {
  // A tight list item holds one paragraph; unwrap it so it is not spaced.
  const only = item.children.length === 1 ? item.children[0] : undefined;
  const content = item.spread === false && only?.type === "paragraph" ? inline(only.children) : blocks(item.children);
  if (typeof item.checked !== "boolean") return <li key={key}>{content}</li>;
  return (
    <li key={key} className="task-item" data-checked={item.checked}>
      {/* Read-only rather than disabled: a disabled box is greyed out and
          hard to tell apart. It still cannot be ticked here. */}
      <input
        type="checkbox"
        checked={item.checked}
        aria-readonly="true"
        tabIndex={-1}
        // Controlled with a no-op change: React puts the state straight back.
        onChange={() => {}}
      />
      <span>{content}</span>
    </li>
  );
}

function table(node: Table, key: number): ReactNode {
  const [head, ...rows] = node.children;
  const align = (i: number): AlignType | undefined => node.align?.[i] ?? undefined;
  const style = (i: number) => {
    const a = align(i);
    return a ? { textAlign: a } : undefined;
  };
  return (
    <div key={key} className="prose-table">
      <table>
        {head && (
          <thead>
            <tr>
              {head.children.map((cell, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a table cell or row is identified by its position.
                <th key={i} style={style(i)}>
                  {inline(cell.children)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        {rows.length > 0 && (
          <tbody>
            {rows.map((row, r) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a table cell or row is identified by its position.
              <tr key={r}>
                {row.children.map((cell, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a table cell or row is identified by its position.
                  <td key={i} style={style(i)}>
                    {inline(cell.children)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

function inline(nodes: PhrasingContent[]): ReactNode[] {
  return nodes.map((node, i) => phrasing(node, i));
}

function phrasing(node: PhrasingContent, key: number): ReactNode {
  switch (node.type) {
    case "text":
      return node.value;
    case "strong":
      return <strong key={key}>{inline(node.children)}</strong>;
    case "emphasis":
      return <em key={key}>{inline(node.children)}</em>;
    case "delete":
      return <del key={key}>{inline(node.children)}</del>;
    case "inlineCode":
      return <code key={key}>{node.value}</code>;
    case "break":
      return <br key={key} />;
    case "link": {
      const section = SECTION_TARGET.exec(node.url);
      if (section) {
        return (
          // biome-ignore lint/style/noNonNullAssertion: group 1 of the section pattern is not optional, so a match has it.
          <SectionLink key={key} sectionId={section[1]!}>
            {inline(node.children)}
          </SectionLink>
        );
      }
      return SAFE_HREF.test(node.url) ? (
        <a key={key} href={node.url} target="_blank" rel="noopener noreferrer">
          {inline(node.children)}
        </a>
      ) : (
        // An unsafe target keeps its label, but is not a link.
        <span key={key}>{inline(node.children)}</span>
      );
    }
    case "linkReference":
      return <span key={key}>{inline(node.children)}</span>;
    case "image":
    case "imageReference":
      return node.alt ? (
        <span key={key} className="prose-image-alt">
          [{node.alt}]
        </span>
      ) : null;
    case "footnoteReference":
      return <sup key={key}>[{node.identifier}]</sup>;
    case "html":
      // Raw inline HTML is text, never markup.
      return node.value;
    default:
      return null;
  }
}
