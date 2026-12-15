import { useEffect, useState, type JSX } from "react";
import { errorText, type Adapter } from "../lib/adapter.js";
import { useI18n } from "../lib/i18n.js";

/**
 * The admin's list «Contradictions» (ADR 0037), under
 * «Index and import» → «?», below «Go back to an earlier state»: how many
 * open contradictions stand between which bundles, which groups can
 * resolve them, and where none can, what would let one.
 *
 * Suggestions only, with a link to «Roles per bundle»: rights stay a
 * deliberate step of the admin there. Groups, not persons: taflux knows
 * persons only from their sign-in (`list_open_contradictions`).
 */

interface End {
  bundle: string;
  file?: string;
  section_id?: string;
  title?: string;
}

interface Hint {
  group: string;
  bundle: string;
  missing: ("reader" | "maintainer" | "confirmer")[];
}

interface Pair {
  bundles: string[];
  count: number;
  resolvers: string[];
  hints?: Hint[];
  scope_local_possible?: true;
  items: { a: End; b: End }[];
}

export function ContradictionsPanel(props: {
  adapter: Adapter;
  /** Whether the person is an admin; undefined while unknown. */
  admin: boolean | undefined;
  onOpenNote?: (file: string, sectionId?: string) => void;
  onOpenRoles?: () => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.admin) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_open_contradictions", {});
        if (cancelled) return;
        if (res.isError) {
          setError(serverMessage(res, t("oc.failed")));
          return;
        }
        setPairs((res.structuredContent?.pairs as Pair[] | undefined) ?? []);
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter, props.admin, serverMessage, t]);

  if (props.admin === undefined) return null;
  const head = <div className="eyebrow">{t("oc.head")}</div>;
  if (!props.admin) {
    return (
      <div className="open-contradictions">
        {head}
        <p className="hint">{t("set.adminOnly")}</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="open-contradictions">
        {head}
        <p className="hint" role="alert">
          {error}
        </p>
      </div>
    );
  }
  if (pairs === null) {
    return (
      <div className="open-contradictions">
        {head}
        <p className="hint">{t("oc.loading")}</p>
      </div>
    );
  }
  const solvable = pairs.filter((p) => p.resolvers.length > 0);
  const stuck = pairs.filter((p) => p.resolvers.length === 0);
  const name = (p: Pair) => p.bundles.join(" ↔ ");
  const end = (e: End) =>
    e.file && e.section_id ? (
      <button
        type="button"
        className="linkish"
        // biome-ignore lint/style/noNonNullAssertion: inside `e.file && e.section_id`.
        onClick={() => props.onOpenNote?.(e.file!, e.section_id)}
      >
        {e.title || e.section_id}
      </button>
    ) : (
      <span className="meta">{t("oc.notReadable", { bundle: e.bundle })}</span>
    );
  const items = (p: Pair) => (
    <details className="oc-items">
      <summary>{t("oc.show", { count: p.count })}</summary>
      <ul>
        {p.items.map((it, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: shown only, never reordered under kept state; the rows hold no state, so the position is their identity.
          <li key={i}>
            {end(it.a)} ↔ {end(it.b)}
          </li>
        ))}
      </ul>
      {p.count > p.items.length && (
        <p className="hint">{t("oc.more", { count: p.count - p.items.length })}</p>
      )}
    </details>
  );

  return (
    <div className="open-contradictions" data-testid="open-contradictions">
      {head}
      <p className="rel-hint">{t("oc.lead")}</p>
      {pairs.length === 0 && <p className="hint">{t("oc.none")}</p>}
      {stuck.length > 0 && (
        <>
          <div className="eyebrow oc-sub">{t("oc.stuckHead")}</div>
          <ul className="oc-list">
            {stuck.map((p) => (
              <li key={name(p)} data-testid="oc-stuck">
                <strong>{name(p)}</strong>: {t("oc.count", { count: p.count })}.{" "}
                {t("oc.noGroup")}
                <ul className="oc-hints">
                  {(p.hints ?? []).map((h) => (
                    <li key={`${h.group}-${h.bundle}`}>
                      {t("oc.hintRoles", {
                        group: h.group,
                        bundle: h.bundle,
                        roles: h.missing.map((r) => t(`oc.role.${r}`)).join(", "),
                      })}
                    </li>
                  ))}
                  {(p.hints ?? []).length === 0 && <li>{t("oc.hintConfirmer")}</li>}
                  {p.scope_local_possible && <li>{t("oc.hintScope")}</li>}
                </ul>
                {items(p)}
              </li>
            ))}
          </ul>
        </>
      )}
      {solvable.length > 0 && (
        <>
          <div className="eyebrow oc-sub">{t("oc.solvableHead")}</div>
          <ul className="oc-list">
            {solvable.map((p) => (
              <li key={name(p)} data-testid="oc-solvable">
                <strong>{name(p)}</strong>: {t("oc.count", { count: p.count })}.{" "}
                {t("oc.resolvers", { groups: p.resolvers.join(", ") })}
                {items(p)}
              </li>
            ))}
          </ul>
        </>
      )}
      {stuck.length > 0 && props.onOpenRoles && (
        <p>
          <button type="button" className="linkish" onClick={props.onOpenRoles}>
            {t("oc.toRoles")}
          </button>
        </p>
      )}
    </div>
  );
}
