import { useCallback, useEffect, useState } from "react";
import { type Adapter, errorReason, errorText, type RelationsView, type SectionView } from "../lib/adapter.js";
import { useBundleRights } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";

/**
 * Confirming a section, shared by the section in work and the review block
 * of the reading view. One piece, not a copy: both places must
 * send the same thing and refuse the same way.
 */

/**
 * The section's edges from `list_relations`, with whether they arrived.
 * «Confirm» waits for them: a pending edge change is settled with the
 * confirmation, so it must be on screen first.
 *
 * `enabled: false` loads nothing. The reading view loads only for open
 * review blocks: five to eight calls for a note, not one per section.
 */
export function useSectionRelations(opts: {
  adapter: Adapter;
  file: string;
  sectionId: string;
  onError: (message: string) => void;
  enabled?: boolean;
}): {
  view: RelationsView | null;
  loaded: boolean;
  reload: () => Promise<void>;
} {
  const { adapter, file, sectionId } = opts;
  const enabled = opts.enabled ?? true;
  const [view, setView] = useState<RelationsView | null>(null);
  const [loaded, setLoaded] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `opts.onError` is an inline function at every caller (NotePanel.tsx); with it, `reload` would change on every render and the effect below would ask the server each time.
  const reload = useCallback(async (): Promise<void> => {
    const none: RelationsView = {
      file,
      section_id: sectionId,
      relations: [],
      pending: [],
    };
    try {
      const res = await adapter.callTool("list_relations", {
        file,
        section_id: sectionId,
      });
      setView(res.isError ? none : (res.structuredContent as unknown as RelationsView));
    } catch (e) {
      opts.onError(errorText(e));
      setView(none);
    } finally {
      setLoaded(true);
    }
  }, [adapter, file, sectionId]);
  useEffect(() => {
    if (!enabled) return;
    setLoaded(false);
    void reload();
  }, [reload, enabled]);
  return { view, loaded, reload };
}

export interface Confirmer {
  /** Sends `confirm_section`; true when the server took it. */
  confirm: () => Promise<boolean>;
  busy: boolean;
  /**
   * The person has the role confirmer in this bundle (or it is unknown).
   * Off: the button is not shown; the note says at the top who may
   * (ADR 0125).
   */
  allowed: boolean;
}

/**
 * `confirm_section` with what is on screen: the title and text (`seen_hash`,
 * the checksum the server gave with them) and the level
 * (`seen_classification`, entwurf E8): the server writes the `verified` entry (who, when, which text)
 * and, because the level was seen, `classification_confirmed_at`, so a
 * client cannot get them wrong. The server attributes it to the signed-in
 * person; without sign-in, or without the role confirmer, it refuses and
 * the refusal is shown (ADR 0014).
 */
export function useConfirmSection(opts: {
  adapter: Adapter;
  file: string;
  section: SectionView;
  onToast: (message: string, isError?: boolean) => void;
  /** After success: reload what changed. */
  onMutated: () => void;
  /** After success, once reloading was asked for. */
  onConfirmed: () => void;
}): Confirmer {
  const { t, serverMessage } = useI18n();
  const [busy, setBusy] = useState(false);
  const rights = useBundleRights(opts.adapter, opts.file);

  async function confirm(): Promise<boolean> {
    setBusy(true);
    try {
      const res = await opts.adapter.callTool("confirm_section", {
        file: opts.file,
        section_id: opts.section.id,
        seen_hash: opts.section.seen_hash,
        ...(opts.section.state.classification ? { seen_classification: opts.section.state.classification } : {}),
      });
      if (res.isError) {
        opts.onToast(serverMessage(res, t("sec.writeFailed")), true);
        // Someone changed it since: show the new text, to be read first.
        if (errorReason(res) === "confirm_not_as_seen") opts.onMutated();
        return false;
      }
      opts.onToast(t("sec.confirmed"));
    } catch (e) {
      opts.onToast(errorText(e), true);
      return false;
    } finally {
      setBusy(false);
    }
    opts.onMutated();
    opts.onConfirmed();
    return true;
  }

  return { confirm, busy, allowed: rights.mayConfirm };
}
