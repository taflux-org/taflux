import type { I18n } from "../lib/i18n.js";
import type { CommandAction } from "../panels/SearchField.js";
import { SETTINGS_CATEGORIES, type SettingsCategory } from "../panels/SettingsModal.js";

/**
 * What the command mode of the search field («/») offers: a run over a
 * waiting stack, only when something waits, and what hides in the
 * settings, findable by its name.
 */
export function commandActions(opts: {
  pendingReview: number;
  quarantineCount: number;
  startReviewRun: () => void | Promise<void>;
  startQuarantineRun: () => void;
  openSettings: (c: SettingsCategory) => void;
  openExplorer: () => void;
  t: I18n["t"];
}): CommandAction[] {
  const { t } = opts;
  return [
    {
      id: "explorer",
      group: "process" as const,
      label: t("ex.command"),
      keywords: `${t("ex.title")} explorer ${t("panel.folders")}`,
      run: opts.openExplorer,
    },
    ...(opts.pendingReview > 0
      ? [
          {
            id: "run-review",
            group: "process" as const,
            label: t("proc.review"),
            count: opts.pendingReview,
            keywords: `${t("ctx.review")} review`,
            run: opts.startReviewRun,
          },
        ]
      : []),
    ...(opts.quarantineCount > 0
      ? [
          {
            id: "run-quarantine",
            group: "process" as const,
            label: t("proc.quarantine"),
            count: opts.quarantineCount,
            keywords: `${t("ctx.quarantine")} quarantine`,
            run: opts.startQuarantineRun,
          },
        ]
      : []),
    ...SETTINGS_CATEGORIES.map((c) => ({
      id: `set-${c}`,
      group: "settings" as const,
      label: t(`set.${c}` as "set.profile"),
      keywords: `${t("app.settings")} settings ${c}`,
      run: () => opts.openSettings(c),
    })),
  ];
}
