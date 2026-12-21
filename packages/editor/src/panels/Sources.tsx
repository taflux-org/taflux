import { type JSX, useId, useMemo, useState } from "react";
import { type Adapter, errorText } from "../lib/adapter.js";
import { citingSections, isWebAddress, type NoteSource, referencesIn } from "../lib/footnotes.js";
import { useI18n } from "../lib/i18n.js";

/**
 * Sources and footnotes in the editor (ADR 0100; docs/graveyard/entwurf/fussnoten-je-abschnitt.md,
 * section «Editor»). A person chooses or creates a source, never types a
 * definition; taflux writes the definition from the source.
 *
 *  - `SourcePicker`: the «Source» button of the toolbar; picks a source of
 *    the note or creates one with two fields (title; URL or description).
 *  - `SourceEditor`: changes a source (`set_source`), after saying how many
 *    sections lose their confirmation.
 *  - `FootnoteBar`: shown while a reference in the text is selected.
 *  - `SectionSources`: the sources of a section, cited or as origin;
 *    removing an origin is only possible here (`remove_source`).
 *  - `NoteSources`: sources no section names, e.g. those of an imported
 *    document.
 */

/** The source of a reference, or a short «unknown». */
function SourceText(props: { source: NoteSource | undefined; label: string }): JSX.Element {
  const { t } = useI18n();
  const s = props.source;
  if (!s) return <span className="meta">{t("src.unknown", { id: props.label })}</span>;
  return (
    <span className="src-text">
      {s.title && s.title !== s.resource ? <strong>{s.title}</strong> : null}
      {s.title && s.title !== s.resource ? " — " : null}
      {isWebAddress(s.resource) ? (
        <a href={s.resource} target="_blank" rel="noreferrer noopener">
          {s.resource}
        </a>
      ) : (
        <span>{s.resource}</span>
      )}
    </span>
  );
}

export function SourcePicker(props: {
  sources: readonly NoteSource[];
  onPick: (id: string) => void;
  onCreate: (source: { title: string; resource: string }) => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(props.sources.length === 0);
  const [title, setTitle] = useState("");
  const [resource, setResource] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q
    ? props.sources.filter((s) => `${s.id} ${s.title ?? ""} ${s.resource}`.toLowerCase().includes(q))
    : props.sources;
  return (
    <div
      className="heading-dialog src-picker"
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          props.onClose();
        }
      }}
    >
      <div className="eyebrow" id={titleId}>
        {t("src.pickTitle")}
      </div>
      {props.sources.length > 0 && (
        <>
          <input
            type="search"
            aria-label={t("src.search")}
            placeholder={t("src.search")}
            value={query}
            // biome-ignore lint/a11y/noAutofocus: the picker opens on the person's click on «Source»; the search belongs in focus.
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="src-list">
            {shown.map((s) => (
              <li key={s.id}>
                <button type="button" className="btn btn-small" onClick={() => props.onPick(s.id)}>
                  {t("src.cite")}
                </button>{" "}
                <SourceText source={s} label={s.id} />
              </li>
            ))}
            {shown.length === 0 && <li className="meta">{t("src.noMatch")}</li>}
          </ul>
        </>
      )}
      {props.sources.length === 0 && <p className="rel-hint">{t("src.none")}</p>}
      {creating ? (
        <form
          className="src-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!resource.trim()) return;
            props.onCreate({ title: title.trim(), resource: resource.trim() });
          }}
        >
          <label>
            {t("src.title")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            {t("src.resource")}
            <input required value={resource} onChange={(e) => setResource(e.target.value)} />
          </label>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={!resource.trim()}>
              {t("src.add")}
            </button>
            <button type="button" className="btn" data-safe="" onClick={props.onClose}>
              {t("src.cancel")}
            </button>
          </div>
        </form>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => setCreating(true)}>
            {t("src.new")}
          </button>
          <button type="button" className="btn" data-safe="" onClick={props.onClose}>
            {t("src.cancel")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Changes a source of the note (`set_source`). Before saving it says how
 * many sections cite it and that their confirmation lapses; sections naming
 * it only as their origin are reopened.
 */
export function SourceEditor(props: {
  adapter: Adapter;
  file: string;
  source: NoteSource;
  /** The stored sections, to count those that cite the source. */
  sections: readonly { id: string; body: string }[];
  fingerprint?: string;
  onDone: () => void;
  onClose: () => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const titleId = useId();
  const [title, setTitle] = useState(props.source.title ?? "");
  const [resource, setResource] = useState(props.source.resource);
  const [busy, setBusy] = useState(false);
  const citing = citingSections(props.sections, props.source.id).length;
  async function save(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_source", {
        file: props.file,
        source_id: props.source.id,
        title,
        resource,
        ...(props.fingerprint ? { base_fingerprint: props.fingerprint } : {}),
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("src.changeFailed")));
        return;
      }
      props.onDone();
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="heading-dialog src-editor" aria-labelledby={titleId}>
      <div className="eyebrow" id={titleId}>
        {t("src.changeTitle", { id: props.source.id })}
      </div>
      <p className="rel-hint" role="note">
        {citing > 0 ? t("src.changeWarn", { count: citing }) : t("src.changeWarnNone")}
      </p>
      <form
        className="src-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (resource.trim()) void save();
        }}
      >
        <label>
          {t("src.title")}
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          {t("src.resource")}
          <input required value={resource} onChange={(e) => setResource(e.target.value)} />
        </label>
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={busy || !resource.trim()}>
            {t("src.save")}
          </button>
          <button type="button" className="btn" data-safe="" disabled={busy} onClick={props.onClose}>
            {t("src.cancel")}
          </button>
        </div>
      </form>
    </section>
  );
}

