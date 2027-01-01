---
okf_version: "0.3"
title: "taflux technical documentation"
description: "How taflux is built and how people use it, as it is today. Use it for questions about components, processes, roles and terms."
license: Apache-2.0
---

# Introduction

* [Goals](introduction/goals.md) - What taflux is for, which qualities matter most, who relies on it, and what it is not for.
* [Constraints](introduction/constraints.md) - What is fixed for taflux: technology, operation, language and license, what is free to choose, and the known limits.
* [System context](introduction/system-context.md) - Who and what taflux is connected to, and who opens each connection.
* [Solution strategy](introduction/solution-strategy.md) - The basic ideas taflux is built on, why they were chosen, and what they cost.

# User experience

* [Personas](ux/personas.md) - Six people who use or run taflux: what they do, what they need, and what makes their work harder.
* [One person, several models](ux/usage-contexts/one-person-several-models.md) - One person uses a trusted model and a cloud model at the same time, each with its own level of access.
* [A team, one model](ux/usage-contexts/team-one-model.md) - A small team signs in and uses one trusted model; reader groups decide who reads what.
* [A team, several models](ux/usage-contexts/team-several-models.md) - A company with several teams uses trusted models and cloud models; trust spaces and reader groups apply together.
* [Company divisions with several zones](ux/usage-contexts/corporate-divisions-several-zones.md) - Divisions of a company each run a taflux of their own; reading the notes of another zone is planned.
* [Find knowledge](ux/user-flows/find-knowledge.md) - How a person finds a section in the editor and sees whether she can rely on it.
* [Write and file a note](ux/user-flows/write-and-file-a-note.md) - How a new note is written, waits in the inbox and gets its place.
* [Move a note](ux/user-flows/move-a-note.md) - How a note gets into another folder or another bundle, and what happens to the references to it.
* [Confirm a section](ux/user-flows/confirm-a-section.md) - How a person checks a waiting section in the editor and takes responsibility for it.
* [Resolve a contradiction](ux/user-flows/resolve-a-contradiction.md) - How a person decides which of two sections applies when they contradict each other.
* [Request an exception](ux/user-flows/request-an-exception.md) - How a team asks to depart from a rule of another bundle, and how those responsible for the rule decide.
* [Connect sections](ux/user-flows/connect-sections.md) - How a person sets an edge between two sections, and accepts or rejects a proposed one.
* [Release a text from quarantine](ux/user-flows/release-from-quarantine.md) - How a person decides about a text that came from outside and that no agent can find yet.
* [Manage bundles](ux/user-flows/manage-bundles.md) - How an administrator creates, renames and deletes a bundle, and decides who may do what in it.
* [Manage the vocabulary](ux/user-flows/manage-the-vocabulary.md) - How types, tags and kinds of edges are proposed, added, renamed, merged and removed.
* [Information architecture](ux/information-architecture.md) - The pages of the editor, the views on the knowledge, and how a person moves between them.
* [Design system](ux/design-system.md) - Colors, type, icons and wording of the editor, and the rules behind them.

# Building blocks

* [Storage, index and endpoints](building-blocks/storage-index-endpoints.md) - The two parts of taflux: Git and the index service hold and process the knowledge; databases and endpoints make it available.
* [The four packages](building-blocks/packages.md) - How the source code is divided, and which package may use which.
* [mcp-server](building-blocks/mcp-server.md) - The program behind every endpoint: which endpoints there are, what a tool call passes, and which source each operation reads or writes.
* [Index service](building-blocks/index-service.md) - Reads the commits of the main repository and is the only program that writes the search databases of its installation.
* [Search databases](building-blocks/search-databases.md) - What the PostgreSQL databases contain, who writes and reads them, and what can be built again from Git.
* [knowledge-store](building-blocks/knowledge-store.md) - The package with the rules: how a note is stored, what is checked before each commit, and who may do what.
* [retrieval](building-blocks/retrieval.md) - The package for search: it writes the search databases, finds sections by words and by meaning, and puts the results in order.
* [Editor](building-blocks/editor.md) - The user interface for people: how it reaches the server, what it keeps in the browser, and how the code is divided.
* [Suggester](building-blocks/suggester.md) - Suggests edges between sections with a language model; people accept or reject them.

