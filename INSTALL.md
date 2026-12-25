# taflux — Installation

> [!CAUTION]
> **WARNING: taflux does not encrypt its connections itself.**
>
> As delivered, taflux speaks HTTP without encryption. This is only safe as
> long as all ports are bound to `127.0.0.1`, so that nobody can reach them
> from another computer.
>
> **As soon as other computers need access, HTTPS is required**, also inside
> the company network. Otherwise, someone in the network can read secret
> texts and tokens, and use them to sign in as another person.
>
> **Whoever runs taflux is responsible for this.** taflux does not check it
> everywhere: if, for example, `TAFLUX_INBOX_REMOVE_…` contains an `http://`
> address of another computer, the token is sent without encryption and
> without a warning.
>
> What HTTPS needs:
> [HTTP, «Encryption»](docs/technical/interfaces/http.md#encryption).

## Which way is the right one?

| You want to | Read |
| --- | --- |
| **try out** taflux or show it to someone | [`docs/getting-started-demo/`](docs/getting-started-demo/README.md) (German) |
| **develop** taflux: build it, start the servers by hand | [Set up taflux for development](docs/technical/guides/development-setup.md) |
| **run** taflux with Docker Compose | [Run taflux with Docker Compose](docs/technical/guides/run-with-docker-compose.md) |
| let people **sign in** with their company account | [Connect an identity provider](docs/technical/guides/connect-an-identity-provider.md) |
| **test** a change | [Run the tests](docs/technical/guides/run-tests.md) |

## The shortest way to a running editor

You need Node.js 26, pnpm and Docker. Run this in the folder of the project:

```bash
pnpm install && pnpm build
docker compose -f compose.dev.yaml up -d --wait
```

Then follow the [guide](docs/technical/guides/development-setup.md#3-create-a-knowledge-base) from step 3 on: it
creates a demo knowledge base and starts the server and the editor.

## Where the former sections are

This file used to contain everything in German. Older documents, such as the ADRs, still refer to these
sections:

| Former section | Now |
| --- | --- |
| Zwei Verzeichnisse · Projekt auspacken und bauen · Starten · Editor | [Set up taflux for development](docs/technical/guides/development-setup.md) |
| Wissensbasis vorbereiten (Git, hooks, `index.lock`) | [The write path](docs/technical/runtime/write-path.md#git-settings-in-the-knowledge-base) and [the guide](docs/technical/guides/development-setup.md#if-something-does-not-work) |
| Wo der Suchindex liegt | [Index service](docs/technical/building-blocks/index-service.md); values: [Settings](docs/technical/deployment/settings.md#values-without-docker-compose) |
| Wohin die Zeit eines Aufrufs geht | [Settings](docs/technical/deployment/settings.md#values-without-docker-compose) |
| Wer darf was · Rollen je Bundle · Betriebsregel | [Permissions](docs/technical/crosscutting/permissions.md) |
| Eine Person allein · Ein System-User für den Agenten · Dev-Login | [Set up taflux for development](docs/technical/guides/development-setup.md#variations) |
| Anmelden über einen Identity Provider · Agenten-Endpunkt mit Tokens des IdP | [Connect an identity provider](docs/technical/guides/connect-an-identity-provider.md) |
| Wer in git und im Protokoll steht | [Audit log](docs/technical/crosscutting/audit-log.md) |
| Vertrauensräume | [Trust space](docs/technical/glossary/trust-space.md) and [Settings in the knowledge base](docs/technical/interfaces/settings-files.md) |
| Endpunkt-Profile | [mcp-server](docs/technical/building-blocks/mcp-server.md) and [MCP tools](docs/technical/interfaces/mcp-tools.md) |
| classify | [HTTP](docs/technical/interfaces/http.md#classify) |
| Wirkungstest | [Quality](docs/technical/quality/quality.md) and [Run the tests](docs/technical/guides/run-tests.md) |
