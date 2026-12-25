---
type: Persona
title: "Personas"
description: "Six people who use or run taflux: what they do, what they need, and what makes their work harder."
tags: [ux, personas, roles]
status: draft
generated: { by: "claude/opus-5.6", at: "2026-12-25T23:00:00Z" }
x-doc-code:
  - packages/mcp-server/src/demo/fixture-gross.ts
  - packages/knowledge-store/src/bundles.ts
---

# Personas

The first five people come from the demo «Ingenieurbüro», an invented engineering
company. Their names, groups and roles are in the demo. What they want and what bothers
them are assumptions; nobody has checked them with real users yet.

| Person | In the company | Mainly | Roles |
| --- | --- | --- | --- |
| Reto Brunner | works in three project teams | looks things up | reads; changes and confirms in his projects |
| Lukas Meier | works in two project teams | writes | changes and confirms in his projects |
| Thomas Wyss | fire safety expert | reviews | changes and confirms in fire safety and work safety |
| Andrea Keller | management | decides | changes and confirms the rules of the company |
| Petra Schmid | administration | keeps order | files notes, releases quarantine, manages bundles |
| IT administrator | IT, not in the demo | runs taflux | no role in the knowledge itself |

## Reto Brunner looks something up

- **Wants:** an answer he can use on the building site, and to know whether it still holds.
- **Needs:** a search that also finds other words, a visible state for every hit, and an
  agent that names its sources.
- **Is bothered by:** two texts that say different things without a hint which one applies.
- **Also appears** in [One person, several models](usage-contexts/one-person-several-models.md),
  where he works alone.

## Lukas Meier writes

- **Wants:** to write down what the team agreed, without learning Git.
- **Needs:** a simple text editor, a clear place for new notes, and protection against
  losing text.
- **Is bothered by:** a rule he cannot confirm because it contradicts a rule in another
  bundle. The editor tells him who can help.

## Thomas Wyss reviews

- **Wants:** to go through what waits for him in a short time.
- **Needs:** a list that says why something waits, the next section without searching, and
  the reason when he cannot confirm.
- **Is bothered by:** long lists. In fire safety, the four-eyes principle applies: someone
  else must confirm what he changed.

## Andrea Keller decides

- **Wants:** to settle contradictions between rules and to keep some notes within the
  management.
- **Needs:** both texts side by side with the consequences of her decision.
- **Is bothered by:** decisions that only she can see. Thomas sees that a contradiction
  exists, but not with which text.

## Petra Schmid keeps order

- **Wants:** an empty inbox and no surprises in quarantine.
- **Needs:** a proposal where each note belongs, and a clear statement who can read it
  afterwards.
- **Is bothered by:** texts from outside programs, because she cannot know whether they are
  correct. She can release them without vouching for them.

## The IT administrator runs taflux

- **Wants:** a system that runs, a backup, and no secret in the wrong place.
- **Needs:** few services, clear settings, and messages that say what is wrong.
- **Works** mostly outside the editor, with the
  [operations guide](../../betrieb-container.md) (in German).

An administrator in taflux (setting `admins`) manages bundles and roles. This does not
include the right to read every bundle.

## See also

- [A team, several models](usage-contexts/team-several-models.md)
- [Information architecture](information-architecture.md)
