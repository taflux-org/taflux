import { type JSX, useCallback, useEffect, useId, useState } from "react";
import { type Adapter, errorReason, errorText } from "../lib/adapter.js";
import { forgetBundleRights } from "../lib/bundle-rights.js";
import { CLASSIFICATION_ORDER } from "../lib/classification.js";
import { isInboxFolder, ownerOf } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { suggestFileName } from "../lib/names.js";
import { MY_AREA } from "../lib/query.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { type BundleOption, BundlePicker } from "./BundlePicker.js";

/**
 * «Neue Notiz» (ADR 0013).
 *
 * This window asks first for the bundle the
 * note is for — always; there is no «decide later» — then for its title and
 * its first section. The note waits in that bundle's inbox, read by that
 * bundle's readers, until someone files it («Einordnen»). A folder of the
 * bundle can be chosen too: it is where the note is proposed to go.
 *
 * The type is not asked here: the note starts with the placeholder type,
 * flagged for review, and gets its type on the note page like any section.
 * Asking for it here would bring the vocabulary protocol (a type nobody
 * curated yet) into a window meant to be quick.
 */

export interface NewNoteProps {
  adapter: Adapter;
  open: boolean;
  /** A folder chosen before (the explorer): its bundle is picked, the folder proposed as the place. */
  at?: string | undefined;
  onClose: () => void;
  /** After the write: the page reloads and opens the note. */
  onCreated: (file: string, sectionId: string) => void;
  onToast: (message: string, isError?: boolean) => void;
}

/**
 * A file name from the note's title (or heading); the server adds the
 * folder. Follows the rule for new names (ADR 0063, lib/names.ts).
 */
export function fileNameFor(text: string): string {
  return suggestFileName(text);
}

