import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { useIsAdmin } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";
import { errorText, type Adapter } from "../lib/adapter.js";
import { TermCombobox } from "../lib/ui/TermCombobox.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";

/**
 * Vocabulary management: add, describe, rename, merge and remove terms, and
 * drop synonyms.
 *
 * Merges and renames first show the usage sites they would rewrite. Removing
 * a term that is still in use is refused and lists the sites instead; removing
 * it would make those sections fail the commit gate on their next save.
 */

export interface VocabularyTerm {
  kind: "type" | "tag" | "relation";
  term: string;
  description?: string;
  synonyms: string[];
  /** Relations: the name read from the target's end (ADR 0044). */
  reverse?: string;
  /** Relations: what the code reads into the term; such a term is protected (ADR 0086). */
  role?: string;
  default_tier?: string;
  default_review_interval?: string;
  curation_cap?: string;
  usage: number;
}

interface UsageSite {
  file: string;
  section_id?: string;
  where: string;
}

/** Result of a rename or merge; `preview` means nothing was written yet. */
interface ChangeResult {
  sites?: UsageSite[];
  preview?: boolean;
}

export interface VocabularyPanelProps {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
  onMutated: () => void;
  /** Jump to a usage site. Without it the sites are shown as plain text. */
  onOpenNote?: (file: string, sectionId?: string) => void;
  /** The vocabulary kind shown first. */
  initialKind?: "type" | "tag" | "relation";
}

