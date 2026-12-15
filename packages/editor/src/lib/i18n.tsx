import {
  createContext,
  createElement,
  Fragment,
  useContext,
  useMemo,
  type ReactNode,
  type JSX,
} from "react";
import en from "../locales/en-US.json";
import de from "../locales/de-CH.json";
import it from "../locales/it-CH.json";
import fr from "../locales/fr-CH.json";
import type { Key, ParamMap } from "./i18n-keys.generated.js";
import type { ToolResult } from "./adapter.js";

export type { Key } from "./i18n-keys.generated.js";

/**
 * The interface language. Rules from «Konzept 18»:
 *
 *  1. **Stored values are canonical English.** Axis values (`internal`,
 *     `superseded`, `human_on_doubt` …) are data and pass unchanged into the
 *     sidecar, the export and every audit line. Translations are display-only;
 *     nothing in this module is ever sent to a tool.
 *  2. **`kind` is never translated.** It is a term curated by the customer.
 *  3. **Section content is never translated.**
 *  4. **The query language accepts every language** and normalises to the
 *     canonical form (`lib/query.ts`); suggestions use the chosen locale.
 *  5. **The canonical form is one switch away** (`showCanonical`).
 *
 * The context default is `en-US`: it only applies without a provider (panel
 * tests, hosts mounting a single panel), where English matches the tool
 * vocabulary. The app itself defaults to `de-CH` (see `App.tsx`).
 */

export type Locale = "de-CH" | "en-US" | "it-CH" | "fr-CH";
export const LOCALES: readonly Locale[] = ["de-CH", "en-US", "it-CH", "fr-CH"];

/**
 * Each language named in itself, so that someone who cannot read the current
 * language still finds their own.
 */
export const LOCALE_NAMES: Record<Locale, string> = {
  "de-CH": "Deutsch (Schweiz)",
  "en-US": "English (United States)",
  "it-CH": "Italiano (Svizzera)",
  "fr-CH": "Français (Suisse)",
};

/**
 * Order of the header's language menu: the national languages, then English.
 */
export const SWITCH_ORDER: readonly Locale[] = [
  "de-CH",
  "it-CH",
  "fr-CH",
  "en-US",
];

export function nextLocale(locale: Locale): Locale {
  const i = SWITCH_ORDER.indexOf(locale);
  // biome-ignore lint/style/noNonNullAssertion: the remainder keeps the index within SWITCH_ORDER.
  return SWITCH_ORDER[(i + 1) % SWITCH_ORDER.length]!;
}

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

/**
 * A text is a string with named `{placeholders}`, or plural forms chosen by
 * `Intl.PluralRules` over the `count` parameter. The files are checked against
 * `en-US.json` by `scripts/gen-i18n-types.mjs`, which also writes `Key` and
 * `ParamMap`; there is deliberately no logic beyond that in a text.
 */
type PluralForms = { [C in Intl.LDMLPluralRule]?: string } & { other: string };
type Entry = string | PluralForms;
type Dict = Record<Key, Entry>;

const DICTS = {
  "en-US": en,
  "de-CH": de,
  "it-CH": it,
  "fr-CH": fr,
} satisfies Record<Locale, Dict>;

type Params = Record<string, string | number>;
type TArgs<K extends Key> = K extends keyof ParamMap
  ? [params: ParamMap[K]]
  : [];

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;

