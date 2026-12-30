import { type JSX, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { type Adapter, errorReason } from "../lib/adapter.js";
import { useAreaDisplay } from "../lib/area-display.js";
import { type Rights, useBundleRights } from "../lib/bundle-rights.js";
import { buildTree, type FolderRow, ownerOf, visibleRows } from "../lib/folder-tree.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { newFolderNameProblem } from "../lib/names.js";
import { ActionModal } from "../lib/ui/ActionModal.js";
import { FolderPicker } from "../lib/ui/FolderPicker.js";
import { useInlinePanel } from "../lib/ui/useInlinePanel.js";
import { CloudHint } from "./CloudNotice.js";

/**
 * Moves a note that is already filed.
 *
 * `file_note` takes references along: edges and links in
 * other notes get the new address in the same commit. It refuses only when a
 * referring note may not point at the new place, and explains the
 * supersession path then.
 *
 * Refused for that reason, the box offers to supersede the note instead
 * (`supersede_note`): a copy in the
 * destination, the old note retired. What would happen is asked of the
 * server first (`dry_run`) and said before the person decides: which way the
 * old note goes, how many references follow, which stay, which edges cannot
 * come along. «Supersede and confirm» stands beside it, with the text shown
 * in the box: a confirmation cannot be copied, and whoever sees the text
 * here can vouch for it consciously.
 *
 * The destination is free text with suggestions, because a plain folder only
 * exists once a note is filed into it. A new folder needs no confirmation
 * beyond the Move button: it is a path, not vocabulary.
 */

/** A section of the note, as the box shows it before superseding. */
export interface MoveSection {
  id: string;
  title: string;
  body: string;
  classification?: string;
}

/** What `supersede_note` reports, as far as the box uses it. */
/** The refusals of a move for references it cannot rewrite. */
const REFERENCED = new Set(["file_referenced", "file_referenced_partly_hidden", "file_referenced_hidden"]);

interface SupersedePlan {
  to: string;
  mode: "superseded" | "placeholder";
  sections: { from: string; to: string }[];
  retargeted: number;
  kept: string[];
  /**
   * Kept references in files the person may not read: counted, not named
   *.
   */
  kept_hidden?: number;
  edges_dropped: { section: string; rel: string; to: string }[];
  confirmed?: string[];
  not_confirmed?: { section: string; reason: string }[];
}

export interface MoveNoteProps {
  adapter: Adapter;
  file: string;
  /** The note's sections, shown when superseding is offered. */
  sections?: MoveSection[];
  /** `ids`: old section id → new one, after superseding. */
  onMoved: (to: string, ids?: Record<string, string>) => void;
  onToast: (message: string, isError?: boolean) => void;
  /**
   * Asked before the box opens: a move remounts the note under its new path,
   * and unsaved text in it would go. Without it the box opens directly.
   */
  guard?: (go: () => void) => void;
  /**
   * `fingerprint` of read_note: the note as it is shown. Taken when the box
   * opens and sent with the move (ADR 0019): if someone changed the note
   * since, nothing moves, because the target was chosen from what was seen.
   */
  noteFingerprint?: string;
  /** The note changed since the box opened: load it again. */
  onStale?: () => void;
}

interface Destination {
  path: string;
  kind: "bundle" | "folder";
  readers?: string[];
}

export function MoveNote(props: MoveNoteProps): JSX.Element {
  const { adapter, onToast } = props;
  const rights = useBundleRights(adapter, props.file);
  const { t, serverMessage, valueLabel } = useI18n();
  const show = useAreaDisplay(props.adapter);
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState("");
  const [known, setKnown] = useState<Destination[]>([]);
  /** The bundles, for the note's own one and its inbox. */
  const [bundleList, setBundleList] = useState<
    { path: string; readers: string[]; general_inbox?: boolean; readable?: boolean }[]
  >([]);
  /**
   * The notes waiting in an inbox (list_inbox); null until read. Asked of
   * the server rather than read off the path: its rule (`isInboxFile`)
   * stays the only one, as in NotePanel's `useInboxEntry`.
   */
  const [waiting, setWaiting] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  /** The note as it was when the box opened; see `noteFingerprint`. */
  const seenFingerprint = useRef<string | undefined>(undefined);
  const base = (): Record<string, string> =>
    seenFingerprint.current ? { base_fingerprint: seenFingerprint.current } : {};
  /** Refused because the note changed: say so, close, reload. */
  const stale = (res: Parameters<typeof errorReason>[0]): boolean => {
    if (errorReason(res) !== "note_changed") return false;
    onToast(serverMessage(res, t("mv.failed")), true);
    setRefused(null);
    setOpen(false);
    props.onStale?.();
    return true;
  };
  /** The move was refused for references: why, and the plan to supersede. */
  const [refused, setRefused] = useState<{
    message: string;
    to: string;
    plan: SupersedePlan | null;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, inbox] = await Promise.all([
        adapter.callTool("list_bundles", {}),
        adapter.callTool("list_inbox", {}).catch(() => null),
      ]);
      if (inbox && !inbox.isError) {
        const list = (inbox.structuredContent?.inbox as { file: string }[] | undefined) ?? [];
        setWaiting(new Set(list.map((e) => e.file)));
      }
      if (res.isError) return;
      const listed = res.structuredContent ?? {};
      const bundles =
        (listed.bundles as { path: string; readers: string[]; general_inbox?: boolean; readable?: boolean }[]) ?? [];
      setBundleList(bundles);
      const folders = (listed.plain_folders as string[] | undefined) ?? [];
      setKnown([
        ...bundles.map((b) => ({
          path: b.path,
          kind: "bundle" as const,
          readers: b.readers,
        })),
        ...folders.map((f) => ({ path: f, kind: "folder" as const })),
      ]);
    } catch {
      // Without suggestions the field still accepts a path.
    }
  }, [adapter]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const currentFolder = props.file.includes("/") ? props.file.slice(0, props.file.lastIndexOf("/")) : "";

  // The destinations as a folder tree (docs/graveyard/entwurf/ordnerbaum.md#tfx-104a988),
  // stable between renders, so the list keeps its highlight while typing.
  // The note's own folder stays in the tree, where it holds its subfolders;
  // choosing it is answered by «already there».
  const destinations = useMemo((): FolderRow[] => {
    const nodes = buildTree(
      known.filter((d) => d.kind === "bundle").map((d) => ({ path: d.path })),
      known.filter((d) => d.kind === "folder").map((d) => d.path),
    );
    return visibleRows(nodes, { open: new Set(nodes.keys()), filter: "", showEmpty: true })
      .filter((n) => n.path !== "")
      .map((n) => ({ path: n.path, depth: n.depth, count: 0, kind: n.kind }));
  }, [known]);
  const readersOf = useMemo(() => new Map(known.map((d) => [d.path, d.readers])), [known]);
  // Offered as before: the bundles and folders `list_bundles` names. A
  // folder the tree adds only to hold them is no destination.
  const pickable = useCallback((row: FolderRow) => readersOf.has(row.path), [readersOf]);

  /**
   * «Back into the inbox» (docs/graveyard/entwurf/ordnerbaum.md#tfx-4deff1f): someone
   * filed the note by mistake, and another person is to file it. It goes
   * into the inbox of its own bundle, where the same people read it, with
   * `file_note` (moving within a bundle, `move_notes`, refuses inboxes by
   * ADR 0088). Not offered while it waits in an inbox, nor for a note in
   * the general inbox or the bundle at the repository root, whose inbox
   * folder could be another bundle.
   */
  const owner = ownerOf(props.file, bundleList);
  const ownInbox =
    owner &&
    owner.path !== "" &&
    !owner.general_inbox &&
    owner.readable !== false &&
    waiting !== null &&
    !waiting.has(props.file)
      ? `${owner.path}/inbox`
      : null;

  const move = async (target = destination, done?: string): Promise<void> => {
    const to = target.trim().replace(/^\/+|\/+$/g, "");
    if (to === currentFolder) {
      onToast(t("mv.alreadyThere"), true);
      return;
    }
    // A new folder follows the rule for new names (ADR 0063); said before
    // anything is sent. Folders listed here pass as they are.
    const problem = newFolderNameProblem(
      to,
      known.map((d) => d.path),
    );
    if (problem) {
      onToast(t("srv.folder_name_invalid", problem), true);
      return;
    }
    setBusy(true);
    try {
      const res = await adapter.callTool("file_note", {
        from: props.file,
        to,
        ...base(),
      });
      if (res.isError) {
        if (stale(res)) return;
        const message = serverMessage(res, t("mv.failed"));
        // Three reasons: all places readable, some, none
        // (docs/graveyard/entwurf/kanten-ueber-bundle-grenzen.md#tfx-db682d2). Each
        // offers superseding.
        if (!REFERENCED.has(errorReason(res) ?? "")) {
          onToast(message, true);
          return;
        }
        // Refused for references: say why here, and what superseding would
        // do — asked of the server, which knows the bundle rules.
        let plan: SupersedePlan | null = null;
        try {
          const dry = await adapter.callTool("supersede_note", {
            from: props.file,
            to,
            dry_run: true,
            ...base(),
          });
          if (!dry.isError) {
            plan = dry.structuredContent as unknown as SupersedePlan;
          }
        } catch {
          // Without a plan the refusal still stands, with its reason.
        }
        setRefused({ message, to, plan });
        return;
      }
      const landed = String(res.structuredContent?.to ?? to);
      const taken = Number(res.structuredContent?.retargeted ?? 0);
      const reopened = (res.structuredContent?.reopened as string[] | undefined) ?? [];
      onToast(
        [
          done ?? t("mv.moved", { to: landed }),
          taken > 0 ? t("mv.retargeted", { count: taken }) : "",
          reopened.length > 0 ? t("mv.reopened", { count: reopened.length }) : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      setOpen(false);
      setDestination("");
      props.onMoved(landed);
    } finally {
      setBusy(false);
    }
  };

  const supersede = async (confirm: boolean): Promise<void> => {
    if (!refused) return;
    setBusy(true);
    try {
      const seen = Object.fromEntries(
        (props.sections ?? []).flatMap((s) => (s.classification ? [[s.id, s.classification] as const] : [])),
      );
      const res = await adapter.callTool("supersede_note", {
        from: props.file,
        to: refused.to,
        ...(confirm ? { confirm: true, seen } : {}),
        // Stored in the old note in placeholder mode: in the reader's
        // language, not the server's English.
        placeholder: { title: t("mv.sup.phTitle"), text: t("mv.sup.phText") },
        ...base(),
      });
      if (res.isError) {
        if (stale(res)) return;
        onToast(serverMessage(res, t("mv.sup.failed")), true);
        return;
      }
      const done = res.structuredContent as unknown as SupersedePlan;
      onToast(
        [
          t("mv.sup.done", { to: done.to }),
          done.retargeted > 0 ? t("mv.retargeted", { count: done.retargeted }) : "",
          done.confirmed?.length ? t("mv.sup.confirmed", { count: done.confirmed.length }) : "",
          done.not_confirmed?.length ? t("mv.sup.notConfirmed", { count: done.not_confirmed.length }) : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      setOpen(false);
      setRefused(null);
      setDestination("");
      props.onMoved(done.to, Object.fromEntries(done.sections.map((x) => [x.from, x.to])));
    } finally {
      setBusy(false);
    }
  };

  // The box replaces the «Move…» button while open, so focus goes back to
  // the button rendered anew.
  const openButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const panel = useInlinePanel({
    open,
    onClose: () => {
      setOpen(false);
      setRefused(null);
    },
    returnFocus: () => openButton.current,
  });

  const opener = (
    <button
      type="button"
      ref={openButton}
      className="iconbtn framed"
      aria-label={t("mv.open")}
      title={t("mv.open")}
      onClick={() => {
        const go = (): void => {
          seenFingerprint.current = props.noteFingerprint;
          setOpen(true);
        };
        if (props.guard) props.guard(go);
        else go();
      }}
    >
      <Icon name="folderMove" size={16} />
    </button>
  );

  // A modal window (ActionModal.tsx).
  return (
    <>
      {opener}
      <ActionModal
        open={open}
        onClose={() => {
          setOpen(false);
          setRefused(null);
        }}
        labelledBy={titleId}
        wide
      >
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (`group`) comes from useInlinePanel through `{...panel}`; Biome does not look into the spread. */}
        <div className="dialog" aria-labelledby={titleId} {...panel}>
          <div className="dialog-title" id={titleId}>
            {t("mv.title")}
          </div>
          <div className="meta">
            {t("mv.current")} <code>{currentFolder || t("mv.root")}</code>. {t("mv.newFolder")}
          </div>
          <FolderPicker
            label={t("mv.label")}
            placeholder={t("mv.placeholder")}
            rows={destinations}
            pickable={pickable}
            value={destination}
            onValueChange={(v) => {
              setDestination(v);
              // Another destination: the refusal and its plan were for the last.
              setRefused(null);
            }}
            onPick={(path) => {
              setDestination(path);
              setRefused(null);
            }}
            // An empty list said nothing (an empty box under the field); now it
            // says what to do.
            emptyText={t("mv.empty")}
            // Where a destination leads is shown in every browser, not only in
            // those that render a datalist's option text.
            meta={(row) => {
              const readers = readersOf.get(row.path);
              return (
                <span className="term-combobox-note">
                  {row.kind === "bundle"
                    ? t("mv.optBundle", { readers: readers ? show.readers(readers) : "?" })
                    : t("mv.optFolder")}
                </span>
              );
            }}
          />
          {owner && ownInbox && (
            <div className="mv-back">
              <button
                type="button"
                className="btn-tiny"
                disabled={busy}
                onClick={() => void move(ownInbox, t("mv.backToInboxDone", { bundle: show.place(owner.path) }))}
              >
                {t("mv.backToInbox")}
              </button>
              <span className="meta">{t("mv.backToInboxHint", { bundle: show.place(owner.path) })}</span>
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void move()}>
              {t("mv.move")}
            </button>
            <button
              type="button"
              className="btn-tiny"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setRefused(null);
              }}
            >
              {t("mv.cancel")}
            </button>
          </div>
          {refused && (
            // biome-ignore lint/a11y/useSemanticElements: a named group of related content, not of form fields; a fieldset would add the browser's form frame and says nothing more to a screen reader.
            <div className="mv-refused" role="group" aria-label={t("mv.sup.title")}>
              <p className="meta warn">{refused.message}</p>
              {refused.plan && (
                <SupersedeOffer
                  plan={refused.plan}
                  sections={props.sections ?? []}
                  busy={busy}
                  valueLabel={valueLabel}
                  rights={rights}
                  onSupersede={(confirm) => void supersede(confirm)}
                />
              )}
            </div>
          )}
          <div className="meta">{t("mv.foot")}</div>
        </div>
      </ActionModal>
    </>
  );
}

/**
 * What superseding would do, said before it is done (the server's dry run),
 * with the note's text, and the two ways to do it.
 */
function SupersedeOffer(props: {
  plan: SupersedePlan;
  sections: MoveSection[];
  busy: boolean;
  valueLabel: (key: string, value: string | undefined) => string;
  rights: Rights;
  onSupersede: (confirm: boolean) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { plan } = props;
  // Named and counted together: the person learns how many stay, not where
  // the ones she may not read are.
  const keptCount = plan.kept.length + (plan.kept_hidden ?? 0);
  return (
    <div className="mv-supersede">
      <div className="eyebrow">{t("mv.sup.title")}</div>
      <p>
        {t(`mv.sup.mode.${plan.mode}` as "mv.sup.mode.superseded", {
          to: plan.to,
        })}
      </p>
      <ul className="mv-sup-facts">
        {plan.retargeted > 0 && <li>{t("mv.sup.retarget", { count: plan.retargeted })}</li>}
        {keptCount > 0 && (
          <li>{t(plan.mode === "superseded" ? "mv.sup.keptFollow" : "mv.sup.keptStay", { count: keptCount })}</li>
        )}
        {plan.edges_dropped.length > 0 && (
          <li>
            {t("mv.sup.dropped", { count: plan.edges_dropped.length })}{" "}
            {plan.edges_dropped.map((e) => `${e.rel} → ${e.to}`).join(", ")}
          </li>
        )}
        {plan.mode === "placeholder" && <li>{t("mv.sup.history")}</li>}
      </ul>
      {props.sections.length > 0 && (
        <details className="mv-sup-text" open>
          <summary>{t("mv.sup.text")}</summary>
          {props.sections.map((s) => (
            <div key={s.id} className="mv-sup-sec">
              <strong>{s.title}</strong>
              {s.classification && (
                <span className="meta"> · {props.valueLabel("classification", s.classification)}</span>
              )}
              <div className="mv-sup-body">{s.body}</div>
            </div>
          ))}
        </details>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn-primary" disabled={props.busy} onClick={() => props.onSupersede(false)}>
          {t("mv.sup.do")}
        </button>
        <button
          type="button"
          className="btn-tiny"
          disabled={props.busy}
          title={t("mv.sup.doConfirmTitle")}
          onClick={() => props.onSupersede(true)}
        >
          {t("mv.sup.doConfirm")}
        </button>
        <CloudHint levels={props.sections.map((s) => s.classification)} rights={props.rights} />
      </div>
    </div>
  );
}
