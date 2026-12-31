---
type: Guide
title: "Connect an agent app safely"
description: "What to set up in the app of an agent, so that closed knowledge does not leave the company through it."
tags: [guide, agents, confidentiality, security]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-27T08:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/http.ts
  - packages/mcp-server/src/delivery.ts
  - packages/mcp-server/src/tool-registry.ts
---

# Connect an agent app safely

**Goal:** People can work with taflux in their agent app, and nobody can connect a cloud model to the closed
knowledge by mistake.

taflux decides what an [endpoint](../glossary/endpoint.md) delivers. It does not know which model reads the
answer and where the app sends it afterwards. **This part of the protection is set up in the app.**

## 1. Choose the endpoint by the model

| Model of the app | Endpoint | Address in Docker Compose |
| --- | --- | --- |
| trusted with everything | `taflux-local` | `http://localhost:8849/mcp` |
| any other | `taflux-cloud` | `http://localhost:8850/mcp` |

The app signs the person in at the [identity provider](connect-an-identity-provider.md).

If one app reaches both endpoints, the protection is only as good as the weaker one.

## 2. Make model and endpoint inseparable

Whoever can choose the model and the endpoint freely can connect a cloud model to `taflux-local`. Therefore:

- **Prepare fixed profiles** that contain a model and its endpoint. People choose a profile, nothing else.
- **Nobody can change a profile** or see its settings, except the people who run the app.
- **Switch off** the free choice of the model, own presets, and adding a taflux endpoint to a chat.
- **Only a few people may create new profiles.**

In LibreChat, for example, the settings `modelSpecs.enforce`, `interface.modelSelect`, `interface.presets`,
`interface.parameters` and `chatMenu` control this. Check the names in the documentation of your version.

## 3. Close the ways out

An agent that has read closed knowledge must not be able to pass it on. This applies to every profile with
`taflux-local`:

| Way out | What to do |
| --- | --- |
| Web search, opening web pages | Switch off. |
| Running code | Allowed only without access to the network, except to taflux. |
| Agents that call other agents | Only within the same profile, or switch off. |
| Memory across conversations | Switch off, unless it belongs to one profile only. |

**Why no web search, even if nobody copies a text?** The agent reads a secret section and then searches the
web for something it has concluded from it. The secret is now in the log of the search provider. The query
itself is the leak.

A web page can also contain hidden instructions. If the agent has closed knowledge in the same conversation,
such a page can make it pass this knowledge on.

**How people work with both:** they research with the cloud profile and let the agent write down the result as
a note. After a person has released it from [quarantine](../runtime/quarantine.md), the agent with the trusted
model can use it. Tell people this in the instructions of the profile. Otherwise, the missing web search looks
like an error.

## 4. For high demands: two separate installations of the app

The settings above can be changed by mistake. Two installations cannot reach each other: one only with the
trusted model and `taflux-local`, without internet; the other one only with the cloud model and
`taflux-cloud`.

Conversations and uploaded files also contain knowledge. Let them expire after some time without activity, and
leave them out of the backup. Otherwise, the backup keeps them.

## 5. If you develop the app yourself

### Ask before the first request

`POST /classify` at `taflux-local` says which [trust space](../glossary/trust-space.md) suits a text. The app
can then suggest the right profile before the text goes to a model. If the call fails, assume the most closed
trust space.

This only catches mistakes. It sees the first text, not what the agent does later. See
[HTTP](../interfaces/http.md#classify).

### Show what is missing

A model often does not mention that an answer may be incomplete. Therefore show it yourself. Every search
returns these fields in `structuredContent`:

| Field | Meaning |
| --- | --- |
| `omissions_checked` | whether taflux could count at all; `false` does **not** mean that nothing is missing |
| `possible_omissions` | something may be missing that this agent does not get |
| `potential_omissions` | how many confidential sections, as an estimate |
| `unconfirmed_omissions` | how many sections that are not too confidential, but that no person has confirmed yet, as an estimate |
| `trust_omissions` | how many unconfirmed sections were left out with `mode: strict` |

Each hit can also have `precedence_not_here`: the rule has an exception (`has_exception`) or an open contradiction
(`contradicts`) that this endpoint does not have, with the number of each. If the field is empty, there may be one. Show it
next to the rule: **without it, a rule looks complete that is not.** The sections of `read_sections` have the same
field.

`read_sections` also names what is missing from its answer: `left_out` did not fit, `not_found` is not at this endpoint.

Which of the first four fields and whether `precedence_not_here` appear depends on the
[disclosure level](../glossary/disclosure-level.md).

**Never add `trust_omissions` to the other numbers.** Someone could repeat the search without `strict` and work out the
confidential number from the difference.

## Check

Test these points with a harmless section that is classified `secret`:

1. The agent with the trusted model finds it.
2. The agent with the cloud model does not find it.
3. A normal user cannot connect the cloud model to `taflux-local`.
4. The agent with the trusted model cannot open a web page.

**Prepare for the case that something still goes wrong:** taflux can [record encrypted](record-what-agents-receive.md)
which sections agents received. Without it, nobody can say after an incident what went out.

## See also

- [Confidentiality](../crosscutting/confidentiality.md): where the protection of taflux ends
- [Record what agents receive](record-what-agents-receive.md)
- [Connect an identity provider](connect-an-identity-provider.md)
- [MCP tools](../interfaces/mcp-tools.md)
- [Disclosure level](../glossary/disclosure-level.md)
- [A team, several models](../ux/usage-contexts/team-several-models.md)
