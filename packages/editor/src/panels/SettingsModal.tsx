import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type JSX,
} from "react";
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
  | "edge_suggestions"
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
          id: "edge_suggestions",
          kw: "kantenvorschläge kante vorschlag sprachmodell llm modell ausgenommen bundle edge suggestion suggestions language model proposte modèle",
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

/**
 * A form of the settings that holds a draft (the policy of edge
 * suggestions, the review intervals, accountability): while it differs
 * from what is saved, the dialog does not lose it (ADR 0087, point 11).
 */
interface SettingsDraft {
  /** True once written; false when refused or only previewed. */
  save: () => Promise<boolean>;
  discard: () => void;
}

const DraftContext = createContext<{
  report: (id: string, draft: SettingsDraft | null) => void;
} | null>(null);

/** Registers a form's unsaved draft with the dialog while `dirty`. */
export function useSettingsDraft(id: string, dirty: boolean, draft: SettingsDraft): void {
  const ctx = useContext(DraftContext);
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => {
    if (!ctx) return;
    ctx.report(
      id,
      dirty ? { save: () => latest.current.save(), discard: () => latest.current.discard() } : null,
    );
    return () => ctx.report(id, null);
  }, [ctx, id, dirty]);
}

export function SettingsModal(props: SettingsModalProps): JSX.Element {
  const { t } = useI18n();
  // Undefined while asked: the log of deliveries is not even asked for
  // before the answer is in.
  const admin = useIsAdmin(props.adapter);
  const openOperationalNotices = useOpenOperationalNotices(props.adapter);
  const [cat, setCat] = useState<SettingsCategory>(props.initial ?? "bundles");
  const [q, setQ] = useState("");
  const searchInput = useRef<HTMLInputElement | null>(null);
  const [drafts, setDrafts] = useState<Record<string, SettingsDraft>>({});
  const report = useCallback((id: string, draft: SettingsDraft | null) => {
    setDrafts((d) => {
      if (!draft && !(id in d)) return d;
      const next = { ...d };
      if (draft) next[id] = draft;
      else delete next[id];
      return next;
    });
  }, []);
  const draftContext = useMemo(() => ({ report }), [report]);
  const dirty = Object.keys(drafts).length > 0;
  // What waits for «Discard changes?»: closing, or another category.
  const [leaving, setLeaving] = useState<null | { to: "close" } | { to: SettingsCategory }>(null);
  const leave = (to: "close" | SettingsCategory): void => {
    if (dirty) {
      setLeaving({ to });
      return;
    }
    if (to === "close") props.close();
    else setCat(to);
  };
  const close = (): void => leave("close");
  const pick = (to: SettingsCategory): void => {
    if (to !== cat) leave(to);
  };
  const discardAll = (): void => {
    for (const d of Object.values(drafts)) d.discard();
  };
  const go = (to: "close" | SettingsCategory): void => {
    if (to === "close") props.close();
    else setCat(to);
  };
  const [saving, setSaving] = useState(false);
  const saveAndGo = async (to: "close" | SettingsCategory): Promise<void> => {
    setSaving(true);
    try {
      const saved = await Promise.all(Object.values(drafts).map((d) => d.save()));
      setLeaving(null);
      if (!saved.every(Boolean)) return;
      setDrafts({});
      go(to);
    } finally {
      setSaving(false);
    }
  };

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
      // With unsaved changes a click beside the dialog does nothing: it is
      // too easy to make by mistake to be asked about.
      closeOnInteractOutside={!dirty}
      // Escape inside an inline box (rename, merge, …) closes that box, not
      // the whole settings; the box handles it itself. With unsaved changes
      // Escape asks first.
      onEscapeKeyDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-inline-panel]")) {
          e.preventDefault();
          return;
        }
        if (leaving) {
          e.preventDefault();
          setLeaving(null);
          return;
        }
        if (dirty) {
          e.preventDefault();
          setLeaving({ to: "close" });
        }
      }}
    >
      <DraftContext.Provider value={draftContext}>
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
                    pick(matches[0].id);
                    setQ("");
                  }
                }}
              />
            </div>
            {matches.length > 0 && (
              <div className="mdrop">
                {matches.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    className="mitem"
                    onClick={() => {
                      pick(m.id);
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
                    type="button"
                    key={i.id}
                    className={`mitem${cat === i.id ? " on" : ""}`}
                    aria-current={cat === i.id}
                    onClick={() => pick(i.id)}
                  >
                    {t(`set.${i.id}` as Key)}
                    {i.id === "operational_notices" && openOperationalNotices !== undefined && openOperationalNotices > 0 && (
                      <span className="opnotice-count">
                        {/* The digit is seen, the sentence is read: an
                            `aria-label` on a span is not read out. */}
                        <span aria-hidden="true">{openOperationalNotices}</span>
                        <span className="sr-only">
                          {t("ops.openCount", { count: openOperationalNotices })}
                        </span>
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
                type="button"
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
                onOpen={(file) => props.onOpenNote(file)}
                onOpenRoles={() => pick("people")}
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
                onOpenRoles={() => pick("people")}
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
              </>
            )}
            {cat === "edge_suggestions" && (
              <EdgeSuggestionSetting
                adapter={props.adapter}
                admin={admin}
                onToast={props.onToast}
              />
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
                    type="button"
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
            {/* Fixed at the bottom of the right part, it does not scroll
                with a long form: saving is never at the end of the page. */}
            {dirty && !leaving && (
              <section className="msave-bar" aria-label={t("set.unsaved")}>
                <span className="hint">{t("set.unsaved")}</span>
                <button
                  type="button"
                  className="btn"
                  onClick={discardAll}
                >
                  {t("set.discard")}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    for (const d of Object.values(drafts)) void d.save();
                  }}
                >
                  {t("set.save")}
                </button>
              </section>
            )}
            {leaving && (
              <div className="msave-bar" role="alertdialog" aria-label={t("set.discardAsk")}>
                <span>
                  <b>{t("set.discardAsk")}</b>
                </span>
                <button type="button" className="btn" disabled={saving} onClick={() => setLeaving(null)}>
                  {t("set.keepEditing")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={saving}
                  onClick={() => {
                    const to = leaving.to;
                    discardAll();
                    setLeaving(null);
                    setDrafts({});
                    go(to);
                  }}
                >
                  {t("set.discard")}
                </button>
                {/* The usual answer, so it has the focus: Enter saves and
                    goes on. A refused save stays here, with its message. */}
                <button
                  type="button"
                  className="btn btn-primary"
                  // biome-ignore lint/a11y/noAutofocus: the question appears when the person leaves with unsaved changes; Enter is meant to save and go on.
                  autoFocus
                  disabled={saving}
                  onClick={() => void saveAndGo(leaving.to)}
                >
                  {t("set.save")}
                </button>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Positioner>
      </DraftContext.Provider>
    </Dialog.Root>
  );
}

function Setting(props: {
  title: string;
  text: string;
  children: ReactNode;
  /** A large form: the text above it, the form at full width. */
  wide?: boolean;
}): JSX.Element {
  return (
    <div className={props.wide ? "setting wide" : "setting"}>
      <div className="txt">
        <b>{props.title}</b>
        <p>{props.text}</p>
      </div>
      {props.children}
    </div>
  );
}

/** A bundle in a list of the policy, by its id; the path to read it by. */
interface PolicyBundle {
  bundle_id: string;
  path: string;
}

interface SuggestionPolicy {
  list_days: number;
  quiet_minutes: number;
  candidates: number;
  across_bundles: boolean;
  max_per_run_per_bundle: number;
  max_open_per_section: number;
  visible_to_groups: string[];
  my_areas: boolean;
  excluded_bundles: PolicyBundle[];
  within_bundle_only: PolicyBundle[];
  instructions: string;
}

/** A new policy, as «Switch on» writes it (the defaults of ADR 0087). */
const NEW_POLICY: SuggestionPolicy = {
  list_days: 30,
  quiet_minutes: 5,
  candidates: 5,
  across_bundles: true,
  max_per_run_per_bundle: 20,
  max_open_per_section: 5,
  visible_to_groups: [],
  my_areas: true,
  excluded_bundles: [],
  within_bundle_only: [],
  instructions: "",
};

/**
 * The policy of edge suggestions (ADR 0085, ADR 0087,
 * schema/edge-suggestions.md), a category of its own: everyone sees
 * whether it is on and the decisions per edge type of the last days; an
 * admin changes it here, one commit per save. The server checks every
 * value again and refuses the whole policy if one is out of range.
 */
export function EdgeSuggestionSetting(props: {
  adapter: Adapter;
  admin: boolean | undefined;
  onToast: (message: string, isError?: boolean) => void;
}): JSX.Element | null {
  const { t, serverMessage } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [policy, setPolicy] = useState<SuggestionPolicy | null>(null);
  const [bundles, setBundles] = useState<PolicyBundle[]>([]);
  const [counts, setCounts] = useState<Record<string, { accepted: number; rejected: number }>>({});
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the trigger: it counts up after a change, and the policy is read again.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await props.adapter.callTool("get_edge_suggestion_policy", {});
        if (cancelled || res.isError) return;
        const c = res.structuredContent ?? {};
        setPolicy((c.policy as SuggestionPolicy | null | undefined) ?? null);
        setError(c.error as string | undefined);
        setBundles((c.bundles as PolicyBundle[] | undefined) ?? []);
        const list = await props.adapter.callTool("list_edge_suggestions", {});
        if (!cancelled && !list.isError) {
          setCounts((list.structuredContent?.counts as typeof counts | undefined) ?? {});
          setDays((list.structuredContent?.days as number | undefined) ?? 30);
        }
        if (!cancelled) setLoaded(true);
      } catch {
        // Without the policy the setting is not shown.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.adapter, version]);
  if (!loaded || props.admin === undefined) return null;

  const save = async (next: SuggestionPolicy): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await props.adapter.callTool("set_edge_suggestion_policy", { ...next });
      if (res.isError) {
        props.onToast(serverMessage(res, t("es.saveFailed")), true);
        return false;
      }
      props.onToast(t("es.saved"));
      setVersion((v) => v + 1);
      return true;
    } finally {
      setBusy(false);
    }
  };
  const decided = Object.entries(counts);
  const countsView = (
    <div className="hint">
      <b>{t("es.counts", { days })}</b>
      {decided.length === 0 ? (
        <p>{t("es.noCounts")}</p>
      ) : (
        <ul>
          {decided.map(([rel, c]) => (
            <li key={rel}>{t("es.countLine", { rel, accepted: c.accepted, rejected: c.rejected })}</li>
          ))}
        </ul>
      )}
    </div>
  );

  if (!policy) {
    return (
      <Setting title={t("es.setTitle")} text={t("es.setText")}>
        {/* One line with the state, as the other settings say «admins
            only». */}
        <p className="hint">
          {error ? t("es.setError", { detail: error }) : t("es.setOff")}
          {!props.admin && ` ${t("set.adminOnly")}`}
        </p>
        {props.admin && !error && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void save(NEW_POLICY)}
          >
            {t("es.setOn")}
          </button>
        )}
      </Setting>
    );
  }
  return (
    <>
      <Setting title={t("es.setTitle")} text={t("es.setText")} wide>
        {props.admin ? (
          <PolicyForm
            key={version}
            policy={policy}
            bundles={bundles}
            onSave={save}
          />
        ) : (
          <p className="hint">
            {t("es.setOnNow")} {t("set.adminOnly")}
          </p>
        )}
      </Setting>
      {countsView}
    </>
  );
}

/** The admin's form; the draft is kept until saved, and the dialog does not lose it. */
function PolicyForm(props: {
  policy: SuggestionPolicy;
  bundles: PolicyBundle[];
  onSave: (p: SuggestionPolicy) => Promise<boolean>;
}): JSX.Element {
  const { t } = useI18n();
  const groupsHint = useId();
  const instructionsHint = useId();
  const [draft, setDraft] = useState<SuggestionPolicy>(props.policy);
  const [groups, setGroups] = useState(props.policy.visible_to_groups.join(", "));
  const complete = (): SuggestionPolicy => ({
    ...draft,
    visible_to_groups: groups
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean),
  });
  const dirty =
    JSON.stringify(complete()) !==
    JSON.stringify({ ...props.policy, visible_to_groups: props.policy.visible_to_groups });
  useSettingsDraft("edge-suggestion-policy", dirty, {
    save: () => props.onSave(complete()),
    discard: () => {
      setDraft(props.policy);
      setGroups(props.policy.visible_to_groups.join(", "));
    },
  });
  const num = (
    key: "list_days" | "quiet_minutes" | "candidates" | "max_per_run_per_bundle" | "max_open_per_section",
    label: string,
  ) => (
    <label className="policy-field">
      <span>{label}</span>
      <input
        type="number"
        className="search-box"
        aria-label={label}
        value={String(draft[key])}
        onChange={(e) => {
          const next = { ...draft };
          next[key] = Number(e.target.value);
          setDraft(next);
        }}
      />
    </label>
  );
  // A bundle stands in one list at most; the «+» offers only the others.
  const listed = new Set(
    [...draft.excluded_bundles, ...draft.within_bundle_only].map((b) => b.bundle_id),
  );
  const free = props.bundles.filter((b) => !listed.has(b.bundle_id));
  const list = (key: "excluded_bundles" | "within_bundle_only", title: string, hint: string) => (
    <BundleList
      title={title}
      hint={hint}
      items={draft[key]}
      free={free}
      onAdd={(b) => setDraft({ ...draft, [key]: [...draft[key], b] })}
      onRemove={(id) => setDraft({ ...draft, [key]: draft[key].filter((b) => b.bundle_id !== id) })}
      testId={key}
    />
  );
  return (
    <div className="policy-form">
      <label className="policy-row">
        <input
          type="checkbox"
          checked={draft.across_bundles}
          onChange={(e) => setDraft({ ...draft, across_bundles: e.target.checked })}
        />
        <span>{t("es.across")}</span>
      </label>
      <label className="policy-row">
        <input
          type="checkbox"
          checked={draft.my_areas}
          onChange={(e) => setDraft({ ...draft, my_areas: e.target.checked })}
        />
        <span>{t("es.myAreas")}</span>
      </label>
      <div className="policy-lists">
        {list("excluded_bundles", t("es.excluded"), t("es.excludedHint"))}
        {list("within_bundle_only", t("es.withinOnly"), t("es.withinOnlyHint"))}
      </div>
      {/* Side by side where there is room, one below the other where not. */}
      <div className="policy-numbers">
        {num("list_days", t("es.listDays"))}
        {num("quiet_minutes", t("es.quiet"))}
        {num("candidates", t("es.candidates"))}
        {num("max_per_run_per_bundle", t("es.maxRun"))}
        {num("max_open_per_section", t("es.maxOpen"))}
      </div>
      <label className="policy-field">
        <span>{t("es.groups")}</span>
        <input
          className="search-box"
          aria-label={t("es.groups")}
          aria-describedby={groupsHint}
          value={groups}
          onChange={(e) => setGroups(e.target.value)}
        />
        <span className="meta" id={groupsHint}>
          {t("es.groupsHint")}
        </span>
      </label>
      <label className="policy-field">
        <span>{t("es.instructions")}</span>
        <textarea
          aria-label={t("es.instructions")}
          aria-describedby={instructionsHint}
          value={draft.instructions}
          rows={4}
          onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
        />
        <span className="meta" id={instructionsHint}>
          {t("es.instructionsHint")}
        </span>
      </label>
    </div>
  );
}

/**
 * One list of bundles (ADR 0087): a line per bundle with «−», below it
 * «+», which offers the bundles in no list yet. Personal areas are never
 * offered: they take part or not together (`my_areas`), and the editor
 * shows no area by its id (ADR 0078, point 9).
 */
function BundleList(props: {
  title: string;
  hint: string;
  items: PolicyBundle[];
  free: PolicyBundle[];
  onAdd: (b: PolicyBundle) => void;
  onRemove: (bundleId: string) => void;
  testId: string;
}): JSX.Element {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  return (
    <fieldset className="policy-list" data-testid={props.testId}>
      <legend>{props.title}</legend>
      <p className="meta">{props.hint}</p>
      {props.items.length === 0 && <p className="meta">{t("es.listEmpty")}</p>}
      <ul>
        {props.items.map((b) => (
          <li key={b.bundle_id}>
            <span>{b.path}</span>
            <button
              type="button"
              className="btn-tiny"
              aria-label={t("es.listRemove", { bundle: b.path })}
              title={t("es.listRemove", { bundle: b.path })}
              onClick={() => props.onRemove(b.bundle_id)}
            >
              −
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <select
          // biome-ignore lint/a11y/noAutofocus: the choice appears on the person's click on «add»; the focus belongs in it.
          autoFocus
          aria-label={t("es.listAdd", { list: props.title })}
          value=""
          onChange={(e) => {
            const b = props.free.find((x) => x.bundle_id === e.target.value);
            if (b) props.onAdd(b);
            setAdding(false);
          }}
          onBlur={() => setAdding(false)}
        >
          <option value="">{t("es.listChoose")}</option>
          {props.free.map((b) => (
            <option key={b.bundle_id} value={b.bundle_id}>
              {b.path}
            </option>
          ))}
        </select>
      ) : (
        <button
          type="button"
          className="btn-tiny"
          disabled={props.free.length === 0}
          aria-label={t("es.listAdd", { list: props.title })}
          title={t("es.listAdd", { list: props.title })}
          onClick={() => setAdding(true)}
        >
          +
        </button>
      )}
    </fieldset>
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the trigger: it counts up after a change, and the terms are read again.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await props.adapter.callTool("list_vocabulary", {});
      if (cancelled || res.isError) return;
      const all =
        (res.structuredContent?.terms as VocabularyTerm[] | undefined) ??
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
  // True only when written: the first save shows the number that becomes
  // overdue and writes nothing.
  const run = async (dryRun: boolean): Promise<boolean> => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await props.adapter.callTool("set_review_intervals", {
        changes,
        ...(dryRun ? { dry_run: true } : {}),
      });
      if (res.isError) {
        setRefusal(serverMessage(res, t("ri.failed")));
        return false;
      }
      if (dryRun) {
        setPreview((res.structuredContent?.overdue_now as number | undefined) ?? 0);
        return false;
      }
      setPreview(null);
      props.onToast?.(t("ri.saved"));
      setVersion((v) => v + 1);
      return true;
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
      <CadenceDraft
        dirty={changes.length > 0}
        // The bar's «Save» goes the same way as the form: first the number
        // of sections that would be overdue at once, then saving.
        save={() => run(preview === null)}
        discard={discard}
      />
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
              {/* Saved through the bar of the dialog: its first «Save» shows
                  how many sections become overdue at once, the second
                  writes. */}
              {preview !== null && (
                <span className="hint" data-testid="interval-preview">
                  {t("ri.overdue", { count: preview })} {t("ri.again", { button: t("set.save") })}
                </span>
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

/**
 * The review intervals' draft for the dialog (useSettingsDraft): a
 * component of its own, because ReviewCadence returns early while it
 * loads, and a hook may not stand after an early return.
 */
function CadenceDraft(props: { dirty: boolean; save: () => Promise<boolean>; discard: () => void }): null {
  useSettingsDraft("review-intervals", props.dirty, { save: props.save, discard: props.discard });
  return null;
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
  const changed = draft !== null && saved !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  useSettingsDraft("accountability", changed && admin, {
    save: () => save(),
    discard: () => setDraft(saved),
  });
  if (!draft || !saved) return <p className="hint">…</p>;
  async function save(): Promise<boolean> {
    if (!draft) return false;
    const res = await props.adapter.callTool("set_accountability", draft);
    if (res.isError) {
      props.onToast(serverMessage(res, t("set.acc.failed")), true);
      return false;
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
    return true;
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
