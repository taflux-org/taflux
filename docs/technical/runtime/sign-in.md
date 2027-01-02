---
type: Runtime View
title: "Sign-in"
description: "How taflux finds out who is asking, for people and for agents, and how quickly a change of groups takes effect."
tags: [runtime, sign-in, oidc, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-26T02:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/server.ts
  - packages/mcp-server/src/auth/oidc.ts
  - packages/mcp-server/src/auth/agent-tokens.ts
  - packages/mcp-server/src/auth/protected-resource.ts
  - packages/mcp-server/src/auth/claims.ts
  - docker/compose/compose.idp.yaml
  - docker/postgres/roles.sh
---

# Sign-in

taflux does not start without knowing who is asking, because every right depends on the
person and her groups. taflux itself manages no accounts and no passwords. This is the task
of an identity provider that the company already has or that runs next to taflux, for
example Keycloak or Rauthy.

An agent never has rights of its own. It always acts on behalf of a person and sees at most
what this person may see.

## Three kinds of sign-in

| Kind | For | How taflux knows the person |
| --- | --- | --- |
| Identity provider (`TAFLUX_AUTH=oidc`) | teams and companies | from the token of the identity provider |
| Single person (`TAFLUX_SINGLE_PERSON_*`) | one person on her own computer, for a demo or a test | from the settings; there is no sign-in page |
| Dev login (`TAFLUX_DEV_LOGIN=1`) | development only | chosen from a list, without a password |

If two of them are set at the same time, or if a value is missing, the server does not start.
Without any sign-in, only a `write-only` endpoint may run.

## People in the editor

1. The person chooses «Sign in». The browser goes to the identity provider (OpenID Connect
   with PKCE). With a link to a section, it goes there by itself: whoever is signed in there
   sees the section without a click.
2. After the sign-in, the browser returns with a code. `taflux-editor` exchanges it for
   tokens and reads the ID, the name and the groups of the person.
3. It stores the session in a separate database, `taflux_auth`, and sets a cookie. This
   database contains no knowledge. The roles of the search databases have no access to it.
   The session lasts 12 hours.
4. Every 10 minutes, `taflux-editor` asks the identity provider for the groups again. If this
   fails, the person counts as signed out. taflux asks again with the next request, so a short
   failure of the identity provider signs nobody out for long.

## Agents

![An agent app is refused, signs the person in at the identity provider and then calls the endpoint with a token](../diagrams/svg/sign-in.svg)

The endpoint checks every token itself:

- The signature belongs to the identity provider in the settings.
- The token was issued for exactly this endpoint. A token for `taflux-local` does not work at
  `taflux-cloud`.
- The token has not expired.

For the second check, the identity provider must write the address of the endpoint into the
token (`aud`). If agents are refused although the sign-in works, this setting is often
missing.

## When a change takes effect

| Change at the identity provider | In the editor | For an agent |
| --- | --- | --- |
| a person joins or leaves a group | after 10 minutes at the latest | with the next token |
| a person is locked | after 10 minutes at the latest | when her token expires |
| a person signs out in the editor | at once | when her token expires, see below |

How long a token is valid is set at the identity provider. 10 minutes are a good value: until
then, a stolen or outdated token still works.

**A token cannot be called back.** The endpoint only checks its signature and its date and asks nobody. So signing
out works differently for an agent: the app gets no new token when the old one expires. Two things must be right:

- The app signed in through the same browser session as the editor.
- The identity provider takes back the refresh tokens when a person signs out. For Rauthy, that is
  `TOKEN_REVOKE_ON_LOGOUT`. It is off by default; the Compose files of taflux switch it on.

Restarting an agent app does not sign it out if it keeps its tokens in a file.

A change of `readers`, `maintainers` or `confirmers` in a bundle does not depend on this. It
is a commit in the knowledge base.

## Decisions

- [ADR 0011](../../adr/0011-anmeldung-beim-idp-agent-im-auftrag.md): sign-in at the identity provider; an agent acts on behalf of a person
- [ADR 0012](../../adr/0012-agenten-tokens-des-idp-direkt-pruefen.md): the endpoint checks tokens itself
- [ADR 0016](../../adr/0016-einzelperson-ohne-idp.md): one person without an identity provider
- [ADR 0051](../../adr/0051-immer-eine-bekannte-person.md): always a known person

## See also

- [Sign in with two servers](../guides/sign-in-with-two-servers.md)
- [HTTP](../interfaces/http.md): addresses and encryption
- [mcp-server](../building-blocks/mcp-server.md): the checks after the sign-in
- [Settings of the services (.env)](../deployment/settings.md)
- [Permissions](../crosscutting/permissions.md)
- [Connect an identity provider](../guides/connect-an-identity-provider.md)
