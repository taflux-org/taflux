export const LOCALES_DIR: string;
export const OUTPUT: string;
export const SOURCE_LOCALE: string;

export interface LocaleCheck {
  locales: string[];
  source: {
    shapes: Map<string, { plural: boolean; params: Set<string> }>;
  };
  problems: string[];
}

export function checkLocales(dir?: string): LocaleCheck;
export function render(source: LocaleCheck["source"]): string;
