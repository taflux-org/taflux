import type { JSX } from "react";
import type { Rights } from "../lib/bundle-rights.js";
import { CLASSIFICATION_ORDER } from "../lib/classification.js";
import { useI18n } from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";

/**
 * Confirming a section is also what lets it out: once a person has confirmed
 * text and level, agents with a cloud model can receive it, up to the level
 * `schema/trust-spaces.md` names. The person must see that before the click,
 * as text and not as a tooltip, which a tablet never shows.
 *
 * - `out`: a confirmed section of this level can reach them. Where the server
 *   does not say up to which level, `public` and `internal` count as such.
 * - `in`: it cannot. Said only when the server named the level.
 * - `unknown`: nothing can be said, or there is no such trust space.
 */
export function cloudReach(level: string | undefined, rights: Pick<Rights, "openMax">): "out" | "in" | "unknown" {
  const order: readonly string[] = CLASSIFICATION_ORDER;
  const at = level === undefined ? -1 : order.indexOf(level);
  if (at < 0 || rights.openMax === null) return "unknown";
  if (at <= order.indexOf(rights.openMax ?? "internal")) return "out";
  return rights.openMax === undefined ? "unknown" : "in";
}

/**
 * In quarantine: the level, and in a red box that the text can get out. It
 * comes from a client nobody vouches for, so this is the loud form.
 */
export function CloudNotice(props: { level: string; rights: Rights }): JSX.Element {
  const { t, valueLabel } = useI18n();
  const classification = valueLabel("classification", props.level);
  const reach = cloudReach(props.level, props.rights);
  if (reach === "out" && props.rights.mayConfirm) {
    return (
      <div className="cloud-notice" role="note" data-testid="cloud-notice">
        <Icon name="warn" size={20} />
        <div>
          <strong>{t("quar.cloudHead", { classification })}</strong>
          <p>{t("quar.cloudWarning")}</p>
        </div>
      </div>
    );
  }
  return (
    <p className="hint" data-testid="quarantine-level">
      {t(reach === "in" ? "quar.staysInside" : "quar.level", { classification })}
    </p>
  );
}

/**
 * Beside every other button that confirms: one short line, because many
 * sections are often confirmed one after the other, and a box at each would
 * soon be read by nobody. Nothing where the text stays inside.
 */
export function CloudHint(props: { levels: readonly (string | undefined)[]; rights: Rights }): JSX.Element | null {
  const { t, valueLabel } = useI18n();
  const out = CLASSIFICATION_ORDER.filter((c) => props.levels.includes(c) && cloudReach(c, props.rights) === "out");
  if (out.length === 0) return null;
  return (
    <span className="cloud-hint" data-testid="cloud-hint">
      <Icon name="warn" size={14} />
      {t("cloud.hint", { classification: out.map((c) => valueLabel("classification", c)).join(", ") })}
    </span>
  );
}
