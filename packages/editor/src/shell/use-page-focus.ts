import { type RefObject, useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n.js";
import type { Context } from "../lib/query.js";
import type { Route } from "../lib/route.js";
import { modalOpen } from "../lib/ui/modal-open.js";

type Page = Route["page"];

/**
 * A change of page moves the focus to the new page's main heading, so a
 * screen reader announces where one landed instead of staying on a control
 * that is gone. Only on a change of page: refining a search, or the first
 * render, must not take the focus from the search field.
 *
 * Another note is another page too (a relation followed); another section
 * of the same note is not, so `pageId` names the note. The heading of a
 * note or an entry lives in its panel, which knows nothing of pages, so it
 * is found in the page. Returns the ref for the results page's heading.
 */
export function usePageFocus(page: Page, pageId: string, ctx: Context): RefObject<HTMLHeadingElement | null> {
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const shownPage = useRef(pageId);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  useEffect(() => {
    if (shownPage.current === pageId) return;
    shownPage.current = pageId;
    if (page === "list") {
      pageHeading.current?.focus();
      return;
    }
    if (page === "start") return;
    // A review run's entry takes the focus itself, on its own heading: the
    // note panel does that, and the title focused here as well would take
    // it away again.
    if (page === "note" && ctxRef.current === "review") return;
    const timer = window.setTimeout(() => {
      // The note came late, and one is typing in a window by now.
      if (modalOpen()) return;
      // A note page's heading sits in its sticky group (variant E; small,
      // after the path); a quarantine entry's in its own head.
      const h1 = document.querySelector<HTMLElement>(".workbody.page .notehead h1, .workbody.page .dhead h1");
      if (!h1) return;
      h1.tabIndex = -1;
      // The section in view is scrolled to separately; the heading is sticky.
      h1.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [page, pageId]);
  return pageHeading;
}

/**
 * The window title, e.g. «Alle Notizen — Ergebnisse — taflux». It carries
 * no search text: browsers keep the title of every history entry in their
 * own history (Chromium's «History» database holds the title of a hash
 * entry), synced and kept past the session, and search text stays out of
 * the history. The view alone is no secret.
 *
 * The same holds for a note's title: it names the content («Kündigung
 * Müller» can be a note as well as a search), so a note page is titled
 * «Note — taflux».
 */
export function useDocumentTitle(page: Page, ctx: Context): void {
  const { t } = useI18n();
  const ctxTitle = t(`ctx.${ctx}` as "ctx.all");
  useEffect(() => {
    document.title =
      page === "list"
        ? t("title.results", { view: ctxTitle })
        : page === "note"
          ? t("title.page", { page: t("page.note") })
          : page === "quarantine" || page === "unaddressed"
            ? t("title.page", { page: t("ctx.quarantine") })
            : "taflux";
  }, [page, ctxTitle, t]);
}
