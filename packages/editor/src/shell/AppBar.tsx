import { Menu } from "@ark-ui/react/menu";
import type { JSX, ReactNode } from "react";
import { LOCALE_NAMES, type Locale, SWITCH_ORDER, useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { ariaShortcut, shortcutLabel, useShortcuts } from "../lib/shortcuts.js";
import type { SignedInPerson } from "../lib/sign-in.js";
import type { SettingsCategory } from "../panels/SettingsModal.js";

/**
 * The app bar: the brand (the way home) at its start, the buttons at its
 * end, and on the results page the view and the search between them. A
 * note page has no app bar: it puts brand and buttons into its one head row
 * (NoteBar), where the brand stands only if there is no way back.
 */
export function AppBar(props: {
  explorer: ReactNode;
  brand: ReactNode;
  search: ReactNode;
  actions: ReactNode;
}): JSX.Element {
  return (
    <header className={props.search ? "qbar with-search" : "qbar"}>
      <div className="qlead">
        {props.explorer}
        {props.brand}
      </div>
      {props.search}
      {props.actions}
    </header>
  );
}

/** Opens the explorer: at the very left of a page's head. Not above a note:
 *  there its path leads into the explorer. */
export function ExplorerButton(props: { onOpen: () => void }): JSX.Element {
  const { t } = useI18n();
  const key = useShortcuts().explorer;
  return (
    <button
      type="button"
      className="iconbtn explorer-btn"
      aria-label={t("ex.open")}
      aria-keyshortcuts={ariaShortcut(key)}
      title={`${t("ex.open")} (${shortcutLabel(key)})`}
      onClick={props.onOpen}
    >
      <Icon name="folders" size={18} />
    </button>
  );
}

export function BrandButton(props: { onHome: () => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <button type="button" className="brand" title={t("app.home")} onClick={props.onHome}>
      taflux<i>.</i>
    </button>
  );
}

/** The bar's buttons: settings, language, account. */
export function BarActions(props: {
  locale: Locale;
  setLocale: (l: Locale) => void;
  person: SignedInPerson | undefined;
  /** Open operational notices, admins only (ADR 0065); undefined for others. */
  openNotices: number | undefined;
  settingsOpen: boolean;
  openSettings: (c: SettingsCategory) => void;
}): JSX.Element {
  const { t } = useI18n();
  const { locale, person, openNotices } = props;
  const accountLabel = person ? `${t("app.account")}: ${person.name}` : t("app.account");
  return (
    <div className="qact">
      <button
        type="button"
        className={`iconbtn${props.settingsOpen ? " on" : ""}`}
        title={t("app.settings")}
        aria-label={t("app.settings")}
        // The button's name replaces its content for a screen reader, so the
        // count is read as its description; without, it is not read at all.
        {...(openNotices !== undefined && openNotices > 0 ? { "aria-describedby": "app-opnotice-count" } : {})}
        onClick={() => props.openSettings("bundles")}
      >
        <Icon name="gear" />
        {openNotices !== undefined && openNotices > 0 && (
          <span className="opnotice-count">
            <span aria-hidden="true">{openNotices}</span>
            <span className="sr-only" id="app-opnotice-count">
              {t("ops.openCount", { count: openNotices })}
            </span>
          </span>
        )}
      </button>
      {/* A menu, so reaching a language does not mean clicking through the
          others. The trigger is «DE», without a caret: the bar's buttons
          have none, and a two-letter code under a pointer reads as a choice.
          Each language is named in itself. */}
      <Menu.Root lazyMount unmountOnExit positioning={{ placement: "bottom-end", gutter: 6 }}>
        <Menu.Trigger className="iconbtn lang" title={t("app.language")} aria-label={t("app.language")}>
          {locale.slice(0, 2).toUpperCase()}
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content className="viewmenu langmenu">
            <Menu.RadioItemGroup value={locale} onValueChange={(d) => props.setLocale(d.value as Locale)}>
              {SWITCH_ORDER.map((l) => (
                <Menu.RadioItem key={l} value={l} asChild>
                  <button type="button" lang={l} className={locale === l ? "on" : ""}>
                    {LOCALE_NAMES[l]}
                    <span className="n">{l.slice(0, 2).toUpperCase()}</span>
                  </button>
                </Menu.RadioItem>
              ))}
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
      {/* Opens the settings: who is signed in, with which groups. */}
      <button
        type="button"
        className="avatar"
        title={accountLabel}
        aria-label={accountLabel}
        onClick={() => props.openSettings("profile")}
      >
        <Icon name="person" size={16} />
      </button>
    </div>
  );
}