export function NewNote(props: NewNoteProps): JSX.Element {
  const { adapter, onToast } = props;
  const { t, valueLabel, serverMessage } = useI18n();
  const [target, setTarget] = useState("");
  const [offered, setOffered] = useState<BundleOption[] | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  /** The folder proposed as the place; "": whoever files the note decides. */
  const [place, setPlace] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [classification, setClassification] = useState("internal");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Counts up once an area was made: the picker reads the bundles again. */
  const [areasMade, setAreasMade] = useState(0);

  const reset = (): void => {
    setTarget("");
    setPlace("");
    setNoteTitle("");
    setHeading("");
    setBody("");
    setClassification("internal");
    setRefusal(null);
  };
  const close = (): void => {
    reset();
    props.onClose();
  };
  const onLoaded = useCallback((list: BundleOption[], all: string[]) => {
    setOffered(list);
    setFolders(all);
  }, []);
  const { at } = props;
  useEffect(() => {
    if (at === undefined || offered === null) return;
    const bundle = ownerOf(at, offered);
    if (!bundle) return;
    setTarget(bundle.path);
    setPlace(at === bundle.path ? "" : at);
  }, [at, offered]);
  /** Another bundle, another place: back in the first one, the folder one came from again. */
  const takeTarget = (path: string): void => {
    setTarget(path);
    setPlace(at !== undefined && offered && at !== path && ownerOf(at, offered)?.path === path ? at : "");
  };
  const inTarget = [...new Set([...folders, ...(place ? [place] : [])])]
    .sort()
    .filter(
      (f) =>
        target !== "" &&
        f.startsWith(`${target}/`) &&
        !isInboxFolder(f, offered?.filter((b) => b.path === target) ?? []),
    );

  const missing = !target
    ? t("nn.needTarget")
    : !heading.trim()
      ? t("nn.needHeading")
      : !body.trim()
        ? t("nn.needBody")
        : null;

  const inArea = target === MY_AREA || offered?.find((b) => b.path === target)?.my_area === true;

  /**
   * The person's own area, made now (ADR 0124); null when refused. One made
   * meanwhile in another window is as good: the server names its path.
   */
  const makeArea = async (): Promise<string | null> => {
    const res = await adapter.callTool("create_my_area", {});
    const error = res.structuredContent?.error as { params?: { path?: unknown } } | undefined;
    const path =
      res.isError && errorReason(res) === "area_exists"
        ? error?.params?.path
        : res.isError
          ? undefined
          : res.structuredContent?.path;
    if (typeof path !== "string") {
      setRefusal(serverMessage(res, t("area.failed")));
      return null;
    }
    // It stays, even if the note is refused below: then it is simply chosen.
    forgetBundleRights(adapter);
    setTarget(path);
    setAreasMade((n) => n + 1);
    return path;
  };

  const create = async (): Promise<void> => {
    if (missing) {
      setRefusal(missing);
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      const bundle = target === MY_AREA ? await makeArea() : target;
      if (bundle === null) return;
      const write = (file: string) =>
        adapter.callTool("create_section", {
          file,
          // A folder in a bundle is taken as the proposed place (ADR 0013).
          target_bundle: place || bundle,
          // "" is the decision «no title of its own» (create_section).
          note_title: noteTitle.trim(),
          title: heading.trim(),
          body: body.trim(),
          classification,
        });
      let res = await write(fileNameFor(noteTitle.trim() || heading.trim()));
      // The name is taken in the bundle's inbox (ADR 0063): this window
      // asks for no file name, so it takes the free one the server names,
      // once.
      if (res.isError && errorReason(res) === "inbox_name_taken") {
        const error = res.structuredContent?.error as { params?: { suggestion?: unknown } } | undefined;
        const suggestion = error?.params?.suggestion;
        if (typeof suggestion === "string" && suggestion !== "") {
          res = await write(suggestion);
        }
      }
      if (res.isError) {
        setRefusal(serverMessage(res, t("nn.failed")));
        return;
      }
      const out = res.structuredContent ?? {};
      const file = String(out.file);
      onToast(inArea ? t("nn.createdArea") : t("nn.created", { file }));
      reset();
      props.onCreated(file, String(out.section_id));
    } catch (e) {
      setRefusal(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const titleId = useId();
  const panel = useInlinePanel({ open: props.open, onClose: close });

  return (
    <ActionModal open={props.open} onClose={close} labelledBy={titleId} wide>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
      <div className="dialog new-note" aria-labelledby={titleId} {...panel}>
        <div className="dialog-title" id={titleId}>
          {t("nn.title")}
        </div>
        <BundlePicker
          adapter={adapter}
          value={target}
          onChange={takeTarget}
          onLoaded={onLoaded}
          offerMyArea
          reloadKey={areasMade}
        />
        {inTarget.length > 0 && (
          <label className="axis">
            <span>{t("nn.place")}</span>
            <select className="search-box" value={place} onChange={(e) => setPlace(e.target.value)}>
              <option value="">{t("nn.placeNone")}</option>
              {inTarget.map((f) => (
                <option key={f} value={f}>
                  {f.slice(target.length + 1)}
                </option>
              ))}
            </select>
          </label>
        )}
        {offered !== null && offered.length === 0 && <p className="meta warn">{t("nn.noBundles")}</p>}
        <label className="axis">
          <span>{t("nn.noteTitle")}</span>
          <input
            className="search-box"
            placeholder={t("nn.noteTitlePh")}
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
          />
        </label>
        <label className="axis">
          <span>{t("nn.heading")}</span>
          <input className="search-box" value={heading} onChange={(e) => setHeading(e.target.value)} />
        </label>
        {/* Its rows are the most it takes: in a low window it gives way first (styles.css). */}
        <label className="axis nn-text">
          <span>{t("nn.body")}</span>
          <textarea className="search-box" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label className="axis">
          <span>{t("ba.classification")}</span>
          <select
            value={classification}
            aria-label={t("ba.classification")}
            onChange={(e) => setClassification(e.target.value)}
          >
            {CLASSIFICATION_ORDER.map((v) => (
              <option key={v} value={v}>
                {valueLabel("classification", v)}
              </option>
            ))}
          </select>
        </label>
        <p className="rel-hint">{inArea ? t("nn.hintArea") : t("nn.hint")}</p>
        {refusal && (
          <p className="meta warn" role="alert">
            {refusal}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void create()}>
            {busy ? t("nn.creating") : t("nn.create")}
          </button>
          <button type="button" className="btn-tiny" data-safe="" disabled={busy} onClick={close}>
            {t("ba.cancel")}
          </button>
        </div>
      </div>
    </ActionModal>
  );
}
