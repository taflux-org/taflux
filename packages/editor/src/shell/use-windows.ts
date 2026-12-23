import { useState } from "react";
import type { SettingsCategory } from "../panels/SettingsModal.js";

/**
 * Which of the shell's windows are open. Each has a flag of its own, so two
 * can be open at once (filing from a note while the settings are open);
 * one value for all would close the one by opening the other (ADR 0094).
 */
export function useWindows() {
  const [settings, setSettings] = useState<SettingsCategory | null>(null);
  /** «Einordnen»: the inbox window (InboxFiling.tsx). */
  const [filing, setFiling] = useState(false);
  /** The note «File…» was pressed in; the filing window starts there. */
  const [filingStart, setFilingStart] = useState<string | undefined>(undefined);
  /** «Kanten zu bestätigen»: its window (EdgeProposals.tsx, C5). */
  const [deciding, setDeciding] = useState(false);
  /** «Kantenvorschläge»: its window (EdgeSuggestions.tsx, ADR 0085). */
  const [suggestOpen, setSuggestOpen] = useState(false);
  /** «Ausnahmen zu genehmigen» and «… gelten nicht mehr»: their windows (ADR 0047). */
  const [approving, setApproving] = useState(false);
  const [lapsedOpen, setLapsedOpen] = useState(false);
  /** «Neue Notiz»: the window that asks for the bundle first (NewNote.tsx). */
  const [newNote, setNewNote] = useState(false);
  /** The folder «New note here…» was chosen at, in the explorer. */
  const [newNoteAt, setNewNoteAt] = useState<string | undefined>(undefined);
  return {
    settings,
    setSettings,
    filing,
    setFiling,
    filingStart,
    setFilingStart,
    deciding,
    setDeciding,
    suggestOpen,
    setSuggestOpen,
    approving,
    setApproving,
    lapsedOpen,
    setLapsedOpen,
    newNote,
    setNewNote,
    newNoteAt,
    setNewNoteAt,
  };
}

export type Windows = ReturnType<typeof useWindows>;
