# Change log

## 2027-01-01
* **Update**: A link to a section leads straight through the sign-in. The page about the sign-in says so.
* **Update**: Corrected: when Rauthy lets an app renew its token. The guide about the identity provider says which setting Open WebUI needs.
* **Update**: For agents, the data of a search and of `read_sections` no longer repeats the text. The pages about the tools and the settings say so.
* **Update**: Signing out at Rauthy now also ends the access of the agent apps. The page about the sign-in explains when and why.
* **Update**: Every section an agent gets has a link into the editor. The pages about the tools and the settings describe it.
* **Update**: The guide about the identity provider names a second field that agent apps need at Rauthy.
* **Creation**: A page with the results of four local models that answered questions from a knowledge base.
* **Update**: Docker Compose passes on how much an agent gets at once. The page about the settings says so.

## 2026-12-31
* **Update**: A search brings the whole texts of its first hits and of what is connected to them, and names words that stand nowhere. The pages about the search, the tools, the mcp-server and the settings describe it.
* **Update**: Corrected: the picture on the page about the mcp-server showed every endpoint with access to the Git repository. `taflux-cloud` has none and now has a picture of its own.
* **Update**: For agents, `read_note`, `list_notes` and `list_relations` answer from the database, and `read_note` returns no texts any more. The pages about the search, the tools, the mcp-server and the database describe it.
* **Update**: An agent changes a section only with the checksum of the text it read. The page about the tools describes it.
* **Update**: A search returns excerpts and at most one whole text, and no headings of the notes any more. The endpoint tells an agent how to proceed. The pages about the search, the tools, the mcp-server and the settings describe it.
* **Update**: Agents read several sections with their edges in one call, also at the cloud endpoint. `read_sections` replaces `read_section`. The pages about the tools, the search, the mcp-server and the settings describe it.
* **Update**: Corrected: the number of tools.
* **Update**: The editor no longer depends on the embedding model for opening and writing. The pages about the index service and the models say so.
* **Update**: For an agent, a section in quarantine does not exist. Before, an agent at the local endpoint could read and delete it if it knew the file. The pages about the quarantine and the tools say so.

## 2026-12-30
* **Update**: The page about the settings names two complete example files, for one person alone and for the inside server with demo data.
* **Update**: The page about HTTP says that taflux accepts a model at an unencrypted address in your own network.
* **Update**: All Compose files except `compose.yaml` are now in `docker/compose/`. The commands in the guides name the new place.
* **Update**: The page about the settings now explains every value of `.env`.
* **Update**: A new guide describes how to [release a version](guides/release-a-version.md).

## 2026-12-29
* **Update**: The taflux image builds on Debian trixie. The guide about the dependencies and the list of decisions say so.
* **Update**: The guide about the production installation describes the inside server at Infomaniak: creating, starting and stopping it, only for a private demo.
* **Update**: The guide about the dependencies describes how the PostgreSQL image for a server with another processor is kept, and how a new version is noticed.
* **Update**: The guide about the production installation describes how to set up the identity provider at Infomaniak. The guide about signing in with two servers describes port 443.
* **Update**: The embedding model and the reranker can run at a provider. The page about the models says how to set it up, and which consent it needs.

## 2026-12-28
* **Update**: A new guide describes how to [sign in with two servers](guides/sign-in-with-two-servers.md), with the identity provider on a third one.
* **Update**: The pages about services and networks, the settings and the dependencies now also describe the setup with two servers.
* **Update**: A new guide describes how to [run the cloud endpoint on its own server](guides/run-the-cloud-endpoint-on-its-own-server.md), only for writing or also for reading.
* **Update**: Corrected: a cloud endpoint on its own server now follows the disclosure level of its trust space. Before, it always used `L2`.

## 2026-12-27
* **Update**: A new guide describes how to [set up HTTPS](guides/set-up-https.md). The guide about the identity provider now says what to adapt if it runs outside Docker.
* **Update**: The agent at the cloud endpoint learns that a rule has an exception or a contradiction this endpoint does not have.
* **Update**: The answer to an agent now says whether a left-out section is too confidential or only not confirmed yet.
* **Update**: The number of left-out sections no longer includes bundles the person may not read.
* **Update**: taflux can record encrypted which sections an agent received. A new guide describes how to [switch it on and open it](guides/record-what-agents-receive.md), and a new page how to [try it out](quality/try-out-an-agent.md) with an agent that signs in.

