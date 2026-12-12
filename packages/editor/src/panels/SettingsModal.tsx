import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@ark-ui/react/dialog";
import type { Adapter } from "../lib/adapter.js";
import { BundleRoles } from "./BundleRoles.js";
import { UnusedAreas } from "./MyArea.js";
import { useIsAdmin } from "../lib/bundle-rights.js";
import {
  LOCALES,
  LOCALE_NAMES,
  useI18n,
  type Key,
  type Locale,
} from "../lib/i18n.js";
import { Icon } from "../lib/icons.js";
import { BundleActions } from "./BundleActions.js";
import { BundleTree } from "./BundleTree.js";
import { DeliveriesPanel } from "./DeliveriesPanel.js";
import { VocabularyPanel, type VocabularyTerm } from "./VocabularyPanel.js";
import { signInMode, signOut, type SignedInPerson } from "../lib/sign-in.js";
import { clearSearchCache, searchCacheSize } from "../lib/search-cache.js";
import {
  loadSearchCacheMinutes,
  MAX_SEARCH_CACHE_MINUTES,
  saveSearchCacheMinutes,
} from "../lib/preferences.js";
import { OperationalNoticesPanel } from "./OperationalNoticesPanel.js";
import { useOpenOperationalNotices } from "../lib/operational-notices.js";

/**
 * Settings and administration in one modal with its own search. The search
 * field has focus on open; Escape closes the modal. Focus trap, focus return
 * and scroll lock come from Ark's dialog; the look stays `.scrim`/`.modal`.
 *
 * Only existing features are offered. Left out from the mockup
 * (editor-ux-konzept-18 §5): «Quarantäne verwenden» (the server has no such
 * switch) and «Semantische Suche: immer an» (the search by meaning runs on
 * Enter, without a switch: ADR 0041).
 *
 * «Rollen je Bundle» shows who may read, change and confirm in each bundle;
 * an admin changes it there (ADR 0014).
 */

export type SettingsCategory =
  | "bundles"
  | "index"
  | "delivery"
  | "kinds"
  | "relations"
  | "people"
  | "review"
  | "accountability"
  | "operational_notices"
  | "language"
  | "find"
  | "profile";

const GROUPS: { group: Key; items: { id: SettingsCategory; kw: string }[] }[] =
  [
    {
      group: "set.g.base",
      items: [
        {
          id: "bundles",
          kw: "bundle anlegen leserkreis eingang inbox einordnen create readers file",
        },
        {
          id: "index",
          kw: "import rebuild index neu bauen zurücksetzen reset widerspruch widersprüche contradiction contradictions contraddizione",
        },
        {
          id: "delivery",
          kw: "auslieferung auslassung export okf faltung audit delivery withheld",
        },
      ],
    },
    {
      group: "set.g.vocab",
      items: [
        {
          id: "kinds",
          kw: "typ type tag guideline policy runbook kuratieren curate synonym",
        },
        {
          id: "relations",
          kw: "kante edge relation see_also widerspricht contradicts notiz note",
        },
      ],
    },
    {
      group: "set.g.ops",
      items: [
        {
          id: "people",
          kw: "nutzer benutzer rolle rollen gruppe people role maintainer confirmer reader admin vier augen four eyes",
        },
        {
          id: "review",
          kw: "intervall frist review monate cadence prüfrhythmus prüfzyklus zyklus vorschau review cycle",
        },
        {
          id: "accountability",
          kw: "nachvollziehbarkeit git autor pseudonym protokoll audit person datenschutz frist",
        },
        {
          id: "operational_notices",
          kw: "betriebsmeldungen meldung fehler hinweis bericht entwickler notice notices report error hint rapport segnalazione",
        },
      ],
    },
    {
      group: "set.g.account",
      items: [
        {
          id: "language",
          kw: "sprache language locale deutsch english region original",
        },
        {
          id: "find",
          kw: "suche zwischenspeicher cache leeren löschen dauer ablauf bedeutung search clear recherche ricerca",
        },
        {
          id: "profile",
          kw: "anmeldung abmelden gruppen konto account profil",
        },
      ],
    },
  ];

