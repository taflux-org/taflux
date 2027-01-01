import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { makeI18n } from "./lib/i18n.js";
import { connectEditorClient } from "./lib/mcp-client.js";
import { loadLocale } from "./lib/preferences.js";
import { beforeStart, readSignIn } from "./lib/sign-in.js";
import { DevLogin } from "./panels/DevLogin.js";
import { IdpLogin } from "./panels/IdpLogin.js";
import "./styles.css";

async function boot(): Promise<void> {
  // biome-ignore lint/style/noNonNullAssertion: index.html holds the element #root.
  const root = createRoot(document.getElementById("root")!);
  // Sign-in first (ADR 0011): with Dev-Login on and nobody signed in, the
  // list of persons; with an identity provider, its sign-in button, or
  // straight there with a link to a section; without sign-in the editor
  // starts as before.
  const signIn = await readSignIn();
  const next = await beforeStart(signIn);
  if (next) {
    window.location.assign(next);
    return;
  }
  if (signIn.mode === "oidc" && !signIn.person) {
    const { t } = makeI18n(loadLocale() ?? "de-CH");
    root.render(
      <React.StrictMode>
        <IdpLogin t={t} />
      </React.StrictMode>,
    );
    return;
  }
  if (signIn.mode === "dev" && !signIn.person) {
    const { t } = makeI18n(loadLocale() ?? "de-CH");
    root.render(
      <React.StrictMode>
        <DevLogin t={t} onSignedIn={() => window.location.reload()} />
      </React.StrictMode>,
    );
    return;
  }
  try {
    const { callTool } = await connectEditorClient("/mcp");
    root.render(
      <React.StrictMode>
        <App adapter={{ callTool }} {...(signIn.mode !== "none" && signIn.person ? { person: signIn.person } : {})} />
      </React.StrictMode>,
    );
  } catch (err) {
    // Rendered before the app and its provider exist, so it reads the stored
    // language itself, with the app's default.
    const { t, tx } = makeI18n(loadLocale() ?? "de-CH");
    root.render(
      <div className="empty">
        {t("boot.unreachable")}
        <br />
        {tx("boot.start", {
          command: { kbd: "TAFLUX_TRANSPORT=http TAFLUX_ACTOR=human" },
        })}
      </div>,
    );
    console.error(err);
  }
}

void boot();