## 2026-12-26
* **Update**: A new guide describes how to import existing documents. Two new user flows describe how to manage bundles and the vocabulary. The glossary explains «Vocabulary».
* **Update**: Three new user flows describe how to request an exception, connect sections and move a note. The glossary explains «Contradiction», «Exception», «Quarantine» and «Validity». Corrected: bundles may only name groups listed in `schema/roles.md`.
* **Update**: A new guide describes how to add a tool, a write rule or a setting. Corrected: an exception also arises when a request is approved.
* **Update**: Whoever sets a section to superseded now chooses the section that applies instead, and whether to set an edge.
* **Update**: The import refuses `log.md` and `index.md`, and says what it left out.
* **Update**: The light grey text of the editor is darker. The hints about maintenance and about imported sections say what is true today.
* **Update**: A person can only confirm the title and text that were on her screen.
* **Update**: The index service refuses to start if it would send the token for removing notes to another computer without HTTPS.
* **Update**: `scripts/models.sh` starts the models after every restart; `stop` frees their memory in between. A new guide describes the models on Linux; it has not been tested yet.
* **Update**: Whoever is signed in stays signed in if the editor starts before the identity provider is ready.
* **Update**: Every image of another project has a fixed version and a checksum. `scripts/images.sh` names newer ones, and a new guide describes how to [update the dependencies](guides/update-the-dependencies.md).
* **Update**: The page about the risks says for seven of them what already limits them.

## 2026-12-25
* **Creation**: First sample with seven pages, the [diagram guideline](diagrams/guideline.md), the diagram generator and the checks.
* **Update**: The page about mcp-server is rewritten. New pages describe storage, index and endpoints, the index service, the search databases, one search, and one server or several.
* **Update**: New pages describe the four packages, knowledge-store, retrieval, the editor and the suggester.
* **Update**: New pages describe the goals, the constraints and the solution strategy.
* **Update**: A new page explains zones. System context, constraints and solution strategy now say which parts are settings.
* **Update**: Three new pages describe how a team and a company with several zones use taflux.
* **Update**: New pages describe the personas, the information architecture, the design system and four more user flows.
* **Update**: The language model for edge suggestions can now also run at a provider.
* **Update**: New pages describe the interfaces: MCP tools, HTTP, note format, settings, database tables and export.
* **Update**: The links under «See also» now lead in both directions on every page. `taflux export` refuses a target folder that is not empty.
* **Update**: New pages describe sign-in, quarantine, the review cycle, and backup and restore.
* **Update**: A new page describes the settings of the services in `.env`.
* **Update**: New pages describe permissions, confidentiality and the audit log.
* **Update**: A new page describes all models in one place. New pages give an overview of the decisions, the quality and the risks.
* **Update**: The glossary now explains ten more terms, one per page.
* **Update**: The folder is now called `docs/technical/`, because guides will be added to the description of the architecture.
* **Update**: Four guides describe how to set up taflux for development, run the tests, connect an identity provider and translate the editor. «Zone» is now called «Protection zone».
* **Update**: Every page now links the first mention of trust space and reader groups to the glossary. The glossary pages also link each other's terms.
* **Update**: Five guides describe how to run taflux with Docker Compose, run the models, suggest edges, restore a backup and save the vectors. New pages describe the services and networks and the large measurement. Their content comes from `betrieb-container.md` and `TEST.md`, which are now short.
* **Update**: A new guide describes how to connect an agent app safely. The glossary explains «Disclosure level» and «My area». Their content comes from the former operations handbook and the former German glossary.
* **Update**: Corrected: which deliveries the editor shows, and what a new trust space contains. Confirming many sections at once is deliberately not possible.
* **Update**: taflux records no searches any more. The page about the audit log says what is still recorded and why. The list of deliveries in the editor and two tools are gone.
* **Update**: The page about the settings also names the values that Docker Compose does not pass on. Four more values can be set in `.env`. The guide about the models on a Mac also starts the model for edge suggestions.
