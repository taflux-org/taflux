import {
  type Actor,
  type BundleMap,
  type FileSystemPort,
  type IndexPort,
  ReferenceError_,
  refOfStored,
  WriteRuleError,
} from "@taflux/knowledge-store";

import { resolveRef } from "../ref-resolver.js";
import { actingRights } from "./acting-rights.js";
import { scopeAdmits } from "./relation-guards.js";

/**
 * The section named as `superseded_by` when a person sets a section to
 * superseded by hand. The library sees one file only
 * (`assertSupersededRefExists`), so an address into another note passed
 * there unchecked: a section could be superseded by one that does not
 * exist, or that no longer holds itself, and a reader following it would
 * find no text that applies.
 *
 * Its own step before the write, so that a test reaches it alone
 * (docs/arbeitsweise.md#tfx-277dd97). Fail closed: a target that cannot be
 * found, or whose validity cannot be read, is refused.
 *
 * A target the person may not read is refused with the same reason and the
 * same words as one that does not exist: a different answer would tell her
 * that there is something. The input is no declared input of the tool
 * (tool-registry.ts), so the check at the tool boundary does not see it.
 */
export async function assertSuccessorHolds(
  fs: FileSystemPort,
  bundles: BundleMap,
  index: IndexPort | undefined,
  actor: Actor,
  own: { file: string; sectionId: string },
  target: string,
): Promise<void> {
  const missing = (): ReferenceError_ =>
    new ReferenceError_(`superseded_by "${target}" names no section you may read. Nothing was written.`, {
      reason: "successor_missing",
      params: { target },
    });
  const ref = refOfStored(target, own.file);
  if (!ref) throw missing();
  const found = await resolveRef({ fs, bundles, index }, ref);
  if (found.stage === "dangling" || !found.file) throw missing();
  const rights = await actingRights(fs, actor);
  if (!rights.mayRead(found.file)) throw missing();
  if (actor !== "human" && found.quarantined) throw missing();

  if (found.file === own.file && ref.sectionId === own.sectionId) {
    throw new WriteRuleError(`a section cannot be superseded by itself`, { reason: "successor_self" });
  }
  if (found.validity !== "current") {
    throw new WriteRuleError(
      `superseded_by "${target}" is not current itself (validity "${found.validity ?? "unknown"}"); ` +
        `name the section that holds now`,
      { reason: "successor_not_current", params: { target: found.title ?? target } },
    );
  }
  // As when a contradiction is resolved (assertResolveScopeAdmits).
  if (!scopeAdmits(bundles, "supersedes", { file: found.file }, { file: own.file })) {
    throw new WriteRuleError(
      `${own.file}#${own.sectionId} and "${target}" each hold only in their own bundle (scope local), ` +
        `so neither takes the place of the other`,
      { reason: "successor_between_local", params: { target: found.title ?? target } },
    );
  }
}