function interpolate(text: string, params: Params | undefined): string {
  if (!params) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/**
 * The inline markup `tx` may put around a placeholder value. Markup lives in
 * the code, never in the locale files: a translator cannot add a link or an
 * element, and React escapes whatever text the files hold. `pre` is left out
 * on purpose: it is a block and cannot sit inside a sentence (`<p>`).
 */
export const MARKUP = ["strong", "em", "code", "kbd", "mark"] as const;
export type Markup = (typeof MARKUP)[number];

/** A placeholder value for `tx`: text, or text inside exactly one element. */
export type RichValue =
  | string
  | number
  | {
      [T in Markup]: { [P in T]: string } & {
        [O in Exclude<Markup, T>]?: never;
      };
    }[Markup];

type RichArgs<K extends Key> = K extends keyof ParamMap
  ? [
      params: {
        [P in keyof ParamMap[K]]: ParamMap[K][P] extends number
          ? number
          : RichValue;
      },
    ]
  : [];

function richNode(value: RichValue, key: number): ReactNode {
  if (typeof value !== "object" || value === null) return String(value);
  const tags = Object.keys(value);
  const tag = tags[0];
  // Fail closed: anything but exactly one listed element is refused rather
  // than rendered, so a cast cannot smuggle in a link or a script.
  // biome-ignore lint/style/noNonNullAssertion: includes() is reached only if tags.length === 1, so tag is its one key.
  if (tags.length !== 1 || !(MARKUP as readonly string[]).includes(tag!)) {
    throw new Error(`tx: markup must be one of ${MARKUP.join(", ")}`);
  }
  return createElement(
    // biome-ignore lint/style/noNonNullAssertion: past the fail-closed check above, tags holds exactly one key: tag.
    tag!,
    { key },
    // biome-ignore lint/style/noNonNullAssertion: past the fail-closed check above, tags holds exactly one key: tag.
    String((value as unknown as Record<string, string>)[tag!]),
  );
}

function interpolateRich(
  text: string,
  params: Record<string, RichValue> | undefined,
): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    // biome-ignore lint/style/noNonNullAssertion: group 1 of PLACEHOLDER is not optional, so a match has it.
    const name = m[1]!;
    if (!params || !(name in params)) continue;
    parts.push(text.slice(last, m.index));
    // biome-ignore lint/style/noNonNullAssertion: checked `name in params` just above.
    parts.push(richNode(params[name]!, parts.length));
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return createElement(Fragment, null, ...parts);
}

/**
 * Display forms of the canonical axis values, per locale. `kind` is
 * deliberately absent. `en-US` is empty because English shows the canonical
 * form itself; a locale without an entry for a value falls back to it too.
 */
const VALUE_LABEL: Record<Locale, Record<string, string>> = {
  "en-US": {},
  "de-CH": {
    public: "öffentlich",
    internal: "intern",
    confidential: "vertraulich",
    secret: "geheim",
    current: "aktuell",
    superseded: "abgelöst",
    retired: "stillgelegt",
    binding: "verbindlich",
    recommended: "empfohlen",
    informational: "informativ",
    human_only: "nur_mensch",
    human_on_doubt: "mensch_im_zweifel",
    ai_curated: "ki_gepflegt",
    unconfirmed: "nicht_bestätigt",
    confirmed: "bestätigt",
    confirmed_other_text: "bestätigt_andere_fassung",
    asked: "agent_fragt",
    never: "nie_geprüft",
    outdated: "andere_fassung",
    stale: "vor_stichtag",
    withdrawn: "zurückgezogen",
    contradiction: "widerspruch",
  },
  "it-CH": {
    public: "pubblico",
    internal: "interno",
    confidential: "confidenziale",
    secret: "segreto",
    current: "attuale",
    superseded: "sostituito",
    retired: "dismesso",
    binding: "vincolante",
    recommended: "raccomandato",
    informational: "informativo",
    human_only: "solo_umano",
    human_on_doubt: "umano_se_dubbio",
    ai_curated: "gestito_ia",
    unconfirmed: "non_confermato",
    confirmed: "confermato",
    confirmed_other_text: "confermato_altra_versione",
    asked: "agente_chiede",
    never: "mai_verificato",
    outdated: "altra_versione",
    stale: "prima_del_riferimento",
    withdrawn: "ritirato",
    contradiction: "contraddizione",
  },
  "fr-CH": {
    public: "public",
    internal: "interne",
    confidential: "confidentiel",
    secret: "secret",
    current: "actuel",
    superseded: "remplacé",
    retired: "désaffecté",
    binding: "contraignant",
    recommended: "recommandé",
    informational: "informatif",
    human_only: "humain_seul",
    human_on_doubt: "humain_si_doute",
    ai_curated: "géré_ia",
    unconfirmed: "non_confirmé",
    confirmed: "confirmé",
    confirmed_other_text: "confirmé_autre_version",
    asked: "agent_demande",
    never: "jamais_vérifié",
    outdated: "autre_version",
    stale: "avant_la_référence",
    withdrawn: "retiré",
    contradiction: "contradiction",
  },
};

