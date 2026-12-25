import { useEffect, useState } from "react";
import type { Adapter, UnaddressedSection } from "../lib/adapter.js";

/**
 * The text written outside taflux of the file opened from quarantine, read
 * when it is opened (`read_note` gives it to a person) and again with every
 * reload of the list. The caller shows it only for the file it belongs
 * to.
 */
export function useForeignText(
  adapter: Adapter,
  file: string | undefined,
  listReload: number,
): { file: string; sections: UnaddressedSection[] } | null {
  const [text, setText] = useState<{ file: string; sections: UnaddressedSection[] } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `listReload` is the trigger: the text is read again with every reload of the list.
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    void (async () => {
      const res = await adapter.callTool("read_note", { file });
      if (cancelled || res.isError) return;
      const view = res.structuredContent as { unaddressed?: UnaddressedSection[] } | undefined;
      setText({ file, sections: view?.unaddressed ?? [] });
    })();
    return () => {
      cancelled = true;
    };
  }, [adapter, file, listReload]);
  return text;
}