export function VocabularyPanel(props: VocabularyPanelProps): JSX.Element {
  const { t, valueLabel, kindLabel, serverMessage } = useI18n();
  const { adapter, onToast } = props;
  const [terms, setTerms] = useState<VocabularyTerm[]>([]);
  const [kind, setKind] = useState<"type" | "tag" | "relation">(
    props.initialKind ?? "type",
  );
  const [busy, setBusy] = useState(false);
  // Changing the vocabulary is the admin's (ADR 0014): the buttons are
  // greyed out for everyone else, with the reason.
  const admin = useIsAdmin(adapter) !== false;
  const locked = busy || !admin;
  const lockTitle = admin ? {} : { title: t("set.adminOnly") };
  const [mergeFrom, setMergeFrom] = useState<VocabularyTerm | null>(null);
  const [mergeInto, setMergeInto] = useState("");
  const [preview, setPreview] = useState<UsageSite[] | null>(null);
  const [sites, setSites] = useState<{
    term: string;
    sites: UsageSite[];
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<VocabularyTerm | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const [renamePreview, setRenamePreview] = useState<UsageSite[] | null>(null);
  const [describing, setDescribing] = useState<VocabularyTerm | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [newTerm, setNewTerm] = useState("");
  const [newDescription, setNewDescription] = useState("");
  // A relation needs its name from the other end (ADR 0044); the server
  // refuses a new relation without it.
  const [newReverse, setNewReverse] = useState("");

  // The inline boxes: focus into them on open, Escape = Cancel, focus back
  // afterwards. The add box replaces its button, hence `returnFocus`.
  const addButton = useRef<HTMLButtonElement>(null);
  const addPanel = useInlinePanel({
    open: adding,
    onClose: () => setAdding(false),
    returnFocus: () => addButton.current,
  });
  const sitesPanel = useInlinePanel({
    open: sites !== null,
    onClose: () => setSites(null),
  });
  const describePanel = useInlinePanel({
    open: describing !== null,
    onClose: () => setDescribing(null),
  });
  const renamePanel = useInlinePanel({
    open: renaming !== null,
    onClose: () => {
      setRenaming(null);
      setRenamePreview(null);
    },
  });
  const mergePanel = useInlinePanel({
    open: mergeFrom !== null,
    onClose: () => {
      setMergeFrom(null);
      setPreview(null);
    },
  });

  /** A synonym is removed like any other term. */
  const dropSynonym = async (syn: string): Promise<void> => {
    setBusy(true);
    try {
      const res = await adapter.callTool("remove_vocabulary_term", {
        kind,
        term: syn,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.dropSynFailed")), true);
        return;
      }
      const result = res.structuredContent as
        { sites?: UsageSite[] } | undefined;
      if (result?.sites) {
        setSites({ term: syn, sites: result.sites });
        return;
      }
      onToast(t("vp.synDropped", { syn }));
      props.onMutated();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const runRename = async (confirm: boolean): Promise<void> => {
    if (!renaming || !renameTo.trim()) return;
    setBusy(true);
    try {
      const res = await adapter.callTool("rename_vocabulary_term", {
        kind: renaming.kind,
        from: renaming.term,
        to: renameTo.trim(),
        confirm,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.renameFailed")), true);
        return;
      }
      const result = res.structuredContent as ChangeResult | undefined;
      if (result?.preview) {
        setRenamePreview(result.sites ?? []);
        return;
      }
      onToast(t("vp.renamed", { to: renameTo.trim() }));
      setRenaming(null);
      setRenamePreview(null);
      props.onMutated();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const saveDescription = async (): Promise<void> => {
    if (!describing) return;
    setBusy(true);
    try {
      const res = await adapter.callTool("describe_vocabulary_term", {
        kind: describing.kind,
        term: describing.term,
        description: descriptionDraft,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.describeFailed")), true);
        return;
      }
      onToast(t("vp.described", { term: describing.term }));
      setDescribing(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const addTerm = async (): Promise<void> => {
    const term = newTerm.trim();
    if (!term) return;
    setBusy(true);
    try {
      const res = await adapter.callTool("add_vocabulary_term", {
        kind,
        term,
        ...(newDescription.trim()
          ? { description: newDescription.trim() }
          : {}),
        ...(kind === "relation" ? { reverse: newReverse.trim() } : {}),
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.addFailed")), true);
        return;
      }
      onToast(t("vp.added", { kind: kindLabel(kind), term }));
      setAdding(false);
      setNewTerm("");
      setNewDescription("");
      setNewReverse("");
      props.onMutated();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const res = await adapter.callTool("list_vocabulary", {});
      if (res.isError) return;
      const listed = res.structuredContent?.terms as
        VocabularyTerm[] | undefined;
      setTerms(listed ?? []);
    } catch (e) {
      onToast(errorText(e), true);
    }
  }, [adapter, onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = terms.filter((term) => term.kind === kind);

  // Only an existing term of the same kind can be a merge target. Resolved
  // like the server does (`canonicalizeTerm`): ignoring case, synonyms count.
  // The server still decides; this only keeps a doomed preview from being sent.
  const mergeTargets = useMemo(
    () =>
      mergeFrom
        ? terms
            .filter(
              (x) => x.kind === mergeFrom.kind && x.term !== mergeFrom.term,
            )
            .map((x) => x.term)
        : [],
    [terms, mergeFrom],
  );
  const mergeTarget = useMemo(() => {
    if (!mergeFrom) return undefined;
    const needle = mergeInto.trim().toLowerCase();
    if (needle === "") return undefined;
    const hit = terms.find(
      (x) =>
        x.kind === mergeFrom.kind &&
        (x.term.toLowerCase() === needle ||
          x.synonyms.some((syn) => syn.trim().toLowerCase() === needle)),
    );
    return hit && hit.term !== mergeFrom.term ? hit.term : undefined;
  }, [terms, mergeFrom, mergeInto]);

  const runMerge = async (confirm: boolean): Promise<void> => {
    if (!mergeFrom || !mergeTarget) return;
    setBusy(true);
    try {
      const res = await adapter.callTool("merge_vocabulary_terms", {
        kind: mergeFrom.kind,
        from: mergeFrom.term,
        into: mergeTarget,
        confirm,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.mergeFailed")), true);
        return;
      }
      const result = res.structuredContent as ChangeResult | undefined;
      if (result?.preview) {
        setPreview(result.sites ?? []);
        return;
      }
      const rewritten = result?.sites?.length ?? 0;
      onToast(
        t("vp.merged", {
          from: mergeFrom.term,
          into: mergeTarget,
          count: rewritten,
        }),
      );
      setMergeFrom(null);
      setMergeInto("");
      setPreview(null);
      props.onMutated();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (term: VocabularyTerm): Promise<void> => {
    setBusy(true);
    try {
      const res = await adapter.callTool("remove_vocabulary_term", {
        kind: term.kind,
        term: term.term,
      });
      if (res.isError) {
        onToast(serverMessage(res, t("vp.removeFailed")), true);
        return;
      }
      const result = res.structuredContent as
        { sites?: UsageSite[] } | undefined;
      if (result?.sites) {
        // Still in use: show where instead of removing.
        setSites({ term: term.term, sites: result.sites });
        return;
      }
      onToast(t("vp.removed", { kind: kindLabel(term.kind), term: term.term }));
      props.onMutated();
      await load();
    } finally {
      setBusy(false);
    }
  };

  /** The defaults a type term sets, as one line. */
  const typeDefaults = (term: VocabularyTerm): string => {
    const tier = term.default_tier
      ? t("vp.defaultTier", {
          tier: valueLabel("bindingness", term.default_tier),
        })
      : "";
    const interval = term.default_review_interval
      ? t("vp.reviewEvery", { interval: term.default_review_interval })
      : "";
    const separator = tier && interval ? " · " : "";
    const cap = term.curation_cap
      ? t("vp.curationCap", {
          cap: valueLabel("maintenance", term.curation_cap),
        })
      : "";
    return `${tier}${separator}${interval}${cap}`;
  };

  return (
    <div className="vocab-panel">
      <div className="eyebrow">{t("vp.title")}</div>
      {/* A fresh bundle starts with an empty vocabulary, so adding comes
          first. */}
      <div className="vocab-add">
        {adding ? (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
          <div className="dialog" aria-label={t("vp.addLabel")} {...addPanel}>
            <div className="dialog-title">
              {t("vp.createA", { kind: kindLabel(kind) })}
            </div>
            <input
              className="search-box"
              placeholder={kind === "type" ? "guideline" : "term"}
              aria-label={t("vp.newTermLabel")}
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
            />
            <input
              className="search-box"
              placeholder={t("vp.descPh")}
              aria-label={t("vp.descLabel")}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
            />
            {kind === "relation" && (
              <input
                className="search-box"
                placeholder={t("vp.reversePh")}
                aria-label={t("vp.reverseLabel")}
                value={newReverse}
                onChange={(e) => setNewReverse(e.target.value)}
              />
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={
                  busy ||
                  newTerm.trim() === "" ||
                  (kind === "relation" && newReverse.trim() === "")
                }
                onClick={() => void addTerm()}
              >
                {t("vp.addBtn", { kind: kindLabel(kind) })}
              </button>
              <button
                type="button"
                className="btn-tiny"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                {t("vp.cancel")}
              </button>
            </div>
            <div className="meta">{t("vp.addFoot")}</div>
          </div>
        ) : (
          <button
            ref={addButton}
            className="btn-tiny"
            disabled={!admin}
            {...lockTitle}
            onClick={() => setAdding(true)}
          >
            {t("vp.newBtn", { kind: kindLabel(kind) })}
          </button>
        )}
      </div>

      <div className="vocab-kinds">
        {(["type", "tag", "relation"] as const).map((k) => (
          <button
            type="button"
            key={k}
            className={`btn-tiny${kind === k ? " active" : ""}`}
            onClick={() => setKind(k)}
          >
            {kindLabel(k, true)}
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <div className="rel-item meta">
          {t("vp.empty", { kind: kindLabel(kind, true) })}
        </div>
      )}

      {shown.map((term) => (
        <div key={`${term.kind}:${term.term}`} className="vocab-row">
          <div className="vocab-term">
            <strong>{term.term}</strong>
            <span className="ns-count" title={t("vp.usageTitle")}>
              {term.usage}
            </span>
          </div>
          {term.description && <div className="meta">{term.description}</div>}
          {term.reverse && (
            <div className="meta">
              {t("vp.reverseShown", { reverse: term.reverse })}
            </div>
          )}
          {/* Synonyms can be dropped individually, e.g. leftovers of a merge. */}
          {term.synonyms.length > 0 && (
            <div className="meta syn-row">
              {t("vp.also")}
              {term.synonyms.map((syn) => (
                <span key={syn} className="syn">
                  {syn}
                  <button
                    type="button"
                    className="syn-drop"
                    aria-label={t("vp.dropSyn", { syn })}
                    title={
                      admin
                        ? t("vp.dropSynTitle", { syn, term: term.term })
                        : t("set.adminOnly")
                    }
                    disabled={locked}
                    onClick={() => void dropSynonym(syn)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {term.kind === "type" &&
            (term.default_tier || term.default_review_interval) && (
              <div className="meta">{typeDefaults(term)}</div>
            )}
          {/* ADR 0086: the code reads a meaning from a term with a role;
              removed or merged away, nobody could resolve a contradiction
              any more. The server refuses both; the editor does not offer
              them and says why. Renaming stays. */}
          {term.role && <div className="meta">{t("vp.roleProtected")}</div>}
          <div className="vocab-actions">
            {!term.role && (
              <button
                className="btn-tiny"
                disabled={locked}
                {...lockTitle}
                onClick={() => {
                  setMergeFrom(term);
                  setMergeInto("");
                  setPreview(null);
                }}
              >
                {t("vp.mergeBtn")}
              </button>
            )}
            <button
              className="btn-tiny"
              disabled={locked}
              {...lockTitle}
              onClick={() => {
                setRenaming(term);
                setRenameTo(term.term);
                setRenamePreview(null);
              }}
            >
              {t("vp.renameBtn")}
            </button>
            <button
              className="btn-tiny"
              disabled={locked}
              {...lockTitle}
              onClick={() => {
                setDescribing(term);
                setDescriptionDraft(term.description ?? "");
              }}
            >
              {t("vp.describeBtn")}
            </button>
            {!term.role && (
              <button
                type="button"
                className="btn-tiny"
                disabled={locked}
                onClick={() => void remove(term)}
                title={
                  !admin
                    ? t("set.adminOnly")
                    : term.usage > 0
                      ? t("vp.removeInUse")
                      : t("vp.removeFree")
                }
              >
                {t("vp.removeBtn")}
              </button>
            )}
          </div>
        </div>
      ))}

      {sites && (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div className="dialog" aria-label={t("vp.sitesLabel")} {...sitesPanel}>
          <div className="dialog-title">
            {t("vp.sitesTitle", {
              term: sites.term,
              count: sites.sites.length,
            })}
          </div>
          <div className="meta">{t("vp.sitesFoot")}</div>
          {sites.sites.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
            <UsageSiteRow key={i} site={s} onOpen={props.onOpenNote} />
          ))}
          <div className="dialog-actions">
            <button type="button" className="btn-tiny" onClick={() => setSites(null)}>
              {t("vp.close")}
            </button>
          </div>
        </div>
      )}

      {describing && (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div
          className="dialog"
          aria-label={t("vp.describeLabel")}
          {...describePanel}
        >
          <div className="dialog-title">
            {t("vp.describeTitle", { term: describing.term })}
          </div>
          <input
            className="search-box"
            placeholder={t("vp.describePh")}
            aria-label={t("vp.descriptionLabel")}
            value={descriptionDraft}
            onChange={(e) => setDescriptionDraft(e.target.value)}
          />
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void saveDescription()}
            >
              {t("vp.save")}
            </button>
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => setDescribing(null)}
            >
              {t("vp.cancel")}
            </button>
          </div>
        </div>
      )}

      {renaming && (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div
          className="dialog"
          aria-label={t("vp.renameLabel")}
          {...renamePanel}
        >
          <div className="dialog-title">
            {t("vp.renameTitle", { term: renaming.term })}
          </div>
          <div className="meta">{t("vp.renameFoot")}</div>
          <input
            className="search-box"
            placeholder={t("vp.renamePh")}
            aria-label={t("vp.newNameLabel")}
            value={renameTo}
            onChange={(e) => {
              setRenameTo(e.target.value);
              setRenamePreview(null);
            }}
          />
          {renamePreview !== null && (
            <>
              <div className="meta">
                {t("vp.willRewrite", { count: renamePreview.length })}
              </div>
              {renamePreview.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
                <UsageSiteRow key={i} site={s} onOpen={props.onOpenNote} />
              ))}
            </>
          )}
          <div className="dialog-actions">
            {renamePreview === null ? (
              <button
                type="button"
                className="btn-primary"
                disabled={
                  busy ||
                  renameTo.trim() === "" ||
                  renameTo.trim() === renaming.term
                }
                onClick={() => void runRename(false)}
              >
                {t("vp.showChanges")}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void runRename(true)}
              >
                {t("vp.renameN", { count: renamePreview.length })}
              </button>
            )}
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => {
                setRenaming(null);
                setRenamePreview(null);
              }}
            >
              {t("vp.cancel")}
            </button>
          </div>
        </div>
      )}

      {mergeFrom && (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread.
        <div className="dialog" aria-label={t("vp.mergeLabel")} {...mergePanel}>
          <div className="dialog-title">
            {t("vp.mergeTitle", { term: mergeFrom.term })}
          </div>
          <TermCombobox
            className="search-box"
            ariaLabel={t("vp.mergeIntoLabel")}
            placeholder={t("vp.mergePh")}
            items={mergeTargets}
            value={mergeInto}
            onValueChange={(text) => {
              setMergeInto(text);
              setPreview(null);
            }}
            onSelect={(term) => {
              setMergeInto(term);
              setPreview(null);
            }}
            onEnter={() => {
              if (mergeTarget && preview === null) void runMerge(false);
            }}
            emptyText={t("ax.noMatch")}
          />
          {mergeInto.trim() !== "" && !mergeTarget && (
            <div className="axis-type-hint" role="note">
              {t("vp.mergeUnknown", { term: mergeInto.trim() })}
            </div>
          )}

          {preview === null ? (
            <div className="meta">{t("vp.mergeFoot")}</div>
          ) : (
            <>
              <div className="meta">
                {t("vp.willRewrite", { count: preview.length })}
              </div>
              {preview.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
                <UsageSiteRow key={i} site={s} onOpen={props.onOpenNote} />
              ))}
            </>
          )}

          <div className="dialog-actions">
            {preview === null ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !mergeTarget}
                onClick={() => void runMerge(false)}
              >
                {t("vp.showChanges")}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => void runMerge(true)}
              >
                {t("vp.mergeN", { count: preview.length })}
              </button>
            )}
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => {
                setMergeFrom(null);
                setPreview(null);
              }}
            >
              {t("vp.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * One usage site of a term. A button rather than a link, because navigating
 * the browser would discard unsaved edits. Plain text without `onOpen`.
 */
function UsageSiteRow(props: {
  site: UsageSite;
  onOpen?: (file: string, sectionId?: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { file, section_id, where } = props.site;
  const anchor = section_id ? `#${section_id}` : "";
  const label = `${file}${anchor} — ${where}`;
  const { onOpen } = props;
  if (!onOpen) return <div className="rel-item meta">{label}</div>;
  return (
    <button
      type="button"
      className="rel-item meta usage-site"
      title={t("vp.openNote")}
      onClick={() => onOpen(props.site.file, props.site.section_id)}
    >
      {label}
    </button>
  );
}
