import {
  authorize,
  WriteRuleError,
  getSection,
  sectionFingerprint,
  type BundleMap,
  type GitPort,
  type ParsedDocument,
  type SectionState,
  type Decision,
} from "@taflux/knowledge-store";
import { pseudonymOf } from "../attribution.js";

/**
 * The four-eyes principle (ADR 0019, decided 2026-11-18): in a bundle with
 * `four_eyes: true`, a section may not be confirmed by the person who last
 * changed its content (text, title or classification). Confirming then
 * means a second person has checked it.
 *
 * Who changed it last comes from `last_change` in the header, which the
 * write path sets (`stampLastChange`). The entry counts only while it still
 * describes the section:
 *
 *  - its fingerprint matches the current title, text and classification,
 *  - and the file on disk is the committed one (`git status`).
 *
 * Otherwise someone changed the section past taflux, nobody is known as the
 * author, and the confirmation is refused (fail-closed) until someone saves
 * the section through taflux and so becomes its author. A missing entry is
 * refused the same way: decided 2026-11-18, there is no "older than the
 * rule" — there are no productive data, and demos are generated anew.
 *
 * Checked before the confirmation is composed, like the open-contradiction
 * rule: a refused confirmation writes nothing.
 *
 * Since 2026-11-18 (ADR 0021) this file gathers the facts (who changed it,
 * is that sure) and `authorize()` decides; until then it decided itself.
 */
export async function assertFourEyes(
  git: GitPort,
  bundles: BundleMap,
  file: string,
  doc: ParsedDocument,
  state: SectionState | undefined,
  sectionId: string,
  person: string,
): Promise<void> {
  const fourEyes = bundles.bundleOf(file)?.four_eyes === true;
  // The facts first (ADR 0021: gathered here, decided in `authorize()`).
  // Only read when the rule holds, so a bundle without it costs no git call.
  const author = fourEyes
    ? await authorOf(git, file, doc, state, sectionId)
    : ({ known: false, why: "not asked" } as const);
  refuseUnless(
    authorize({
      action: { kind: "confirm", tool: "confirm_section", same_step: false },
      subject: { person_names: [person, pseudonymOf(person)] },
      resource: { file, section: sectionId, four_eyes: fourEyes, author },
    }),
  );
}

/**
 * Who changed the section last, when known for sure: the record is there,
 * its fingerprint matches the content, and the file is the committed one.
 * Otherwise why not — then someone changed it past taflux.
 */
async function authorOf(
  git: GitPort,
  file: string,
  doc: ParsedDocument,
  state: SectionState | undefined,
  sectionId: string,
): Promise<{ known: true; by: string } | { known: false; why: string }> {
  // Without the check of the working copy a hand edit would pass as long as
  // it kept the fingerprint intact; unknown rather than guess.
  if (!git.isCommitted) {
    return { known: false, why: "the working copy cannot be checked" };
  }
  if (!(await git.isCommitted(file))) {
    return { known: false, why: "the file has changes that are not committed" };
  }
  const sec = getSection(doc, sectionId);
  const lc = state?.last_change;
  if (!sec || !state || !lc) {
    return { known: false, why: "no record of the last change" };
  }
  const now = sectionFingerprint(sec.title, sec.body, state.classification);
  if (lc.hash !== now) {
    return { known: false, why: "changed since the last recorded change" };
  }
  return { known: true, by: lc.by };
}

/** Saving and confirming in one step, refused in a four-eyes bundle. */
export function assertNotSaveAndConfirm(
  bundles: BundleMap,
  file: string,
): void {
  refuseUnless(
    authorize({
      action: { kind: "confirm", tool: "write_section", same_step: true },
      subject: { person_names: [] },
      resource: {
        file,
        section: "",
        four_eyes: bundles.bundleOf(file)?.four_eyes === true,
        author: { known: false, why: "saving now" },
      },
    }),
  );
}

/** A refusal as the error it was before 2026-11-18, same text. */
function refuseUnless(d: Decision): void {
  if (d.allow) return;
  const file = d.params["file"] ?? "";
  const section = d.params["section"] ?? "";
  switch (d.reason) {
    case "four_eyes_self":
      throw new WriteRuleError(
        `four-eyes: you changed ${file}#${section} last, so in this bundle ` +
          `another person confirms it.`,
        { reason: "four_eyes_self", params: { section, file } },
      );
    case "four_eyes_unknown":
      throw new WriteRuleError(
        `four-eyes: nobody is known for sure as the last author of ` +
          `${file}#${section} (${d.detail ?? "unknown"}), so it cannot be ` +
          `confirmed in this bundle. Save the section through taflux; then ` +
          `another person confirms it.`,
        { reason: "four_eyes_unknown", params: { section, file } },
      );
    case "four_eyes_same_step":
      throw new WriteRuleError(
        `four-eyes: in this bundle saving and confirming in one step is not ` +
          `possible — whoever saves is the author, and another person ` +
          `confirms. Nothing was written.`,
        { reason: "four_eyes_same_step" },
      );
    default:
      // Not given for a confirmation today; a refusal all the same.
      throw new WriteRuleError(d.detail ?? d.reason);
  }
}
