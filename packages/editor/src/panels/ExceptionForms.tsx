import { useEffect, useId, useState, type JSX } from "react";

import { errorText, type Adapter } from "../lib/adapter.js";
import type { Rights } from "../lib/bundle-rights.js";
import type { TargetCandidate, TargetSearch } from "../lib/edges.js";
import { useI18n } from "../lib/i18n.js";
import { NoteInput } from "./EdgeForms.js";

/**
 * «Ausnahme beantragen…» under «Zusammenhang» (ADR 0047; E3b,
 * docs/entwurf/kanten-ueber-bundle-grenzen.md#tfx-79df9b7, Entscheide 5,
 * 12 to 14).
 *
 * The person picks the rule in another bundle, gives the reason (required)
 * and reads, before sending, who will see the text of this section: the
 * groups that may confirm in the rule's bundle. The server writes the
 * request (`request_exception`); until someone there approves, the rule
 * holds.
 *
 * Offered as rules: sections the person may read (the search gives no
 * others) in a bundle other than this one. A section outside every bundle
 * has no one to ask and is not offered; the server refuses it too.
 */
export function RequestException(props: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  /** The bundle of this section (its path), to leave out its rules. */
  ownBundle: string | undefined;
  targets: TargetSearch;
  /** The rights in any file's bundle (list_bundles): whose bundle, who confirms. */
  rightsOf: (file: string) => Rights;
  onDone: () => void;
  onCancel: () => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<TargetCandidate[]>([]);
  const [picked, setPicked] = useState<TargetCandidate | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = { target: useId(), note: useId() };

  // The filter lives in the effect, so the effect lists what it reads: an
  // `ownBundle` that arrives after the form opened asks again, and the
  // rules of the own bundle do not stay offered.
  const { rightsOf, ownBundle } = props;
  useEffect(() => {
    if (picked) {
      setMatches([]);
      return;
    }
    const otherBundle = (c: TargetCandidate): boolean => {
      const b = rightsOf(c.file).bundle;
      return b !== undefined && b !== ownBundle;
    };
    let cancelled = false;
    void props.targets(query, { file: props.file, id: props.sectionId }).then((found) => {
      if (!cancelled) setMatches(found.filter(otherBundle));
    });
    return () => {
      cancelled = true;
    };
  }, [props.targets, rightsOf, ownBundle, query, picked, props.file, props.sectionId]);

  const rule = picked ? props.rightsOf(picked.file) : null;
  const ready = picked !== null && note.trim() !== "" && !busy;

  async function submit(): Promise<void> {
    if (!picked || note.trim() === "") return;
    setBusy(true);
    try {
      const res = await props.adapter.callTool("request_exception", {
        file: props.file,
        section_id: props.sectionId,
        target: `${picked.file}#${picked.id}`,
        note: note.trim(),
      });
      if (res.isError) {
        props.onError(serverMessage(res, t("exc.requestFailed")));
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
    <div className="rel-group rel-add exc-request">
      <p className="meta">{t("exc.requestLead")}</p>
      <label htmlFor={ids.target}>{t("exc.rule")}</label>
      {picked ? (
        <div className="rel-picked">
          <span className="t">{picked.title}</span>
          <span className="sub">
            {" "}
            · {picked.noteTitle} · {rule?.bundle ?? picked.folder}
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
            placeholder={t("exc.findPh")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query.trim() !== "" && matches.length === 0 && (
            <div className="meta">{t("exc.findNone")}</div>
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
                      {m.noteTitle} · {props.rightsOf(m.file).bundle ?? m.folder}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <label htmlFor={ids.note}>{t("exc.reason")}</label>
      <NoteInput id={ids.note} value={note} onChange={setNote} placeholder={t("exc.reasonPh")} />

      {picked && rule && (
        <p className="meta exc-who" data-testid="exception-who-sees">
          {rule.confirmers.length > 0
            ? t("exc.whoSees", { bundle: rule.bundle ?? "", groups: rule.confirmers.join(", ") })
            : t("exc.whoSeesUnknown", { bundle: rule.bundle ?? "" })}
        </p>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void submit()}>
          {t("exc.requestSubmit")}
        </button>
        <button type="button" className="btn btn-secondary" data-safe="" onClick={props.onCancel}>
          {t("rel.cancel")}
        </button>
      </div>
    </div>
  );
}
