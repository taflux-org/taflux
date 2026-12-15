import { useEffect, useState, type JSX } from "react";

import type { Key } from "../lib/i18n-keys.generated.js";
import { devPeople, devSignIn, type SignedInPerson } from "../lib/sign-in.js";

/**
 * The Dev-Login page (ADR 0011, point 10): pick a person from the list the
 * server reads (`TAFLUX_DEV_PEOPLE`). Only shown when the backend runs with
 * `TAFLUX_DEV_LOGIN=1`; with a real identity provider there is no such list.
 *
 * Rendered before the app and its i18n provider exist, so it takes `t` from
 * the caller (main.tsx), like the boot message.
 */
export function DevLogin(props: {
  t: (key: Key) => string;
  onSignedIn: () => void;
}): JSX.Element {
  const { t } = props;
  const [people, setPeople] = useState<SignedInPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    devPeople().then(setPeople, () => setFailed(true));
  }, []);

  return (
    <main className="devlogin">
      <h1>
        taflux<i>.</i>
      </h1>
      <p className="devlogin-note">{t("signin.dev.note")}</p>
      <h2>{t("signin.dev.title")}</h2>
      {failed && <p className="empty">{t("signin.dev.unavailable")}</p>}
      {people && (
        <ul className="devlogin-people">
          {people.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setBusy(p.id);
                  devSignIn(p.id).then(props.onSignedIn, () => {
                    setBusy(null);
                    setFailed(true);
                  });
                }}
              >
                <b>{p.name}</b>
                <span className="devlogin-groups">{p.groups.join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
