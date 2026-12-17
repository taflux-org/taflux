import { type JSX, useState } from "react";

import type { Key } from "../lib/i18n-keys.generated.js";
import { idpSignIn } from "../lib/sign-in.js";

/**
 * The sign-in page with an identity provider (ADR 0011; docs/graveyard/entwurf/anmeldung.md,
 * Block 5): one button. A click sends the browser to the IdP (Keycloak,
 * Rauthy, the customer's own); after signing in there it comes back to the
 * editor, signed in.
 *
 * Rendered before the app and its i18n provider exist, so it takes `t` from
 * the caller (main.tsx), like the Dev-Login page.
 */
export function IdpLogin(props: {
  t: (key: Key) => string;
  /** Where the browser goes; replaced in tests. */
  go?: (url: string) => void;
}): JSX.Element {
  const { t } = props;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const go = props.go ?? ((url: string) => window.location.assign(url));

  return (
    <main className="devlogin">
      <h1>
        taflux<i>.</i>
      </h1>
      <h2>{t("signin.idp.title")}</h2>
      <p className="devlogin-note">{t("signin.idp.note")}</p>
      {failed && <p className="empty">{t("signin.idp.failed")}</p>}
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setFailed(false);
          idpSignIn().then(go, () => {
            setBusy(false);
            setFailed(true);
          });
        }}
      >
        {t("signin.idp.button")}
      </button>
    </main>
  );
}
