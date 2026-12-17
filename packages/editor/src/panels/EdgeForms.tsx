import { useEffect, useId, useState, type JSX } from "react";
import { errorText, type Adapter, type RelationView } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";
import {
  EDGE_NOTE_MAX,
  type RelationTerm,
  type TargetCandidate,
  type TargetSearch,
} from "../lib/edges.js";

/**
 * Setting an edge, and changing its note.
 *
 * A person picks the type from the curated vocabulary (with what it means),
 * finds the target by title instead of typing `bnd_…:sec-…`, and may say in
 * one line why the two belong together.
 */

/** One line; the counter shows what is left. */
export function NoteInput(props: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <>
      <input
        id={props.id}
        className="search-box"
        value={props.value}
        maxLength={EDGE_NOTE_MAX}
        placeholder={props.placeholder}
        // One line: a pasted line break would be refused by the server.
        onChange={(e) =>
          props.onChange(e.target.value.replace(/[\r\n]+/g, " "))
        }
      />
      <div className="meta rel-note-count">
        {t("rel.noteCount", { n: props.value.length, max: EDGE_NOTE_MAX })}
      </div>
    </>
  );
}

export function AddRelation(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  terms: RelationTerm[];
  /**
   * Finds the sections to pick from as the person types (the server, since
   * Schritt 10); without it, the target is typed as an address.
   */
  targets?: TargetSearch;
  onDone: () => void;
  onError: (message: string) => void;
  /** A hint that is not an error (the edge exists already). */
  onInfo?: (message: string) => void;
  /**
   * The person may confirm where the edge is stored: the edge set here is a
   * proposal first (ADR 0048, point 2), and the same click confirms it with
   * settle_relation.
   */
  mayConfirm?: boolean;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  // An exception arises only from resolving a contradiction (ADR 0018): its
  // type is not offered here, the server refuses it too.
  // A more precise rule that does not contradict is a refinement.
  const terms = props.terms.filter((x) => x.role !== "exception");
  const [rel, setRel] = useState(terms[0]?.term ?? "");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<TargetCandidate | null>(null);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // «Resolve as an exception right away»: the
  // exception still arises only from a contradiction (ADR 0018), set and
  // resolved in two calls, so both stay in the history. Offered only with
  // the contradiction type and where the vocabulary has an exception type.
  const [asException, setAsException] = useState(false);
  const [winner, setWinner] = useState<"this" | "other">("this");
  const ids = {
    rel: useId(),
    target: useId(),
    note: useId(),
    asException: useId(),
  };

  // The terms may arrive after the form opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the terms arrive: a relation the person already picked (`rel`) must not be replaced.
  useEffect(() => {
    if (!rel && terms[0]) setRel(terms[0].term);
  }, [props.terms]);

  const chosen = terms.find((x) => x.term === rel);
  const canResolveNow =
    chosen?.role === "contradiction" &&
    props.terms.some((x) => x.role === "exception");
  const resolving = canResolveNow && asException;
  const [matches, setMatches] = useState<TargetCandidate[]>([]);
  const search = props.targets;
  useEffect(() => {
    if (!search || picked) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    void search(query, { file: props.file, id: props.sectionId }).then((found) => {
      if (!cancelled) setMatches(found);
    });
    return () => {
      cancelled = true;
    };
  }, [search, query, picked, props.file, props.sectionId]);
  const target = props.targets
    ? picked
      ? `${picked.file}#${picked.id}`
      : ""
    : typed.trim();

  async function submit(): Promise<void> {
    if (!target) {
      props.onError(t(props.targets ? "rel.needPick" : "rel.needTarget"));
      return;
    }
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_relation", {
        file: props.file,
        section_id: props.sectionId,
        rel,
        target,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.addFailed")));
        return;
      }
      if (resolving) {
        const done = await props.adapter.callTool("resolve_contradiction", {
          file: props.file,
          section_id: props.sectionId,
          other: target,
          outcome: "exception",
          winner,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        if (done.isError) {
          // The contradiction is in; say so, and where to finish.
          props.onError(
            t("rel.asExceptionFailed", {
              reason: serverMessage(done, t("rel.resolveFailed")),
            }),
          );
          props.onDone();
          return;
        }
      } else if (res.structuredContent?.exists === true) {
        props.onInfo?.(t("rel.exists"));
      } else if (props.mayConfirm) {
        const stored = res.structuredContent?.target;
        const done = await props.adapter.callTool("settle_relation", {
          file: props.file,
          section_id: props.sectionId,
          rel: (res.structuredContent?.rel as string | undefined) ?? rel,
          target: typeof stored === "string" ? stored : target,
          decision: "confirm",
        });
        if (done.isError) {
          // The edge is in, as a proposal; say so.
          props.onInfo?.(
            t("rel.savedAsProposal", {
              reason: serverMessage(done, t("rel.confirmEdgeFailed")),
            }),
          );
        }
      }
      props.onDone();
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (terms.length === 0) {
    return (
      <div className="rel-group rel-add">
        <div className="meta">{t("rel.noTerms")}</div>
      </div>
    );
  }

  return (
    <div className="rel-group rel-add">
      <label htmlFor={ids.rel}>{t("rel.type")}</label>
      <select id={ids.rel} value={rel} onChange={(e) => setRel(e.target.value)}>
        {terms.map((x) => (
          <option key={x.term} value={x.term}>
            {x.term.replace(/_/g, " ")}
          </option>
        ))}
      </select>
      {chosen?.description && (
        <div className="meta rel-term-desc">{chosen.description}</div>
      )}
      {canResolveNow && (
        <div className="rel-as-exception">
          <label htmlFor={ids.asException}>
            <input
              id={ids.asException}
              type="checkbox"
              checked={asException}
              onChange={(e) => setAsException(e.target.checked)}
            />{" "}
            {t("rel.asException")}
          </label>
          {asException && (
            <div role="radiogroup">
              <label>
                <input
                  type="radio"
                  name={ids.asException}
                  checked={winner === "this"}
                  onChange={() => setWinner("this")}
                />{" "}
                {t("rel.asExceptionThis")}
              </label>
              <label>
                <input
                  type="radio"
                  name={ids.asException}
                  checked={winner === "other"}
                  onChange={() => setWinner("other")}
                />{" "}
                {t("rel.asExceptionOther")}
              </label>
              <div className="meta">{t("rel.asExceptionFoot")}</div>
            </div>
          )}
        </div>
      )}

      <label htmlFor={ids.target}>{t("rel.target")}</label>
      {props.targets ? (
        picked ? (
          <div className="rel-picked">
            <span className="t">{picked.title}</span>
            <span className="sub">
              {" "}
              · {picked.noteTitle} · {picked.folder}
            </span>{" "}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setPicked(null);
                setQuery("");
              }}
            >
              {t("rel.change")}
            </button>
          </div>
        ) : (
          <>
            <input
              id={ids.target}
              className="search-box"
              placeholder={t("rel.findPh")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() !== "" && matches.length === 0 && (
              <div className="meta">{t("rel.findNone")}</div>
            )}
            {matches.length > 0 && (
              <div className="rel-matches" role="listbox">
                {matches.map((m) => (
                  <button
                    type="button"
                    key={`${m.file}#${m.id}`}
                    role="option"
                    aria-selected={false}
                    className="relrow"
                    onClick={() => setPicked(m)}
                  >
                    <span>
                      <span className="t">{m.title}</span>
                      <span className="sub">
                        {m.noteTitle} · {m.folder}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )
      ) : (
        <input
          id={ids.target}
          className="search-box"
          placeholder={t("rel.targetPh")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      )}

      <label htmlFor={ids.note}>{t("rel.note")}</label>
      <NoteInput
        id={ids.note}
        value={note}
        onChange={setNote}
        placeholder={t("rel.notePh")}
      />

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void submit()}
        >
          {t("rel.submit")}
        </button>
      </div>
    </div>
  );
}

/**
 * Changing the note of an edge this section owns.
 *
 * When one of the two sections is confirmed, saving asks whether both must
 * be reviewed again. «No» is the first answer:
 * whoever writes the note has usually just read both sections, and the note
 * is not part of the confirmed text.
 */
export function EdgeNoteEditor(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  edge: RelationView;
  /** This section or the far one is confirmed: ask before saving. */
  askReview: boolean;
  onDone: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [note, setNote] = useState(props.edge.note ?? "");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function save(reopen: boolean): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_relation_note", {
        file: props.file,
        section_id: props.sectionId,
        rel: props.edge.rel,
        target: props.edge.target,
        note: note.trim() === "" ? null : note.trim(),
        reopen,
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.noteFailed")));
        return;
      }
      props.onDone();
    } catch (e) {
      props.onError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const onSave = (): void => {
    if (note.trim() === (props.edge.note ?? "")) {
      props.onCancel();
      return;
    }
    if (props.askReview) setAsking(true);
    else void save(false);
  };

  if (asking) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
      <div className="rel-note-edit" role="group" aria-label={t("rel.noteAsk")}>
        <div>{t("rel.noteAsk")}</div>
        <div className="meta">{t("rel.noteAskHint")}</div>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void save(false)}
          >
            {t("rel.noteSaveOnly")}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void save(true)}
          >
            {t("rel.noteSaveReview")}
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() => setAsking(false)}
          >
            {t("rel.cancel")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rel-note-edit">
      <label htmlFor={id}>{t("rel.note")}</label>
      <NoteInput
        id={id}
        value={note}
        onChange={setNote}
        placeholder={t("rel.notePh")}
      />
      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onSave}>
          {t("rel.noteSave")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={busy}
          onClick={props.onCancel}
        >
          {t("rel.cancel")}
        </button>
      </div>
    </div>
  );
}

export type ResolveChoice =
  | "exception_this"
  | "exception_other"
  | "supersede_this"
  | "supersede_other"
  | "drop" | "parallel";

/**
 * Resolving a contradiction (docs/entwurf/vorrang.md#tfx-c0e7128, #tfx-1e284a9): which rule is in force,
 * or that the edge was wrong. The choices the bundle rules do not allow are
 * shown disabled with the reason, not hidden, so the person sees why. The
 * suggestion from the bundle structure is preselected; a person decides.
 */
export function ResolveContradiction(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  thisTitle: string;
  edge: RelationView;
  /**
   * The choice to start with, where it is known better than the bundle
   * structure can tell: what a language model advised for its suggestion
   * (ADR 0087). The person may choose another.
   */
  initial?: ResolveChoice;
  /**
   * Runs before resolving; false stops it. A suggestion of the model has
   * no contradiction yet: it is set here, at the moment of resolving, so
   * a cancelled form leaves none behind.
   */
  before?: () => Promise<boolean>;
  /**
   * Takes the place of «the edge was wrong» where there is no edge yet, a
   * suggestion of the model: nothing is set, the suggestion is rejected
   * (ADR 0087, point 3).
   */
  onDrop?: () => void;
  onDone: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const r = props.edge.resolve;
  const suggested: ResolveChoice | null =
    props.initial ??
    (r?.suggestion.winner === "this"
      ? "exception_this"
      : r?.suggestion.winner === "other"
        ? "exception_other"
        : null);
  const [choice, setChoice] = useState<ResolveChoice | null>(suggested);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const noteId = useId();
  const name = useId();
  const self = props.thisTitle;
  const other = props.edge.title ?? props.edge.target;

  const options: {
    value: ResolveChoice;
    label: string;
    allowed: boolean;
  }[] = [
    {
      value: "exception_this",
      label: t("rel.resolveExceptionThis", { self, other }),
      allowed: r?.exception_this_wins ?? true,
    },
    {
      value: "exception_other",
      label: t("rel.resolveExceptionOther", { self, other }),
      allowed: r?.exception_other_wins ?? true,
    },
    {
      value: "supersede_this",
      label: t("rel.resolveSupersedeThis", { self, other }),
      allowed: r?.supersede_this_wins ?? true,
    },
    {
      value: "supersede_other",
      label: t("rel.resolveSupersedeOther", { self, other }),
      allowed: r?.supersede_other_wins ?? true,
    },
    // ADR 0036: both hold, each where it is meant to.
    { value: "parallel", label: t("rel.resolveParallel", { self, other }), allowed: true },
    { value: "drop", label: t("rel.resolveDrop"), allowed: true },
  ];

  const hint = r?.suggestion.hint;
  // The server suggests no winner from the bundle structure (ADR 0017).
  const hintText =
    hint === "binding"
      ? t("rel.resolveHintBinding")
      : hint === "unordered"
        ? t("rel.resolveHintUnordered")
        : hint === "same_bundle"
          ? t("rel.resolveHintSame")
          : undefined;

  async function submit(): Promise<void> {
    if (!choice) return;
    if (choice === "drop" && props.onDrop) {
      props.onDrop();
      return;
    }
    setBusy(true);
    try {
      if (props.before && !(await props.before())) return;
      const [outcome, winner] =
        choice === "drop"
          ? (["drop", undefined] as const)
          : choice === "parallel"
            ? (["parallel", undefined] as const)
          : choice === "exception_this"
            ? (["exception", "this"] as const)
            : choice === "exception_other"
              ? (["exception", "other"] as const)
              : choice === "supersede_this"
                ? (["supersede", "this"] as const)
                : (["supersede", "other"] as const);
      const res = await props.adapter.callTool("resolve_contradiction", {
        file: props.file,
        section_id: props.sectionId,
        other: `${props.edge.file}#${props.edge.section_id}`,
        outcome,
        ...(winner ? { winner } : {}),
        ...(note.trim() && choice !== "drop" ? { note: note.trim() } : {}),
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("rel.resolveFailed")));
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
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div
      className="rel-note-edit rel-resolve"
      role="group"
      aria-label={t("rel.resolveTitle")}
    >
      <div className="dialog-title">{t("rel.resolveTitle")}</div>
      {hintText && <div className="meta">{hintText}</div>}
      {options.map((o) => (
        <label
          key={o.value}
          className={`rel-resolve-option${o.allowed ? "" : " disabled"}`}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            disabled={!o.allowed}
            checked={choice === o.value}
            onChange={() => setChoice(o.value)}
          />{" "}
          {o.label}
          {!o.allowed && (
            <span className="meta"> — {t("rel.resolveNotAllowed")}</span>
          )}
        </label>
      ))}
      {hint === "binding" &&
        (choice === "exception_this" || choice === "exception_other") && (
          <div className="meta warn">{t("rel.resolveBindingWarn")}</div>
        )}
      {/* «The edge was wrong» keeps no note: the server stores none for it
          (the edge goes; git shows who removed it), and a field nobody
          reads would claim the reason is recorded. */}
      {choice !== "drop" && (
        <>
          <label htmlFor={noteId}>{t("rel.resolveNote")}</label>
          <NoteInput
            id={noteId}
            value={note}
            onChange={setNote}
            placeholder={t("rel.resolveNotePh")}
          />
        </>
      )}
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !choice}
          onClick={() => void submit()}
        >
          {t("rel.resolveSubmit")}
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={busy}
          onClick={props.onCancel}
        >
          {t("rel.cancel")}
        </button>
      </div>
      <div className="meta">{t("rel.resolveFoot")}</div>
    </div>
  );
}
