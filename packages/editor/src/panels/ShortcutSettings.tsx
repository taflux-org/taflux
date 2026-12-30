import { type JSX, useState } from "react";
import { useI18n } from "../lib/i18n.js";
import {
  isEditorCode,
  isMac,
  type ShortcutAction,
  saveShortcut,
  shortcutLabel,
  shortcutOf,
  shortcutProblem,
  useShortcuts,
} from "../lib/shortcuts.js";

/**
 * «Settings → Keyboard shortcuts»: one field per action that takes the keys
 * as they are pressed. A key that cannot work is refused with its reason and
 * the old one stays.
 */
export function ShortcutSettings(): JSX.Element {
  const { t } = useI18n();
  const now = useShortcuts();
  const [refusal, setRefusal] = useState<{ action: ShortcutAction; text: string } | null>(null);

  const onKey = (action: ShortcutAction, e: React.KeyboardEvent<HTMLInputElement>): void => {
    // Tab and Escape keep their meaning, or the keyboard could not leave.
    if (e.key === "Tab" || e.key === "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    const next = shortcutOf(e.nativeEvent);
    if (!next) return;
    const problem = shortcutProblem(action, next);
    if (problem) {
      const text =
        problem === "needsModifier"
          ? t("sc.needsModifier", { mod: isMac() ? "⌘" : "Ctrl" })
          : problem === "taken"
            ? t("sc.taken", { key: shortcutLabel(next) })
            : t("sc.browser", { key: shortcutLabel(next) });
      setRefusal({ action, text });
      return;
    }
    setRefusal(null);
    saveShortcut(action, next);
  };

  return (
    <div className="shortcuts">
      <p className="hint">{t("sc.press")}</p>
      {(["explorer", "search"] as const).map((action) => (
        <div key={action} className="shortcut-row">
          <label htmlFor={`sc-${action}`}>{t(`sc.${action}`)}</label>
          <input
            id={`sc-${action}`}
            className="search-box"
            value={shortcutLabel(now[action])}
            // Pressed, not typed: the field shows what was pressed.
            onChange={() => {}}
            onKeyDown={(e) => onKey(action, e)}
          />
          <button
            type="button"
            className="btn-tiny"
            onClick={() => {
              setRefusal(null);
              saveShortcut(action, null);
            }}
          >
            {t("sc.reset")}
          </button>
          {refusal?.action === action && (
            <p className="meta warn" role="alert">
              {refusal.text}
            </p>
          )}
        </div>
      ))}
      {isEditorCode(now.explorer) && <p className="hint">{t("sc.editor", { key: shortcutLabel(now.explorer) })}</p>}
    </div>
  );
}
