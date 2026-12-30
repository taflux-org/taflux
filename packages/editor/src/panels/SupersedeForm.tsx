import { type JSX, useEffect, useId, useState } from "react";
import { type Adapter, errorText, type SectionState } from "../lib/adapter.js";
import { type Rights, useRightsLookup } from "../lib/bundle-rights.js";
import { loadRelationTerms, supersedeTypes, type TargetCandidate, type TargetSearch } from "../lib/edges.js";
import { useI18n } from "../lib/i18n.js";

/**
 * «Which section applies now?»: asked before a section is set to superseded
 * by hand. The successor is stored with it, so it has to be named by the
 * person; taken for her (the first other section of the note), it was wrong
 * without anyone seeing it.
 *
 * Any section she may read can be the successor. Nothing is picked at the
 * start, so that no suggestion is taken over unread.
 *
 * She also chooses whether the new section says what it replaces (the edge
 * with the role `supersedes`, as after resolving a contradiction). The edge
 * is stored at the new section, so it needs the role maintainer there: with
 * it, the edge is the default; without it, the choice is greyed out and says
 * why, and superseding alone still works.
 *
 * The state is written first, the edge after it with the tools of any other
 * edge: an edge alone would claim a replacement that did not happen.
 */
export function SupersedeForm(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  sectionTitle: string;
  /** The other sections of this note that still apply. */
  siblings: { id: string; title: string }[];
  /** Finds sections in other notes; without it, only the siblings are offered. */
  targets?: TargetSearch;
  /** Writes the state; false when it was refused (the reason is shown). */
  onSupersede: (patch: Partial<SectionState>) => Promise<boolean>;
  onDone: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<TargetCandidate[]>([]);
  const [picked, setPicked] = useState<{ file: string; id: string; title: string; from?: string } | null>(null);
  /** Undefined until the vocabulary answered; null when it has no such term. */
  const [term, setTerm] = useState<string | null | undefined>(undefined);
  const [wanted, setWanted] = useState(true);
  const [busy, setBusy] = useState(false);
  const lookup = useRightsLookup(props.adapter);
  const ids = { find: useId(), title: useId(), edge: useId(), why: useId() };

  useEffect(() => {
    let cancelled = false;
    void loadRelationTerms(props.adapter).then((terms) => {
      if (!cancelled) setTerm(supersedeTypes(terms)[0] ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);

  const search = props.targets;
  useEffect(() => {
    if (!search || picked) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    void search(query, { file: props.file, id: props.sectionId }, { current: true }).then((found) => {
      // The sections of this note stand above already.
      if (!cancelled) setMatches(found.filter((m) => m.file !== props.file));
    });
    return () => {
      cancelled = true;
    };
  }, [search, query, picked, props.file, props.sectionId]);

  const there: Rights | undefined = picked ? lookup?.(picked.file) : undefined;
  // While the rights or the vocabulary are still being asked, no edge is
  // promised.
  const mayEdge = there?.mayChange === true && typeof term === "string";
  const whyNot =
    there && !there.mayChange
      ? t("sup.noEdgeRight", { bundle: there.bundle || "/" })
      : term === null
        ? t("sup.noEdgeTerm")
        : undefined;
  const withEdge = mayEdge && wanted;

  async function setEdge(successor: { file: string; id: string }, rel: string): Promise<void> {
    const failed = (reason: string): void => props.onError(t("sup.edgeFailed", { reason }));
    try {
      const res = await props.adapter.callTool("set_relation", {
        file: successor.file,
        section_id: successor.id,
        rel,
        target: `${props.file}#${props.sectionId}`,
      });
      if (res.isError) return failed(serverMessage(res, t("rel.addFailed")));
      if (res.structuredContent?.exists === true) return;
      // As for any edge a person sets: where she may confirm, the same
      // click confirms it (ADR 0048, point 2).
      if (!there?.mayConfirm || !there.signedIn) return;
      const stored = res.structuredContent?.target;
      const done = await props.adapter.callTool("settle_relation", {
        file: successor.file,
        section_id: successor.id,
        rel: (res.structuredContent?.rel as string | undefined) ?? rel,
        target: typeof stored === "string" ? stored : `${props.file}#${props.sectionId}`,
        decision: "confirm",
      });
      if (done.isError) {
        props.onNotice?.(t("rel.savedAsProposal", { reason: serverMessage(done, t("rel.confirmEdgeFailed")) }));
      }
    } catch (e) {
      failed(errorText(e));
    }
  }

  async function submit(): Promise<void> {
    if (!picked) {
      props.onError(t("sup.needPick"));
      return;
    }
    // Into another note the successor is named by its bundle; a path is
    // never stored, since files move.
    const address =
      picked.file === props.file ? picked.id : there?.bundleId ? `taflux://${there.bundleId}/${picked.id}` : null;
    if (address === null) {
      props.onError(t("sup.noBundle", { title: picked.title }));
      return;
    }
    setBusy(true);
    try {
      const ok = await props.onSupersede({ validity: "superseded", superseded_by: address, retention: "history" });
      if (!ok) return;
      if (withEdge && typeof term === "string") await setEdge(picked, term);
      props.onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
    <div className="rel-add supersede-form" role="group" aria-labelledby={ids.title}>
      <div className="dialog-title" id={ids.title}>
        {t("sup.title")}
      </div>
      <div className="am-context">{t("sup.context", { title: props.sectionTitle })}</div>

      {picked ? (
        <div className="rel-picked">
          <span className="t">{picked.title}</span>
          <span className="sub"> · {picked.from ?? t("sup.here")}</span>{" "}
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => setPicked(null)}>
            {t("rel.change")}
          </button>
        </div>
      ) : (
        <>
          {props.siblings.length > 0 && (
            <>
              <div className="meta">{t("sup.here")}</div>
              <div className="rel-matches">
                {props.siblings.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    className="relrow"
                    onClick={() => setPicked({ file: props.file, id: s.id, title: s.title })}
                  >
                    <span className="t">{s.title}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {search && (
            <>
              <label htmlFor={ids.find}>{t("sup.find")}</label>
              <input
                id={ids.find}
                className="search-box"
                placeholder={t("rel.findPh")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query.trim() !== "" && matches.length === 0 && <div className="meta">{t("sup.findNone")}</div>}
              {matches.length > 0 && (
                <div className="rel-matches">
                  {matches.map((m) => (
                    <button
                      type="button"
                      key={`${m.file}#${m.id}`}
                      className="relrow"
                      onClick={() =>
                        setPicked({ file: m.file, id: m.id, title: m.title, from: `${m.noteTitle} · ${m.folder}` })
                      }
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
          )}
        </>
      )}

      {picked && (
        <div role="radiogroup" aria-label={t("sup.edge")}>
          <div className="meta">{t("sup.edge")}</div>
          {/* The reason on the label too: a greyed-out field shows no tooltip
              of its own in every browser. */}
          <label className={`rel-resolve-option${mayEdge ? "" : " disabled"}`} {...(whyNot ? { title: whyNot } : {})}>
            <input
              type="radio"
              name={ids.edge}
              disabled={!mayEdge || busy}
              checked={withEdge}
              {...(whyNot ? { "aria-describedby": ids.why } : {})}
              onChange={() => setWanted(true)}
            />{" "}
            {t("sup.withEdge")}
          </label>
          {whyNot && (
            <span id={ids.why} hidden>
              {whyNot}
            </span>
          )}
          <label className="rel-resolve-option">
            <input type="radio" name={ids.edge} disabled={busy} checked={!withEdge} onChange={() => setWanted(false)} />{" "}
            {t("sup.withoutEdge")}
          </label>
        </div>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={busy || !picked} onClick={() => void submit()}>
          {t("sup.submit")}
        </button>
        <button type="button" className="btn btn-secondary" data-safe="" disabled={busy} onClick={props.onCancel}>
          {t("ax.cancel")}
        </button>
      </div>
    </div>
  );
}