/** What a selected reference cites, with «Change source». */
export function FootnoteBar(props: {
  label: string;
  source: NoteSource | undefined;
  /** False for a source that is not saved yet, or while the text is unsaved. */
  mayChange: boolean;
  onChange: () => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields, as the link bar.
    <div className="md-link" role="group" aria-label={t("src.footnote")}>
      <span className="md-link-label">{t("src.footnote")}</span>
      <SourceText source={props.source} label={props.label} />
      {props.source && (
        <button
          type="button"
          className="btn btn-small"
          disabled={!props.mayChange}
          title={props.mayChange ? undefined : t("src.saveFirst")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={props.onChange}
        >
          {t("src.change")}
        </button>
      )}
    </div>
  );
}

/**
 * The sources of one section: those its text cites, and those it names as
 * its origin (an import, a research run, or a footnote deleted since,
 * point 7). An origin can be removed here, and only here.
 */
export function SectionSources(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  /** The section's `sources` line. */
  lineIds: readonly string[];
  /** The stored text of the section. */
  body: string;
  sources: readonly NoteSource[];
  sections: readonly { id: string; body: string }[];
  fingerprint?: string;
  /** Unsaved text: changing a source would change the stored text under it. */
  dirty: boolean;
  onChanged: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [editing, setEditing] = useState<NoteSource | null>(null);
  const [busy, setBusy] = useState(false);
  const cited = useMemo(() => new Set(referencesIn(props.body)), [props.body]);
  const ids = [...new Set([...props.lineIds, ...cited])];
  if (ids.length === 0) return null;
  async function remove(id: string): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("remove_source", {
        file: props.file,
        source_id: id,
        section_id: props.sectionId,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("src.removeFailed")), true);
        return;
      }
      props.onToast(t("src.removed"));
      props.onChanged();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sec-sources">
      <div className="eyebrow">{t("src.listTitle")}</div>
      <ul className="src-list">
        {ids.map((id) => {
          const source = props.sources.find((s) => s.id === id);
          return (
            <li key={id}>
              <SourceText source={source} label={id} />{" "}
              <span className="meta">{cited.has(id) ? t("src.cited") : t("src.origin")}</span>{" "}
              {source && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={busy || props.dirty}
                  title={props.dirty ? t("src.saveFirst") : undefined}
                  onClick={() => setEditing(source)}
                >
                  {t("src.change")}
                </button>
              )}{" "}
              {!cited.has(id) && (
                <button type="button" className="btn btn-small" disabled={busy} onClick={() => void remove(id)}>
                  {t("src.remove")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {editing && (
        <SourceEditor
          adapter={props.adapter}
          file={props.file}
          source={editing}
          sections={props.sections}
          {...(props.fingerprint ? { fingerprint: props.fingerprint } : {})}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            props.onToast(t("src.changed"));
            props.onChanged();
          }}
          onError={(m) => props.onToast(m, true)}
        />
      )}
    </div>
  );
}

/**
 * Sources no section names: those that came with an imported document
 * (`imported_with`, ADR 0100, point 8), and others left when their last
 * section dropped them. Removing an imported one asks first: once removed
 * it is gone from the note.
 */
export function NoteSources(props: {
  adapter: Adapter;
  file: string;
  sources: readonly NoteSource[];
  sections: readonly { id: string; body: string; lineIds: readonly string[] }[];
  mayChange: boolean;
  onChanged: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const named = new Set(props.sections.flatMap((s) => [...s.lineIds, ...referencesIn(s.body)]));
  const loose = props.sources.filter((s) => !named.has(s.id));
  if (loose.length === 0) return null;
  const imported = loose.filter((s) => s.importedWith !== undefined);
  const other = loose.filter((s) => s.importedWith === undefined);
  async function remove(id: string): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("remove_source", { file: props.file, source_id: id });
      if (res.isError) {
        props.onToast(serverMessage(res, t("src.removeFailed")), true);
        return;
      }
      setAsking(null);
      props.onToast(t("src.removed"));
      props.onChanged();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }
  const row = (s: NoteSource, warn: boolean): JSX.Element => (
    <li key={s.id}>
      <SourceText source={s} label={s.id} />{" "}
      {props.mayChange &&
        (asking === s.id ? (
          <span className="inline-confirm">
            <span className="meta">{t("src.removeImportedWarn")}</span>{" "}
            <button
              type="button"
              className="btn btn-small btn-danger"
              disabled={busy}
              onClick={() => void remove(s.id)}
            >
              {t("src.remove")}
            </button>{" "}
            <button type="button" className="btn btn-small" data-safe="" onClick={() => setAsking(null)}>
              {t("src.cancel")}
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() => (warn ? setAsking(s.id) : void remove(s.id))}
          >
            {t("src.remove")}
          </button>
        ))}
    </li>
  );
  return (
    <div className="note-sources">
      {imported.length > 0 && (
        <details>
          <summary>{t("src.importedTitle", { count: imported.length })}</summary>
          <ul className="src-list">{imported.map((s) => row(s, true))}</ul>
        </details>
      )}
      {other.length > 0 && (
        <details>
          <summary>{t("src.otherTitle", { count: other.length })}</summary>
          <ul className="src-list">{other.map((s) => row(s, false))}</ul>
        </details>
      )}
    </div>
  );
}