/** How the own area (`@mine`, ADR 0078) is written in the search field. */
const MY_AREA_LABEL: Record<Locale, string> = {
  "en-US": "@mine",
  "de-CH": "@privat",
  "fr-CH": "@prive",
  "it-CH": "@privato",
};

/** Display forms of the canonical query keys, per locale; see `VALUE_LABEL`. */
const KEY_LABEL: Record<Locale, Record<string, string>> = {
  "en-US": {},
  "de-CH": {
    kind: "art",
    classification: "klassifizierung",
    validity: "gültigkeit",
    bindingness: "verbindlichkeit",
    maintenance: "pflege",
    reviewed: "geprüft",
    folder: "ordner",
    confirmed: "bestätigt",
    reason: "prüfgrund",
    arrived: "eingegangen",
  },
  "it-CH": {
    kind: "tipo",
    classification: "classificazione",
    validity: "validità",
    bindingness: "vincolo",
    maintenance: "gestione",
    reviewed: "verificato",
    folder: "cartella",
    confirmed: "confermato",
    reason: "motivo",
    arrived: "arrivato",
  },
  "fr-CH": {
    kind: "type",
    classification: "classification",
    validity: "validité",
    bindingness: "contrainte",
    maintenance: "gestion",
    reviewed: "vérifié",
    folder: "dossier",
    confirmed: "confirmé",
    reason: "motif",
    arrived: "arrivé",
  },
};

/**
 * Display names for the kind of a vocabulary entry (type / tag / relation).
 * Only the label is translated; the value sent to a tool stays `type`, `tag`
 * or `relation`. English uses "Type" rather than the data-model word "kind".
 */
const KIND_LABEL: Record<
  Locale,
  Record<string, [one: string, many: string]>
> = {
  "en-US": {
    type: ["Type", "Types"],
    tag: ["Tag", "Tags"],
    relation: ["Relation", "Relations"],
  },
  "de-CH": {
    type: ["Typ", "Typen"],
    tag: ["Tag", "Tags"],
    relation: ["Relation", "Relationen"],
  },
  "it-CH": {
    type: ["Tipo", "Tipi"],
    tag: ["Tag", "Tag"],
    relation: ["Relazione", "Relazioni"],
  },
  "fr-CH": {
    type: ["Type", "Types"],
    tag: ["Tag", "Tags"],
    relation: ["Relation", "Relations"],
  },
};

/** Axis labels as the section shows them (upper-case in the stylesheet). */
const AXIS_LABEL: Record<Locale, Record<string, string>> = {
  "en-US": {
    kind: "Kind",
    classification: "Classification",
    validity: "Validity",
    bindingness: "Bindingness",
    maintenance: "Maintenance",
    reviewed: "Reviewed",
    lastReviewed: "Last reviewed",
    never: "never",
  },
  "de-CH": {
    kind: "Art",
    classification: "Klassifizierung",
    validity: "Gültigkeit",
    bindingness: "Verbindlichkeit",
    maintenance: "Pflege",
    reviewed: "Geprüft",
    lastReviewed: "Zuletzt geprüft",
    never: "nie",
  },
  "it-CH": {
    kind: "Tipo",
    classification: "Classificazione",
    validity: "Validità",
    bindingness: "Vincolo",
    maintenance: "Gestione",
    reviewed: "Verificato",
    lastReviewed: "Ultima verifica",
    never: "mai",
  },
  "fr-CH": {
    kind: "Type",
    classification: "Classification",
    validity: "Validité",
    bindingness: "Contrainte",
    maintenance: "Gestion",
    reviewed: "Vérifié",
    lastReviewed: "Dernière vérification",
    never: "jamais",
  },
};

