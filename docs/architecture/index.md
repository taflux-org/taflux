---
okf_version: "0.3"
title: "taflux architecture"
description: "How taflux is built and how people use it, as it is today. Use it for questions about components, processes, roles and terms."
license: Apache-2.0
---

# Introduction

* [System context](introduction/system-context.md) - Who and what taflux is connected to, and who opens each connection.

# User experience

* [One person, several models](ux/usage-contexts/one-person-several-models.md) - One person uses a trusted model and a cloud model at the same time, each with its own level of access.
* [Confirm a section](ux/user-flows/confirm-a-section.md) - How a person checks a waiting section in the editor and takes responsibility for it.

# Building blocks

* [Storage, index and endpoints](building-blocks/storage-index-endpoints.md) - The two parts of taflux: Git and the index service hold and process the knowledge; databases and endpoints make it available.
* [The four packages](building-blocks/packages.md) - How the source code is divided, and which package may use which.
* [mcp-server](building-blocks/mcp-server.md) - The program behind every endpoint: which endpoints there are, what a tool call passes, and which source each operation reads or writes.
* [Index service](building-blocks/index-service.md) - Reads the commits of the main repository and is the only program that writes the search databases.
* [Search databases](building-blocks/search-databases.md) - What the PostgreSQL databases contain, who writes and reads them, and what can be built again from Git.
* [knowledge-store](building-blocks/knowledge-store.md) - The package with the rules: how a note is stored, what is checked before each commit, and who may do what.
* [retrieval](building-blocks/retrieval.md) - The package for search: it writes the search databases, finds sections by words and by meaning, and puts the results in order.
* [Editor](building-blocks/editor.md) - The user interface for people: how it reaches the server, what it keeps in the browser, and how the code is divided.
* [Suggester](building-blocks/suggester.md) - Suggests edges between sections with a language model; people accept or reject them.

# Runtime

* [One search, step by step](runtime/search.md) - What happens between the question of an agent and the hits it gets back.
* [Ways to write a note](runtime/ways-to-write-a-note.md) - Every way text gets into taflux, where it waits, and who may confirm it.
* [The write path](runtime/write-path.md) - What happens between a writing tool call and the moment the search finds the new text.

# Deployment

* [One server or several](deployment/one-or-several-servers.md) - Which parts of taflux can run on different servers, and which must stay together.

# Glossary

* [Trust space](glossary/trust-space.md) - Decides which sections an endpoint can find, and so which model can see them.

# About this documentation

* [Diagram guideline](diagrams/guideline.md) - How diagrams in this documentation are described, drawn and checked.
