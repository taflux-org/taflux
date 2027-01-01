import { SectionChangedError, sameSectionText, sectionChecksum, withoutLinkAddresses } from "@taflux/knowledge-store";

/** What a writer says about the section it read before its change; nothing: not checked. */
export interface AsRead {
  /** The text it started from; the editor sends it. */
  base_body?: string | undefined;
  /** The checksum it got with the section; an agent must send it (ADR 0132). */
  checksum?: string | undefined;
}

/**
 * Refuses a change to a section that is no longer what its writer read
 * (ADR 0019, ADR 0132). Compared with the note as it is on disk, under the write
 * lock, so nobody can change it between this check and the commit. Before any
 * other rule: whether a stale change is refused must not depend on whether it
 * would otherwise have passed.
 */
export function assertAsRead(file: string, section: { id: string; title: string; body: string }, read: AsRead): void {
  if (read.checksum !== undefined && !fitsChecksum(read.checksum, section)) {
    throw new SectionChangedError(file, section.id, "checksum");
  }
  // Without the addresses of links (docs/graveyard/entwurf/okf-links.md#tfx-0c5e7a3,
  // E-L4): taflux may have rewritten a link of the stored text
  // (`normalizeLinks`), and a writer that sends its own text as base_body
  // would otherwise be told someone else had changed it.
  if (
    read.base_body !== undefined &&
    !sameSectionText(withoutLinkAddresses(read.base_body), withoutLinkAddresses(section.body))
  ) {
    throw new SectionChangedError(file, section.id);
  }
}

/** Upper case and blanks around it are a model's way of copying, not another text. */
export function fitsChecksum(checksum: string, section: { title: string; body: string }): boolean {
  return checksum.trim().toLowerCase() === sectionChecksum(section.title, section.body);
}