/**
 * Spellings accepted for a display form besides the form itself: without
 * diacritics (`gultigkeit`, `verite`), and for German also with the ASCII
 * umlauts that were accepted before other languages existed (`gueltigkeit`).
 * People type these, so every spelling of every locale is accepted in every
 * locale; the query normalises to the canonical English form (`lib/query.ts`).
 */
function spellings(word: string): string[] {
  const lower = word.toLowerCase();
  const bare = lower.normalize("NFD").replace(/\p{M}/gu, "");
  const umlaut = lower
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue");
  return [...new Set([lower, bare, umlaut])];
}

export interface AliasTable {
  aliases: Record<string, string>;
  /** Spellings that would mean two different canonical forms. */
  collisions: string[];
}

/**
 * Collects the aliases of all locales. A spelling that points at two
 * canonical forms, or that is itself another canonical form, is reported
 * rather than resolved: whichever won would silently turn a typed filter into
 * a different one. The test on `collisions` keeps that from shipping.
 */
export function buildAliases(
  tables: Record<string, Record<string, string | readonly string[]>>,
): AliasTable {
  const aliases: Record<string, string> = {};
  const collisions: string[] = [];
  const canonical = new Set(
    Object.values(tables).flatMap((table) => Object.keys(table)),
  );
  for (const [locale, table] of Object.entries(tables)) {
    for (const [target, displays] of Object.entries(table)) {
      const words = typeof displays === "string" ? [displays] : displays;
      for (const spelling of words.flatMap(spellings)) {
        const known = aliases[spelling];
        if (known !== undefined && known !== target) {
          collisions.push(`${spelling} (${locale}): ${known} or ${target}`);
        } else if (canonical.has(spelling) && spelling !== target) {
          collisions.push(
            `${spelling} (${locale}): canonical ${spelling} or ${target}`,
          );
        } else {
          aliases[spelling] = target;
        }
      }
    }
  }
  return { aliases, collisions };
}

/**
 * Spellings of a query key besides its display forms. The classification key
 * was shown as `visibility` / `sichtbarkeit` until it took the name of the
 * field it filters; saved searches and habit still use those. `klasse` spares
 * typing the long German word.
 */
const KEY_EXTRA_ALIASES: Record<string, readonly string[]> = {
  classification: ["visibility", "sichtbarkeit", "klasse"],
};

export const KEY_ALIASES = buildAliases({
  ...KEY_LABEL,
  extra: KEY_EXTRA_ALIASES,
});
/**
 * Earlier display forms still accepted in a query, because saved searches
 * may use them: «offen» / «aperto» / «ouvert» for `unconfirmed`.
 */
const VALUE_EXTRA_ALIASES: Record<string, readonly string[]> = {
  unconfirmed: ["offen", "aperto", "ouvert"],
  // «Maschine» for «Agent» (glossar-de-en.md, I-20).
  asked: ["maschine_fragt", "macchina_chiede", "machine_demande"],
  // «expired» in Italian and French for `stale` (glossar-de-en.md, I-15).
  stale: ["scaduto", "périmé"],
};

export const VALUE_ALIASES = buildAliases({
  ...VALUE_LABEL,
  extra: VALUE_EXTRA_ALIASES,
});
export const KEY_ALIAS: Record<string, string> = KEY_ALIASES.aliases;
export const VALUE_ALIAS: Record<string, string> = VALUE_ALIASES.aliases;

export interface I18n {
  locale: Locale;
  showCanonical: boolean;
  t: <K extends Key>(key: K, ...params: TArgs<K>) => string;
  /**
   * `t` for text that needs inline markup around a placeholder value, such as
   * a command in `<code>`. Returns React content instead of a string.
   */
  tx: <K extends Key>(key: K, ...params: RichArgs<K>) => ReactNode;
  /**
   * The message of a failed tool call in the interface language: the
   * translation of its `reason` where there is one, else the server's English
   * message, else `fallback`.
   */
  serverMessage: (res: ToolResult, fallback: string) => string;
  /** Display form of a canonical value. `kind` and folders pass through. */
  valueLabel: (key: string, value: string | undefined) => string;
  /** Display form of a canonical query key. */
  keyLabel: (key: string) => string;
  /** Axis label for the section's axis column. */
  axisLabel: (axis: string) => string;
  /** Display name of a vocabulary sort (type / tag / relation), one or many. */
  kindLabel: (kind: string, many?: boolean) => string;
  /** A date as the locale writes it; `null` reads as "never". */
  formatDate: (iso: string | null | undefined) => string;
}

