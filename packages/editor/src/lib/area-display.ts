import { useMemo } from "react";
import type { Adapter } from "./adapter.js";
import { useMyAreaRow } from "./bundle-rights.js";
import { useI18n } from "./i18n.js";

/**
 * How «My area» (ADR 0078) is shown: never by the identity provider's id
 * the folder and the reader groups carry, which mean nothing to a person.
 * `place` names a bundle, folder or file in her own area as «My area»
 * (`bereiche/<id>/x.md` → «My area/x.md»); `readers` shows her own entry
 * as «only you» and another person's (an admin sees that areas exist) as
 * «one person». Everything else stays as it is.
 */
export interface AreaDisplay {
  place: (path: string) => string;
  readers: (list: readonly string[]) => string;
  /** As `readers`, with `everyone` in the interface language, where nobody types the word. */
  groups: (list: readonly string[]) => string;
}

export function useAreaDisplay(adapter: Adapter): AreaDisplay {
  const { t } = useI18n();
  const area = useMyAreaRow(adapter);
  const [mine, onlyYou, onePerson, all] = [t("ctx.mine"), t("area.onlyYou"), t("area.onePerson"), t("ac.everyone")];
  // The same object while area and language stay: lists built from it
  // (the folder picker's rows) are not built anew on every render, which
  // would move the marked hit while one types.
  return useMemo(() => areaDisplay(area ?? null, mine, onlyYou, onePerson, all), [area, mine, onlyYou, onePerson, all]);
}

export function areaDisplay(
  area: { path: string; entry: string } | null,
  myArea: string,
  onlyYou: string,
  onePerson: string,
  everyone = "everyone",
): AreaDisplay {
  const readers = (list: readonly string[]): string =>
    list.map((r) => (area && r === area.entry ? onlyYou : r.startsWith("person:") ? onePerson : r)).join(", ");
  return {
    place: (path) => {
      if (!area || area.path === "") return path;
      if (path === area.path) return myArea;
      if (path.startsWith(`${area.path}/`)) {
        return `${myArea}/${path.slice(area.path.length + 1)}`;
      }
      return path;
    },
    readers,
    groups: (list) => list.map((r) => (r === "everyone" ? everyone : readers([r]))).join(", "),
  };
}
