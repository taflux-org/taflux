import { useRef, useState } from "react";
import { errorText, type Adapter } from "../lib/adapter.js";
import { isAllowedFileName, suggestFileName, suggestName } from "../lib/names.js";
import { BundlePicker, GENERAL_INBOX } from "./BundlePicker.js";
import { useIsAdmin, useMayChangeAnywhere } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";
import { ContradictionsPanel } from "./ContradictionsPanel.js";

/**
 * Bundle-level actions: import a markdown file, rebuild the index and, for
 * testing, reset the knowledge base.
 *
 * Import and reset use MCP tools that are not offered to agents: import seeds
 * governance state for unread text, and reset deletes everything.
 */
export interface BundleActionsProps {
  adapter: Adapter;
  onChanged: () => void;
  onToast: (message: string, isError?: boolean) => void;
  /** The admin's list «Contradictions» (ADR 0037): opens a section. */
  onOpenNote?: (file: string, sectionId?: string) => void;
  /** …and «Roles per bundle», where its suggestions are carried out. */
  onOpenRoles?: () => void;
}

/**
 * Copy of `RESET_CONFIRMATION` from `@taflux/knowledge-store`: a value import
 * would pull `node:crypto` into the browser bundle. A test keeps both equal.
 */
const RESET_PHRASE = "DELETE ALL KNOWLEDGE";

export function BundleActions(props: BundleActionsProps): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [mode, setMode] = useState<"idle" | "import" | "reset">("idle");
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  // Rebuilding and resetting need the role admin, importing the role
  // maintainer somewhere (ADR 0014): greyed out otherwise, with the reason
  // (decided 2026-11-18). The server refuses them anyway.
  const isAdmin = useIsAdmin(props.adapter);
  const admin = isAdmin !== false;
  const mayImport = useMayChangeAnywhere(props.adapter);

  const [checking, setChecking] = useState(false);
  /** «Konsistenz prüfen» (2026-11-21): numbers only, repairs nothing. */
  async function check(): Promise<void> {
    setChecking(true);
    try {
      const res = await props.adapter.callTool("check_consistency", {});
      if (res.isError) {
        props.onToast(serverMessage(res, t("ba.checkFailed")), true);
        return;
      }
      const r = (res.structuredContent ?? {}) as {
        consistent?: boolean;
        spaces?: { differing_notes: number }[];
        directory?: { differing_notes: number } | null;
        doubled_ids?: number;
      };
      const notes =
        (r.spaces ?? []).reduce((n, x) => n + x.differing_notes, 0) +
        (r.directory?.differing_notes ?? 0);
      props.onToast(
        r.consistent ? t("ba.checkOk") : t("ba.checkFound", { notes, ids: r.doubled_ids ?? 0 }),
        !r.consistent,
      );
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setChecking(false);
    }
  }

  async function rebuild(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("rebuild_index", {});
      if (res.isError) {
        props.onToast(serverMessage(res, t("ba.rebuildFailed")), true);
        return;
      }
      const result = res.structuredContent ?? {};
      props.onToast(
        t("ba.reindexed", {
          notes: t("ba.notesN", { count: Number(result["files"]) }),
          sections: t("ba.sectionsN", { count: Number(result["sections"]) }),
        }),
      );
      props.onChanged();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bundle-actions">
      {mode === "idle" && (
        <>
          <div className="btn-row">
            <button
              className="btn"
              disabled={!mayImport}
              {...(mayImport ? {} : { title: t("set.maintainerOnly") })}
              onClick={() => setMode("import")}
            >
              {t("ba.import")}
            </button>
            <button
              className="btn"
              disabled={busy || !admin}
              title={admin ? t("ba.rebuildTitle") : t("set.adminOnly")}
              onClick={() => void rebuild()}
            >
              {busy ? t("ba.rebuilding") : t("ba.rebuild")}
            </button>
            <button
              className="btn"
              disabled={checking || !admin}
              title={admin ? t("ba.checkTitle") : t("set.adminOnly")}
              onClick={() => void check()}
            >
              {checking ? t("ba.checking") : t("ba.check")}
            </button>
            <button
              className="btn btn-small"
              aria-label={t("ba.helpLabel")}
              aria-expanded={showHelp}
              title={t("ba.helpLabel")}
              onClick={() => setShowHelp((v) => !v)}
            >
              ?
            </button>
            <button
              className="btn btn-danger"
              disabled={!admin}
              title={admin ? t("ba.resetTitle") : t("set.adminOnly")}
              onClick={() => setMode("reset")}
            >
              {t("ba.reset")}
            </button>
          </div>
          {showHelp && (
            <>
              <RevertHelp />
              {/* ADR 0037 (2026-11-23): where the admin sees which
                  contradictions stand and who can resolve them. */}
              <ContradictionsPanel
                adapter={props.adapter}
                admin={isAdmin}
                {...(props.onOpenNote ? { onOpenNote: props.onOpenNote } : {})}
                {...(props.onOpenRoles ? { onOpenRoles: props.onOpenRoles } : {})}
              />
            </>
          )}
        </>
      )}
      {mode === "import" && (
        <ImportForm
          adapter={props.adapter}
          onDone={() => {
            setMode("idle");
            props.onChanged();
          }}
          onCancel={() => setMode("idle")}
          onToast={props.onToast}
        />
      )}
      {mode === "reset" && (
        <ResetForm
          adapter={props.adapter}
          onDone={() => {
            setMode("idle");
            props.onChanged();
          }}
          onCancel={() => setMode("idle")}
          onToast={props.onToast}
        />
      )}
    </div>
  );
}