export function makeI18n(locale: Locale, showCanonical = false): I18n {
  const dict: Dict = DICTS[locale];
  const plural = new Intl.PluralRules(locale);
  const template = (key: Key, params?: Record<string, unknown>): string => {
    const entry: Entry = dict[key];
    if (typeof entry === "string") return entry;
    return entry[plural.select(Number(params?.count))] ?? entry.other;
  };
  const values = showCanonical ? undefined : VALUE_LABEL[locale];
  const keys = showCanonical ? undefined : KEY_LABEL[locale];
  const pretty = (v: string): string => v.replace(/_/g, " ");
  const kindLabelOf = (kind: string): string =>
    KIND_LABEL[locale][kind]?.[0] ?? kind;
  return {
    locale,
    showCanonical,
    t: ((key: Key, params?: Params) =>
      interpolate(template(key, params), params)) as I18n["t"],
    tx: ((key: Key, params?: Record<string, RichValue>) =>
      interpolateRich(template(key, params), params)) as I18n["tx"],
    serverMessage: (res, fallback) => {
      const error = res.structuredContent?.error as
        { reason?: string; params?: Params; message?: string } | undefined;
      const key = error?.reason ? `srv.${error.reason}` : undefined;
      // An identifier this build has no text for (a newer server) falls back
      // to the English message rather than showing nothing.
      if (key && key in dict) {
        // Values the server sends raw are shown as the interface shows them
        // elsewhere: axis values (`…Value`) and the vocabulary sort (`kind`).
        const params = Object.fromEntries(
          // biome-ignore lint/style/noNonNullAssertion: key is set only if error has a reason (above), and this runs only with key.
          Object.entries(error!.params ?? {}).map(([name, v]) => [
            name,
            name.endsWith("Value")
              ? (values?.[String(v)] ?? pretty(String(v)))
              : name === "kind"
                ? kindLabelOf(String(v))
                : v,
          ]),
        );
        return interpolate(template(key as Key, params), params);
      }
      return error?.message ?? res.content[0]?.text ?? fallback;
    },
    valueLabel: (key, value) => {
      if (value === undefined || value === "") return "";
      // `@mine` is MY_AREA in query.ts (which imports from here).
      if (key === "folder" && value === "@mine") return MY_AREA_LABEL[locale];
      if (key === "kind" || key === "folder") return value;
      // The aliases are query spellings («nur_mensch»); on screen they read
      // as words («nur mensch»), as the untranslated fallback already did.
      const translated = values?.[value];
      return pretty(translated ?? value);
    },
    keyLabel: (key) => keys?.[key] ?? key,
    axisLabel: (axis) => AXIS_LABEL[locale][axis] ?? axis,
    kindLabel: (kind, many = false) => {
      const pair = KIND_LABEL[locale][kind];
      return pair ? pair[many ? 1 : 0] : kind;
    },
    formatDate: (iso) => {
      // biome-ignore lint/style/noNonNullAssertion: every locale of AXIS_LABEL has the key never.
      if (!iso) return AXIS_LABEL[locale].never!;
      const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
      return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale);
    },
  };
}

const I18nContext = createContext<I18n>(makeI18n("en-US"));

export function I18nProvider(props: {
  locale: Locale;
  showCanonical?: boolean;
  children: ReactNode;
}): JSX.Element {
  const value = useMemo(
    () => makeI18n(props.locale, props.showCanonical ?? false),
    [props.locale, props.showCanonical],
  );
  return (
    <I18nContext.Provider value={value}>{props.children}</I18nContext.Provider>
  );
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
