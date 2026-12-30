import { Popover } from "@ark-ui/react/popover";
import type { JSX } from "react";
import { createPortal } from "react-dom";
import type { Rights } from "../lib/bundle-rights.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { FolderMark } from "../lib/ui/FolderMark.js";

/**
 * Who may read, change and confirm a note: the readers on the button, all
 * three roles in the popover. The roles belong to the bundle (ADR 0014), so
 * this stands once per note, never at a section: there it would look as if a
 * section could have rights of its own.
 *
 * Groups, not people: who is in a group only the identity provider knows.
 * Nothing is shown while the bundle is unknown (the list of bundles is on
 * its way, or the file lies in none): a guess about access would be worse
 * than no word.
 */
export function AccessButton(props: {
  rights: Rights | null;
  /** How groups and the own area are named (`useAreaDisplay`). */
  groups: (list: readonly string[]) => string;
  place: (path: string) => string;
  /** To «Bundles and roles» in the settings. */
  onOpenRoles?: (() => void) | undefined;
}): JSX.Element | null {
  const { t } = useI18n();
  const { rights, groups } = props;
  if (!rights || rights.bundle === undefined || rights.readers.length === 0) return null;
  const more = rights.readers.length - 1;
  const readers =
    more > 0 && !rights.readers.includes("everyone")
      ? t("ac.readersMore", { group: groups(rights.readers.slice(0, 1)), more })
      : t("ac.readers", { groups: rights.readers.includes("everyone") ? t("ac.everyone") : groups(rights.readers) });
  const role = (list: readonly string[]): string => (list.length > 0 ? groups(list) : t("roles.nobody"));
  const mine = [
    t("ac.mayRead"),
    ...(rights.mayChange ? [t("ac.mayChange")] : []),
    ...(rights.mayConfirm ? [t("ac.mayConfirm")] : []),
  ];
  const bundle = props.place(rights.bundle).replace(/^bundles\//, "") || t("bt.root");
  return (
    <Popover.Root lazyMount unmountOnExit positioning={{ placement: "bottom-start", gutter: 6 }}>
      <Popover.Trigger className="access" title={t("ac.open")}>
        <span className="access-t">{readers}</span>
        <Icon name="chevDown" size={11} />
      </Popover.Trigger>
      {createPortal(
        <Popover.Positioner>
          <Popover.Content className="access-pop" aria-label={t("ac.title", { bundle })} data-testid="access">
            <div className="access-h">
              <FolderMark kind="bundle" size={14} />
              {t("ac.title", { bundle })}
            </div>
            <dl>
              <dt>{t("ac.read")}</dt>
              <dd>{role(rights.readers)}</dd>
              <dt>{t("ac.change")}</dt>
              <dd>{role(rights.maintainers)}</dd>
              <dt>{t("ac.confirm")}</dt>
              <dd>{role(rights.confirmers)}</dd>
            </dl>
            <p>{t("ac.you", { what: mine.join(", ") })}</p>
            <p className="meta">{t("ac.scope")}</p>
            {props.onOpenRoles && (
              <button type="button" className="linkish" onClick={props.onOpenRoles}>
                {t("ac.roles")}
              </button>
            )}
          </Popover.Content>
        </Popover.Positioner>,
        document.body,
      )}
    </Popover.Root>
  );
}