/**
 * How to roll a bundle back. All state lives in the files, so a git revert
 * restores it; only the derived index needs a rebuild afterwards.
 */
function RevertHelp(): JSX.Element {
  const { t, tx } = useI18n();
  return (
    <div className="revert-help">
      <div className="eyebrow">{t("ba.revertHead")}</div>
      <p className="rel-hint">
        {tx("ba.revertLead", { button: { strong: t("ba.rebuild") } })}
      </p>
      <pre>
        {`# undo the last 2 commits, keeping them in the history
git revert --no-commit HEAD~2..HEAD
git commit -m "Revert the last 2 commits"`}
      </pre>
      <p className="rel-hint">
        {tx("ba.revertFoot", {
          range2: { code: "HEAD~2..HEAD" },
          base: { code: "HEAD~2" },
          range3: { code: "HEAD~3..HEAD" },
        })}
      </p>
    </div>
  );
}

/**
 * Suggests a bundle path for a file name; the user can correct it. The
 * name follows the rule for new names (ADR 0063): «Übersicht» is
 * `uebersicht`; until 2026-11-30 the letter was dropped (`bersicht`).
 */
export function suggestPath(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, "");
  const base = /[\p{L}\p{N}]/u.test(stem) ? suggestName(stem) : "untitled";
  return `internal/imported/${base}.md`;
}