# Interfaces

* [MCP tools](interfaces/mcp-tools.md) - Which tools an endpoint offers to agents, what a call looks like, and how taflux answers and refuses.
* [HTTP](interfaces/http.md) - The addresses an endpoint and the index service answer, who may call them, and how sign-in works at this level.
* [Note format](interfaces/note-format.md) - How a note looks as a file: names, header, sections, links and sources. For everyone who reads or creates notes without taflux.
* [Settings in the knowledge base](interfaces/settings-files.md) - The files in the repository that define bundles, roles, trust spaces and vocabulary.
* [Database tables](interfaces/database.md) - The tables of the search databases, for people who look into them or change the index service.
* [Export](interfaces/export.md) - How to copy a bundle as plain OKF files, and what the copy contains.

# Runtime

* [One search, step by step](runtime/search.md) - What happens between the question of an agent and the hits it gets back.
* [Ways to write a note](runtime/ways-to-write-a-note.md) - Every way text gets into taflux, where it waits, and who may confirm it.
* [The write path](runtime/write-path.md) - What happens between a writing tool call and the moment the search finds the new text.
* [Sign-in](runtime/sign-in.md) - How taflux finds out who is asking, for people and for agents, and how quickly a change of groups takes effect.
* [Quarantine](runtime/quarantine.md) - How text from outside gets into the main repository without anyone having to trust its source.
* [Review cycle](runtime/review-cycle.md) - How confirmed knowledge is reviewed again regularly, without too much work at once.

# Crosscutting concepts

* [Permissions](crosscutting/permissions.md) - Who may read, change, confirm and manage what, and where taflux decides about it.
* [Confidentiality](crosscutting/confidentiality.md) - How taflux keeps closed knowledge away from models that must not see it, and where this protection ends.
* [Models](crosscutting/models.md) - Which AI models taflux uses, where they may run, what each one reads, and what happens if one does not answer.
* [Audit log](crosscutting/audit-log.md) - What taflux records about changes, refusals, exports and answers to agents, what it does not record, and which personal data this contains.

# Deployment

* [One server or several](deployment/one-or-several-servers.md) - Which parts of taflux can run on different servers, and which must stay together.
* [Services and networks](deployment/services-and-networks.md) - Which services Docker Compose starts, which networks separate them, and what this separation does not do.
* [Backup and restore](deployment/backup-and-restore.md) - What is backed up, what is not, and in which order taflux is restored.
* [Settings of the services (.env)](deployment/settings.md) - Which passwords and settings the services need, and what happens when one is lost or changed.

# Guides

* [Run taflux with Docker Compose](guides/run-with-docker-compose.md) - How to set up, check, update and look after an installation with Docker Compose.
* [Install taflux for production](guides/install-for-production.md) - The order of the steps for an installation on three servers, with demo data to check it or empty for real use, and how to get from one to the other.
* [Set up HTTPS](guides/set-up-https.md) - How to encrypt the connections to the gateways, open them for other computers, and switch between HTTP/2 and HTTP/3.
* [Run the cloud endpoint on its own server](guides/run-the-cloud-endpoint-on-its-own-server.md) - How to set up the endpoint for cloud models on a second server that knows nothing of the inside, only for writing or also for reading.
* [Sign in with two servers](guides/sign-in-with-two-servers.md) - How agents and people sign in when the cloud endpoint and the identity provider each have a server of their own.
* [Run the models on a Mac](guides/run-the-models-on-a-mac.md) - How to download, start and check the models, so that only taflux can use them.
* [Run the models on Linux](guides/run-the-models-on-linux.md) - How to run the models on a Linux computer, start them automatically and let the containers reach them. Not tested yet.
* [Suggest edges with a language model](guides/suggest-edges-with-a-language-model.md) - How to give the suggester a language model, on your own computer or at a provider.
* [Import existing documents](guides/import-existing-documents.md) - How to bring Markdown files into taflux, what is taken over from them, and what is not.
* [Restore a backup](guides/restore-a-backup.md) - How to bring back the knowledge base, and if needed the database, from the backup.
* [Save the vectors](guides/save-the-vectors.md) - How to save the computed vectors and load them into another or a new database, so that the model does not have to compute them again.
* [Set up taflux for development](guides/development-setup.md) - Build taflux and start the servers and the editor by hand, without Docker Compose for the services.
* [Run the tests](guides/run-tests.md) - How to run the five checks, single tests and the measurements.
* [Update the dependencies](guides/update-the-dependencies.md) - Where the versions of other projects are fixed, how to notice newer ones, and how to update them.
* [Release a version](guides/release-a-version.md) - What the parts of a version number mean, what alpha and beta promise, and how to release a new version.
* [Change the code](guides/change-the-code.md) - How to add a tool, a write rule or a setting, and which tests and documents belong to it.
* [Connect an identity provider](guides/connect-an-identity-provider.md) - What to set up at the identity provider and in taflux, so that people and agents can sign in.
* [Connect an agent app safely](guides/connect-an-agent-app.md) - What to set up in the app of an agent, so that closed knowledge does not leave the company through it.
* [Record what agents receive](guides/record-what-agents-receive.md) - How to switch on the encrypted log of the sections agents received, keep its key safe, and open it after an incident.
* [Translate the editor](guides/translate-the-editor.md) - How to add or change a text of the user interface in all four languages.