export interface SettingsModalProps {
  adapter: Adapter;
  /** The signed-in person; absent without sign-in (ADR 0011). */
  person?: SignedInPerson;
  initial?: SettingsCategory;
  close: () => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
  showCanonical: boolean;
  setShowCanonical: (value: boolean) => void;
  onToast: (message: string, isError?: boolean) => void;
  /** Called after a bundle-level change (import, reset, filing); reload everything. */
  onChanged: () => void;
  onOpenNote: (file: string, sectionId?: string) => void;
  /** «File» in the bundle view: close the settings and open the filing window. */
  onFileInbox: () => void;
  reloadKey: number;
}

/**
 * Every category in the order the dialog lists them. Read by the command
 * mode of the search field («/»), so what sits in the settings can be found
 * from anywhere.
 */
export const SETTINGS_CATEGORIES: SettingsCategory[] = GROUPS.flatMap((g) =>
  g.items.map((i) => i.id),
);

export function SettingsModal(props: SettingsModalProps): JSX.Element {
  const { t } = useI18n();
  // Undefined while asked: the log of deliveries is not even asked for
  // before the answer is in.
  const admin = useIsAdmin(props.adapter);
  const openOperationalNotices = useOpenOperationalNotices(props.adapter);
  const [cat, setCat] = useState<SettingsCategory>(props.initial ?? "bundles");
  const [q, setQ] = useState("");
  const searchInput = useRef<HTMLInputElement | null>(null);
  const close = props.close;

  const all = GROUPS.flatMap((g) =>
    g.items.map((i) => ({
      ...i,
      label: t(`set.${i.id}` as Key),
      group: t(g.group),
    })),
  );
  const query = q.toLowerCase();
  const matches =
    q.length >= 2
      ? all.filter((i) =>
          `${i.label} ${i.kw} ${i.group}`.toLowerCase().includes(query),
        )
      : [];

  return (
    // Ark dialog: focus stays inside while it is open and returns to where it
    // came from, the page behind does not scroll, and Escape or a click on
    // the scrim closes it. Escape reaches an open list inside first (e.g. the
    // merge target), because Ark stacks its layers.
    <Dialog.Root
      open
      onOpenChange={(d) => {
        if (!d.open) close();
      }}
      initialFocusEl={() => searchInput.current}
      // Escape inside an inline box (rename, merge, …) closes that box, not
      // the whole settings; the box handles it itself.
      onEscapeKeyDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-inline-panel]")) e.preventDefault();
      }}
    >
      <Dialog.Positioner className="scrim">
        <Dialog.Content className="modal" aria-label={t("app.settings")}>
          <nav className="mnav">
            <div className="msearch">
              <Icon name="search" size={14} />
              <input
                ref={searchInput}
                placeholder={t("set.search")}
                aria-label={t("set.search")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches[0]) {
                    setCat(matches[0].id);
                    setQ("");
                  }
                }}
              />
            </div>
            {matches.length > 0 && (
              <div className="mdrop">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    className="mitem"
                    onClick={() => {
                      setCat(m.id);
                      setQ("");
                    }}
                  >
                    {m.label}
                    <span className="mgroup-inline"> · {m.group}</span>
                  </button>
                ))}
              </div>
            )}
            {GROUPS.map((g) => (
              <div key={g.group}>
                <div className="mgroup">{t(g.group)}</div>
                {g.items.map((i) => (
                  <button
                    key={i.id}
                    className={`mitem${cat === i.id ? " on" : ""}`}
                    aria-current={cat === i.id}
                    onClick={() => setCat(i.id)}
                  >
                    {t(`set.${i.id}` as Key)}
                    {i.id === "operational_notices" && openOperationalNotices !== undefined && openOperationalNotices > 0 && (
                      <span className="opnotice-count" aria-label={t("ops.openCount", { count: openOperationalNotices })}>
                        {openOperationalNotices}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="mbody">
            <div className="mhead">
              <div>
                <h2>{t(`set.${cat}` as Key)}</h2>
                <p className="lead">{t(`set.lead.${cat}` as Key)}</p>
              </div>
              <button
                className="iconbtn"
                onClick={close}
                aria-label={t("set.close")}
                title={t("set.close")}
              >
                <Icon name="x" />
              </button>
            </div>

            {cat === "bundles" && (
              <BundleTree
                adapter={props.adapter}
                activeFile={null}
                onOpen={(file) => props.onOpenNote(file)}
                onFileInbox={props.onFileInbox}
                onMutated={props.onChanged}
                onToast={props.onToast}
                reloadKey={props.reloadKey}
              />
            )}
            {cat === "index" && (
              <BundleActions
                adapter={props.adapter}
                onChanged={props.onChanged}
                onToast={props.onToast}
                onOpenNote={props.onOpenNote}
                onOpenRoles={() => setCat("people")}
              />
            )}
            {cat === "operational_notices" &&
              admin !== undefined &&
              (admin ? (
                <OperationalNoticesPanel adapter={props.adapter} onToast={props.onToast} />
              ) : (
                // About the operation, not about content: admins only
                // (ADR 0065); the server refuses it too.
                <p className="hint">{t("set.adminOnly")}</p>
              ))}
            {cat === "delivery" &&
              admin !== undefined &&
              (admin ? (
                <>
                  <p className="hint">{t("set.deliveryFold")}</p>
                  <DeliveriesPanel
                    adapter={props.adapter}
                    onToast={props.onToast}
                  />
                </>
              ) : (
                // The log holds everyone's search queries: admins only;
                // the server refuses it too.
                <p className="hint">{t("set.deliveryAdminOnly")}</p>
              ))}
            {cat === "kinds" && (
              <VocabularyPanel
                key="type"
                initialKind="type"
                adapter={props.adapter}
                onToast={props.onToast}
                onMutated={props.onChanged}
                onOpenNote={props.onOpenNote}
              />
            )}
            {cat === "relations" && (
              <VocabularyPanel
                key="relation"
                initialKind="relation"
                adapter={props.adapter}
                onToast={props.onToast}
                onMutated={props.onChanged}
                onOpenNote={props.onOpenNote}
              />
            )}
            {cat === "people" && (
              <BundleRoles
                adapter={props.adapter}
                onToast={props.onToast}
                onChanged={props.onChanged}
              />
            )}
            {cat === "people" && admin === true && (
              <UnusedAreas adapter={props.adapter} />
            )}
            {cat === "review" && (
              <>
                <ReviewCadence
                  adapter={props.adapter}
                  admin={admin}
                  onToast={props.onToast}
                />
                <ReviewCycleSetting
                  adapter={props.adapter}
                  admin={admin}
                  onToast={props.onToast}
                  onChanged={props.onChanged}
                />
                <StalenessDaysSetting
                  adapter={props.adapter}
                  admin={admin}
                  onToast={props.onToast}
                />
              </>
            )}
            {cat === "accountability" && (
              <AccountabilitySetting
                adapter={props.adapter}
                onToast={props.onToast}
              />
            )}
            {cat === "language" && (
              <>
                <Setting title={t("set.langT")} text={t("set.lead.language")}>
                  <select
                    value={props.locale}
                    aria-label={t("set.langT")}
                    onChange={(e) => props.setLocale(e.target.value as Locale)}
                  >
                    {LOCALES.map((l) => (
                      <option key={l} value={l}>
                        {LOCALE_NAMES[l]}
                      </option>
                    ))}
                  </select>
                </Setting>
                <Setting title={t("set.canonicalT")} text={t("set.canonicalP")}>
                  <button
                    className={`toggle${props.showCanonical ? " on" : ""}`}
                    aria-pressed={props.showCanonical}
                    aria-label={t("set.canonicalT")}
                    onClick={() => props.setShowCanonical(!props.showCanonical)}
                  >
                    <span />
                  </button>
                </Setting>
              </>
            )}
            {cat === "find" && (
              <SearchCacheSetting adapter={props.adapter} onToast={props.onToast} />
            )}
            {cat === "profile" &&
              (props.person ? (
                <SignedInSetting person={props.person} />
              ) : (
                <p className="hint">{t("set.notSignedIn")}</p>
              ))}
          </div>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}

function Setting(props: {
  title: string;
  text: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="setting">
      <div className="txt">
        <b>{props.title}</b>
        <p>{props.text}</p>
      </div>
      {props.children}
    </div>
  );
}

/**
 * How long a proposal «maybe outdated» stays listed (ADR 0080,
 * `staleness_list_days`). Everyone sees the number; an admin changes it.
 */
function StalenessDaysSetting(props: {
  adapter: Adapter;
  admin: boolean | undefined;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [days, setDays] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("list_staleness_proposals", {});
        if (cancelled || res.isError) return;
        const d = (res.structuredContent?.["days"] as number | undefined) ?? 30;
        setDays(d);
        setDraft(String(d));
      } catch {
        // Without the list the setting is not shown.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);
  if (days === null || props.admin === undefined) return null;
  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_staleness_list_days", {
        days: Number(draft),
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("sp.daysFailed")), true);
        return;
      }
      const d = (res.structuredContent?.["days"] as number | undefined) ?? days;
      setDays(d);
      props.onToast(t("sp.daysSaved", { days: d }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Setting title={t("sp.daysTitle")} text={t("sp.daysText")}>
      {props.admin ? (
        <div className="cycle-actions">
          <input
            type="number"
            min={1}
            max={365}
            className="search-box"
            aria-label={t("sp.daysTitle")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            disabled={busy || draft === String(days)}
            onClick={() => void save()}
          >
            {t("sp.daysSave")}
          </button>
        </div>
      ) : (
        <p className="hint">
          {t("sp.daysNow", { days })} {t("set.adminOnly")}
        </p>
      )}
    </Setting>
  );
}

/**
 * Per-type review interval, read from the vocabulary (ADR 0081). An admin
 * changes it here: all changes at once, one commit, and before saving the
 * number of sections that would become overdue at once (a dry run).
 */
export function ReviewCadence(props: {
  adapter: Adapter;
  admin?: boolean | undefined;
  onToast?: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  const [terms, setTerms] = useState<VocabularyTerm[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await props.adapter.callTool("list_vocabulary", {});
      if (cancelled || res.isError) return;
      const all =
        (res.structuredContent?.["terms"] as VocabularyTerm[] | undefined) ??
        [];
      const types = all.filter((x) => x.kind === "type");
      setTerms(types);
      setDrafts(
        Object.fromEntries(types.map((x) => [x.term, x.default_review_interval ?? ""])),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter, version]);
  if (!terms) return <p className="hint">…</p>;
  const changes = terms
    .filter((x) => (drafts[x.term] ?? "").trim() !== (x.default_review_interval ?? ""))
    .map((x) => ({ type: x.term, interval: (drafts[x.term] ?? "").trim() }));
  const run = async (dryRun: boolean): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("set_review_intervals", {
        changes,
        ...(dryRun ? { dry_run: true } : {}),
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ri.failed")));
        return;
      }
      if (dryRun) {
        setPreview((res.structuredContent?.["overdue_now"] as number | undefined) ?? 0);
        return;
      }
      setPreview(null);
      props.onToast?.(t("ri.saved"));
      setVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  };
  const discard = (): void => {
    setPreview(null);
    setRefusal(null);
    setDrafts(Object.fromEntries(terms.map((x) => [x.term, x.default_review_interval ?? ""])));
  };
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>{t("set.th.kind")}</th>
            <th>{t("set.th.interval")}</th>
            <th>{t("set.th.usage")}</th>
          </tr>
        </thead>
        <tbody>
          {terms.map((x) => (
            <tr key={x.term}>
              <td>{x.term}</td>
              <td>
                {props.admin ? (
                  <input
                    className="search-box interval-input"
                    aria-label={t("ri.label", { kind: x.term })}
                    placeholder={t("set.intervalNone")}
                    value={drafts[x.term] ?? ""}
                    onChange={(e) => {
                      setPreview(null);
                      setDrafts({ ...drafts, [x.term]: e.target.value });
                    }}
                  />
                ) : (
                  (x.default_review_interval ?? t("set.intervalNone"))
                )}
              </td>
              <td>{x.usage}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {props.admin && (
        <>
          <p className="hint">{t("ri.hint")}</p>
          {changes.length > 0 && (
            <div className="cycle-actions">
              {preview === null ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void run(true)}
                >
                  {t("ri.check")}
                </button>
              ) : (
                <>
                  <span className="hint" data-testid="interval-preview">
                    {t("ri.overdue", { count: preview })}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void run(false)}
                  >
                    {t("ri.save")}
                  </button>
                </>
              )}
              <button type="button" className="btn" disabled={busy} onClick={discard}>
                {t("ri.discard")}
              </button>
            </div>
          )}
          {refusal && (
            <p className="meta warn" role="alert">
              {refusal}
            </p>
          )}
        </>
      )}
    </>
  );
}

/** What `run_review_cycle` answers (mcp-server/src/tools/administration.ts). */
interface CycleResult {
  due: unknown[];
  reopened: unknown[];
  bundles: { bundle: string; open: number; due: number; selected: number }[];
  cap: number;
  dry_run: boolean;
}

/**
 * The rolling review cycle by hand (ADR 0023): «Preview» asks
 * the server what a run would reopen now, per bundle, and writes nothing;
 * «Run now» runs it. The server runs the same cycle once a day; before
 * this, an admin had no way to see or start it from the editor, because the
 * tool is offered to the editor's server only.
 *
 * «Run now» only after a preview that would reopen something: reopening
 * takes sections out of every filtering space until someone confirms them
 * again, so the admin sees first which bundles it touches.
 */
function ReviewCycleSetting(props: {
  adapter: Adapter;
  admin: boolean | undefined;
  onToast: (message: string, isError?: boolean) => void;
  onChanged: () => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [result, setResult] = useState<CycleResult | null>(null);
  const [busy, setBusy] = useState(false);
  if (props.admin === undefined) return null;
  if (!props.admin) {
    return (
      <Setting title={t("set.cycle.title")} text={t("set.cycle.text")}>
        <p className="hint">{t("set.adminOnly")}</p>
      </Setting>
    );
  }
  async function call(dryRun: boolean): Promise<void> {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("run_review_cycle", {
        dry_run: dryRun,
      });
      if (res.isError) {
        props.onToast(serverMessage(res, t("set.cycle.failed")), true);
        return;
      }
      const r = res.structuredContent as unknown as CycleResult;
      if (dryRun) {
        setResult(r);
        return;
      }
      setResult(null);
      props.onToast(t("set.cycle.done", { count: r.reopened.length }));
      props.onChanged();
    } finally {
      setBusy(false);
    }
  }
  const shown = result?.bundles.filter((b) => b.due > 0 || b.open > 0) ?? [];
  return (
    <>
      <Setting title={t("set.cycle.title")} text={t("set.cycle.text")}>
        <div className="cycle-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void call(true)}
          >
            {t("set.cycle.preview")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !result || result.reopened.length === 0}
            onClick={() => void call(false)}
          >
            {t("set.cycle.run")}
          </button>
        </div>
      </Setting>
      {result && (
        <>
          <p className="hint" data-testid="cycle-preview">
            {t("set.cycle.would", {
              count: result.reopened.length,
              due: result.due.length,
              cap: result.cap,
            })}
          </p>
          {shown.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>{t("set.cycle.th.bundle")}</th>
                  <th>{t("set.cycle.th.open")}</th>
                  <th>{t("set.cycle.th.due")}</th>
                  <th>{t("set.cycle.th.selected")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.bundle}>
                    <td>{b.bundle || t("set.cycle.noBundle")}</td>
                    <td>{b.open}</td>
                    <td>{b.due}</td>
                    <td>{b.selected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}

/**
 * What is recorded about persons: who stands as author
 * in git, and whether the person log records changes, for how long. Read by
 * every person, changed as a commit to schema/repo.md. Applies to what is
 * written from now on.
 */
function AccountabilitySetting(props: {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t, serverMessage } = useI18n();
  type Values = {
    git_author: "name" | "pseudonym" | "role";
    audit_person: "never" | "changes";
    audit_person_retention_months: number;
  };
  const [saved, setSaved] = useState<Values | null>(null);
  const [draft, setDraft] = useState<Values | null>(null);
  const [busy, setBusy] = useState(false);
  // Changing it is the admin's (ADR 0014): greyed out for everyone else.
  const admin = useIsAdmin(props.adapter) !== false;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await props.adapter.callTool("get_accountability", {});
      if (cancelled || res.isError) return;
      const v = res.structuredContent as unknown as Values;
      setSaved(v);
      setDraft(v);
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter]);
  if (!draft || !saved) return <p className="hint">…</p>;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  async function save(): Promise<void> {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_accountability", draft);
      if (res.isError) {
        props.onToast(serverMessage(res, t("set.acc.failed")), true);
        return;
      }
      // Only the three values; the answer also carries the commit.
      const r = res.structuredContent as unknown as Values;
      const v: Values = {
        git_author: r.git_author,
        audit_person: r.audit_person,
        audit_person_retention_months: r.audit_person_retention_months,
      };
      setSaved(v);
      setDraft(v);
      props.onToast(t("set.acc.saved"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Setting title={t("set.acc.gitT")} text={t("set.acc.gitP")}>
        <select
          value={draft.git_author}
          aria-label={t("set.acc.gitT")}
          disabled={!admin}
          onChange={(e) =>
            setDraft({
              ...draft,
              git_author: e.target.value as Values["git_author"],
            })
          }
        >
          <option value="pseudonym">{t("set.acc.git.pseudonym")}</option>
          <option value="name">{t("set.acc.git.name")}</option>
          <option value="role">{t("set.acc.git.role")}</option>
        </select>
      </Setting>
      <Setting title={t("set.acc.auditT")} text={t("set.acc.auditP")}>
        <select
          value={draft.audit_person}
          aria-label={t("set.acc.auditT")}
          disabled={!admin}
          onChange={(e) =>
            setDraft({
              ...draft,
              audit_person: e.target.value as Values["audit_person"],
            })
          }
        >
          <option value="never">{t("set.acc.audit.never")}</option>
          <option value="changes">{t("set.acc.audit.changes")}</option>
        </select>
      </Setting>
      <Setting title={t("set.acc.keepT")} text={t("set.acc.keepP")}>
        <input
          type="number"
          min={1}
          max={120}
          aria-label={t("set.acc.keepT")}
          disabled={!admin || draft.audit_person === "never"}
          value={draft.audit_person_retention_months}
          onChange={(e) =>
            setDraft({
              ...draft,
              audit_person_retention_months: Number(e.target.value),
            })
          }
        />
      </Setting>
      <p className="hint">{t("set.acc.verified")}</p>
      <button
        type="button"
        className="btn"
        disabled={busy || !changed || !admin}
        {...(admin ? {} : { title: t("set.adminOnly") })}
        onClick={() => void save()}
      >
        {t("set.acc.save")}
      </button>
    </>
  );
}

/**
 * The kept answers of the search by meaning (search-cache.ts): where they
 * are, when they are dropped, «Clear now», and for how long (minutes, per
 * browser; 0 keeps nothing). Default one hour.
 */
function SearchCacheSetting(props: {
  adapter: Adapter;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [count, setCount] = useState(() => searchCacheSize(props.adapter));
  const [minutes, setMinutes] = useState(loadSearchCacheMinutes);
  return (
    <>
      <Setting title={t("set.find.cacheT")} text={t("set.find.cacheP")}>
        <button
          type="button"
          className="btn"
          onClick={() => {
            clearSearchCache(props.adapter);
            setCount(0);
            props.onToast(t("set.find.cleared"));
          }}
        >
          {t("set.find.clear")}
        </button>
      </Setting>
      <p className="hint" data-testid="search-cache-count">
        {t("set.find.count", { count })}
      </p>
      <Setting title={t("set.find.ttlT")} text={t("set.find.ttlP")}>
        <input
          type="number"
          min={0}
          max={MAX_SEARCH_CACHE_MINUTES}
          aria-label={t("set.find.ttlT")}
          value={minutes}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            saveSearchCacheMinutes(v);
            setMinutes(loadSearchCacheMinutes());
          }}
        />
      </Setting>
    </>
  );
}

/**
 * Who is signed in, and «Sign out» (ADR 0011). Signing out clears the
 * navigation records of the tab (sign-in.ts) and starts the editor anew,
 * at the sign-in page.
 */
function SignedInSetting(props: { person: SignedInPerson }): JSX.Element {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  // Single-person mode (ADR 0016): she is set in the server's environment;
  // «Sign out» would only bring her back at once. Said instead.
  const single = signInMode() === "single";
  return (
    <Setting
      title={t("signin.title")}
      text={
        t("signin.who", {
          name: props.person.name,
          groups: props.person.groups.join(", "),
        }) + (single ? ` ${t("signin.single")}` : "")
      }
    >
      {!single && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void signOut().then(
              (next) => window.location.assign(next),
              () => window.location.assign("/"),
            );
          }}
        >
          {t("signin.out")}
        </button>
      )}
    </Setting>
  );
}
