import type { JSX } from "react";
import type { Adapter } from "../lib/adapter.js";
import { hasOwnTitle } from "../lib/corpus.js";
import type { Locale } from "../lib/i18n.js";
import type { SignedInPerson } from "../lib/sign-in.js";
import type { EdgeSuggestions } from "../lib/use-edge-suggestions.js";
import { fetchNote } from "../lib/use-open-note.js";
import { EdgeProposals } from "../panels/EdgeProposals.js";
import { EdgeSuggestionsWindow } from "../panels/EdgeSuggestions.js";
import { ExceptionRequests } from "../panels/ExceptionRequests.js";
import { InboxFiling } from "../panels/InboxFiling.js";
import { LapsedExceptions } from "../panels/LapsedExceptions.js";
import { NewNote } from "../panels/NewNote.js";
import { SettingsModal } from "../panels/SettingsModal.js";
import type { Windows } from "./use-windows.js";

/**
 * Opens a note from a window or the start page: closes the window (`close`),
 * leaves the start page, shows the view «All notes» and opens the section —
 * or, without one, the note's first section.
 */
export type OpenFromWindow = (file: string, sectionId: string | undefined, close?: () => void) => void;

/** The shell's windows; which are open is in `useWindows`. */
export function ShellWindows(props: {
  adapter: Adapter;
  w: Windows;
  openFromWindow: OpenFromWindow;
  reloadAll: () => void;
  onToast: (message: string, isError?: boolean) => void;
  suggestions: EdgeSuggestions;
  /** After a filing from the inbox; `filed` names the note moved, if any. */
  onFiled: (filed?: { from: string; to: string }) => void;
  person: SignedInPerson | undefined;
  locale: Locale;
  setLocale: (l: Locale) => void;
  showCanonical: boolean;
  setShowCanonical: (value: boolean) => void;
  fullReloadCount: number;
}): JSX.Element {
  const { adapter, w, openFromWindow, reloadAll, onToast } = props;
  return (
    <>
      <NewNote
        adapter={adapter}
        open={w.newNote}
        at={w.newNoteAt}
        onClose={() => {
          w.setNewNote(false);
          w.setNewNoteAt(undefined);
        }}
        onToast={onToast}
        onCreated={(file, id) =>
          openFromWindow(file, id, () => {
            w.setNewNote(false);
            w.setNewNoteAt(undefined);
            reloadAll();
          })
        }
      />
      <ExceptionRequests
        adapter={adapter}
        open={w.approving}
        onClose={() => w.setApproving(false)}
        onDecided={reloadAll}
      />
      <LapsedExceptions
        adapter={adapter}
        open={w.lapsedOpen}
        onClose={() => w.setLapsedOpen(false)}
        onOpen={(file, id) => openFromWindow(file, id, () => w.setLapsedOpen(false))}
      />
      <EdgeSuggestionsWindow
        adapter={adapter}
        open={w.suggestOpen}
        onClose={() => w.setSuggestOpen(false)}
        suggestions={props.suggestions}
        onDecided={reloadAll}
        onOpen={(file, id) => openFromWindow(file, id, () => w.setSuggestOpen(false))}
      />
      <EdgeProposals
        adapter={adapter}
        open={w.deciding}
        onClose={() => w.setDeciding(false)}
        onDecided={reloadAll}
        onOpen={(file, id) => openFromWindow(file, id, () => w.setDeciding(false))}
      />
      <InboxFiling
        adapter={adapter}
        open={w.filing}
        onClose={() => {
          w.setFiling(false);
          w.setFilingStart(undefined);
        }}
        {...(w.filingStart ? { startAt: w.filingStart } : {})}
        onFiled={props.onFiled}
        onToast={onToast}
        previewOf={async (file) => {
          const note = (await fetchNote(adapter, { file }))?.note;
          const first = note?.sections[0];
          if (!note || !first) return undefined;
          return {
            title: hasOwnTitle(note.frontmatter) ? note.title : null,
            heading: first.title,
            text: first.body
              .replace(/[#>*_`]+/g, "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 320),
          };
        }}
        onOpenNote={(file) => openFromWindow(file, undefined, () => w.setFiling(false))}
      />
      {w.settings && (
        <SettingsModal
          adapter={adapter}
          {...(props.person ? { person: props.person } : {})}
          initial={w.settings}
          close={() => w.setSettings(null)}
          locale={props.locale}
          setLocale={props.setLocale}
          showCanonical={props.showCanonical}
          setShowCanonical={props.setShowCanonical}
          onToast={onToast}
          onChanged={reloadAll}
          reloadKey={props.fullReloadCount}
          onOpenNote={(file, id) => openFromWindow(file, id, () => w.setSettings(null))}
        />
      )}
    </>
  );
}