# Decisions, quality and risks

* [Decisions](decisions/decisions.md) - All architecture decision records by topic, and important decisions that have none.
* [Quality](quality/quality.md) - How the quality goals are checked, what has been measured, and what has not.
* [Measure with 1,000,000 notes](quality/large-measurement.md) - How the large measurement was done, so that it can be repeated.
* [Local models, measured](quality/local-models.md) - How well four small models on one Mac answer questions from a taflux knowledge base, how long they need, and what each one does badly.
* [Try out sign-in and the encrypted log](quality/try-out-an-agent.md) - How an agent signs in at a running installation and reads, and how to check that the encrypted log contains exactly that.
* [Risks and open points](quality/risks.md) - What could go wrong with taflux today, what is missing for production, and what is planned.

# Glossary

* [Bindingness](glossary/bindingness.md) - How strictly a section applies: binding, recommended or informational.
* [Bundle](glossary/bundle.md) - A folder of notes with its own rights and rules.
* [Classification](glossary/classification.md) - How confidential a section is, in four levels.
* [Confirmation](glossary/confirmation.md) - A person vouches for exactly the current text of a section.
* [Contradiction](glossary/contradiction.md) - Two sections that say different things, so that only a person can decide which one applies.
* [Disclosure level](glossary/disclosure-level.md) - How much an agent learns about sections that were left out of an answer.
* [Edge](glossary/edge.md) - A connection between two sections that says how they relate to each other.
* [Endpoint](glossary/endpoint.md) - A running taflux server that offers tools to people or agents.
* [Exception](glossary/exception.md) - A section that applies instead of a rule in one certain case, approved by those responsible for the rule.
* [Inbox](glossary/inbox.md) - A folder in which new notes wait until a person files them.
* [Maintenance](glossary/maintenance.md) - Whether an agent may change a section, or only people.
* [My area](glossary/my-area.md) - A bundle that only one person reads, changes and confirms.
* [Protection zone](glossary/protection-zone.md) - An installation of taflux of its own, separated from others by servers and passwords; sharing knowledge between zones is planned.
* [Quarantine](glossary/quarantine.md) - Text from outside that no agent can find until a person has decided about it.
* [Reader groups](glossary/reader-groups.md) - The groups whose members may find and read everything in a bundle.
* [Section](glossary/section.md) - The smallest unit of knowledge in taflux: a heading with its text, reviewed on its own.
* [Trust space](glossary/trust-space.md) - Decides which sections an endpoint can find, and so which model can see them.
* [Validity](glossary/validity.md) - Whether a section still applies: current, superseded or retired.
* [Vocabulary](glossary/vocabulary.md) - The list of words a company uses for types, tags and kinds of edges.

# About this documentation

* [Diagram guideline](diagrams/guideline.md) - How diagrams in this documentation are described, drawn and checked.