function ImportForm(props: {
  adapter: Adapter;
  onDone: () => void;
  onCancel: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, valueLabel, serverMessage } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [markdown, setMarkdown] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [importTarget, setImportTarget] = useState(GENERAL_INBOX);
  const [path, setPath] = useState("");
  const [type, setType] = useState("");
  const [classification, setClassification] = useState("internal");
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined): Promise<void> {
    if (!file) return;
    setMarkdown(await file.text());
    setSourceName(file.name);
    if (!path) setPath(suggestPath(file.name));
  }

  async function submit(): Promise<void> {
    if (!markdown.trim()) {
      props.onToast(t("ba.needFile"), true);
      return;
    }
    if (!path.trim()) {
      props.onToast(t("ba.needPath"), true);
      return;
    }
    // Checked here as on the server (ADR 0063), so the allowed name shows
    // before anything is sent.
    const name = path.trim().replace(/^.*\//, "");
    if (!isAllowedFileName(name)) {
      props.onToast(
        t("srv.file_name_invalid", { name, suggestion: suggestFileName(name) }),
        true,
      );
      return;
    }
    setBusy(true);
    try {
      const res = await props.adapter.callTool("import_note", {
        target_bundle: importTarget,
        file: path.trim(),
        markdown,
        classification,
        ...(type.trim() ? { type: type.trim() } : {}),
        // Never the file path: paths often contain personal names, and the
        // import writes into a history that is never rewritten.
        ...(sourceName ? { revision: sourceName.replace(/\.[^.]+$/, "") } : {}),
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("ba.importFailed")), true);
        return;
      }
      const result = res.structuredContent ?? {};
      const sections = (result["sections"] as unknown[]) ?? [];
      const dropped = result["dropped_tags"] as string[] | undefined;
      const renamed = result["renamed_from"] as string | undefined;
      props.onToast(
        t("ba.imported", {
          count: sections.length,
          file: String(result["file"]),
        }) +
          (renamed ? t("ba.importedRenamed", { renamed }) : "") +
          (dropped
            ? t("ba.importedDropped", { dropped: dropped.join(", ") })
            : ""),
      );
      props.onDone();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="section">
      <div className="eyebrow">{t("ba.importHead")}</div>
      <input
        ref={fileRef}
        type="file"
        accept=".md,.markdown,text/markdown"
        aria-label={t("ba.fileLabel")}
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <BundlePicker
        adapter={props.adapter}
        value={importTarget}
        onChange={setImportTarget}
        allowGeneral
      />
      <input
        className="search-box"
        placeholder={t("ba.pathPh")}
        value={path}
        onChange={(e) => setPath(e.target.value)}
      />
      <input
        className="search-box"
        placeholder={t("ba.typePh")}
        value={type}
        onChange={(e) => setType(e.target.value)}
      />
      <label className="axis">
        <span>{t("ba.classification")}</span>
        <select
          value={classification}
          aria-label={t("ba.classification")}
          onChange={(e) => setClassification(e.target.value)}
        >
          {(["public", "internal", "confidential", "secret"] as const).map(
            (v) => (
              <option key={v} value={v}>
                {valueLabel("classification", v)}
              </option>
            ),
          )}
        </select>
      </label>
      <p className="rel-hint">{t("ba.importHint")}</p>
      <div className="btn-row">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void submit()}
        >
          {busy ? t("ba.importing") : t("ba.importBtn")}
        </button>
        <button className="btn" disabled={busy} onClick={props.onCancel}>
          {t("ba.cancel")}
        </button>
      </div>
    </div>
  );
}

function ResetForm(props: {
  adapter: Adapter;
  onDone: () => void;
  onCancel: () => void;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, tx, serverMessage } = useI18n();
  const [phrase, setPhrase] = useState("");
  const [everything, setEverything] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("reset_knowledge", {
        confirm: phrase,
        ...(everything ? { scope: "everything" } : {}),
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("ba.resetFailed")), true);
        return;
      }
      const deleted = (res.structuredContent?.["deleted"] as unknown[]) ?? [];
      props.onToast(t("ba.deleted", { count: deleted.length }));
      props.onDone();
    } catch (e) {
      props.onToast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="section reset-box">
      <div className="eyebrow">{t("ba.resetHead")}</div>
      <p className="rel-hint">
        {tx("ba.resetLead", { phrase: { strong: RESET_PHRASE } })}
      </p>
      {/* The placeholder must not show the phrase: at a glance it would look
          like a filled field. */}
      <input
        className="search-box"
        placeholder={t("ba.phrasePh")}
        aria-label={t("ba.phraseLabel")}
        value={phrase}
        onChange={(e) => setPhrase(e.target.value)}
      />
      {phrase !== RESET_PHRASE && (
        <p className="rel-hint" role="status">
          {phrase.trim() === ""
            ? t("ba.phraseEmpty", { phrase: RESET_PHRASE })
            : t("ba.phraseWrong", { phrase: RESET_PHRASE })}
        </p>
      )}
      <label className="axis">
        <input
          type="checkbox"
          checked={everything}
          onChange={(e) => setEverything(e.target.checked)}
        />
        <span>{t("ba.alsoVocab")}</span>
      </label>
      <div className="btn-row">
        <button
          className="btn btn-danger"
          disabled={busy || phrase !== RESET_PHRASE}
          onClick={() => void submit()}
          title={
            phrase === RESET_PHRASE
              ? t("ba.deleteTitle")
              : t("ba.lockedTitle", { phrase: RESET_PHRASE })
          }
        >
          {busy ? t("ba.deleting") : t("ba.deleteAll")}
        </button>
        <button className="btn" disabled={busy} onClick={props.onCancel}>
          {t("ba.cancel")}
        </button>
      </div>
    </div>
  );
}
