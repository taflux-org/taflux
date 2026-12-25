# taflux - Knowledge that people and AI can rely on.

> Agents write. People confirm. Every agent sees only what it's cleared for.


Watch this [video](https://github.com/user-attachments/assets/59a7282b-1aa2-4641-802e-3b0caa423031).
You can see how Mistral Desktop asks questions in English to a Taflux knowledge base that was created in German.

You can find more videos in German at [README.md in German](README.de.md).

---

taflux is a knowledge base for AI agents that knows what still holds, what
a person has checked, and what must never reach the cloud. Knowledge lives
as Markdown in git. Agents read and write it over the Model Context
Protocol (MCP); people review and confirm it in a web editor, without
needing git.

- **Confirmed by a person.** An agent may write, but only a named person
  can confirm a section. Each confirmation records who confirmed it, and
  when.
- **Confidential per section.** Every section carries a classification.
  A cloud agent gets only what its trust space admits; the rest never
  enters its index.
- **An open format.** Every file is a valid Open Knowledge Format (OKF)
  v0.3 concept. An export comes only from the unrestricted trust space,
  the one that admits every classification up to `secret`. It leaves out
  what is retired and changes nothing else, except, on request, links to
  sections it leaves out.

---

taflux was developed using AI-supported software engineering (AISE)—to ensure maximum speed from the initial idea to the current code and documentation.

## How it compares

|                                    | Obsidian                    | Notion                               | Confluence                          | Docmost                                                     | taflux                                                       |
| ---------------------------------- | --------------------------- | ------------------------------------ | ----------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| **For**                            | one person's notes          | a team's workspace                   | a company's wiki                    | a team's wiki, self-hosted                                  | a company's knowledge, for people and agents                 |
| **Where it lives**                 | Markdown files on your disk | Notion's cloud                       | mostly Atlassian's cloud            | a database on your own server                               | Markdown in git, on your own server                          |
| **AI Agents**                      | through community plugins   | official MCP server                  | Atlassian Rovo, official MCP server | AI chat and search, MCP server                              | MCP built in; agents write, people confirm                   |
| **What a note knows about itself** | –                           | page history                         | page history, page status           | page history, page verification                             | per section: still valid?, confirmed by whom and when, how confidential |
| **Links**                          | links and a graph           | relations between databases          | page links, page tree, Jira issues  | page links, page tree                                       | typed links with consequences: a contradiction blocks confirming until someone resolves it |
| **Review**                         | –                           | page permissions                     | space and page permissions          | roles and groups per space                                  | roles per bundle, four-eyes rule                             |
| **Strengths**                      | fast, plugins, offline      | polished, easy for everyone          | mature, many apps, close to Jira    | open source, real-time editing, diagrams built in           | trust and confidentiality per section                        |
| **Weaknesses**                     | no review, no roles         | your data is in someone else's cloud | heavy; costs per user               | young project; some features only in the enterprise edition | status pre-alpha; simple editor; self-hosted only            |

**Status:** pre-alpha; not yet used in production. The [technical
documentation](docs/technical/index.md) is in English; many other documents are in
[German](README.de.md).

## Try it

Both ways run on a Mac with Docker. Start with
[`00-vorbereitung.md`](docs/getting-started-demo/00-vorbereitung.md) (what to install, the
models for search).

### One person: single-person mode

One person, no identity provider: taflux takes the person named in its
configuration as signed in. For a demo or a test only
([`SECURITY.md`](SECURITY.md)). Guide:
[`02-einzelperson.md`](docs/getting-started-demo/02-einzelperson.md).

### A team: the large demo with sign-in

The large demo «Ingenieurbüro»: ten people, about 180 notes, five client
projects. People sign in at an identity provider (Rauthy) with OpenID
Connect (OIDC). Guide:
[`05-demo-szenarien.md`](docs/getting-started-demo/05-demo-szenarien.md).

Development by hand: [`INSTALL.md`](INSTALL.md). All tests:
[`TEST.md`](TEST.md).

## Documentation

| Document | Answers |
| --- | --- |
| [`docs/technical/`](docs/technical/index.md) | How it **works**: architecture, user flows, interfaces, permissions, guides and glossary |
| [`INSTALL.md`](INSTALL.md) | **Install** it: which way suits you, and the shortest way to a running editor |
| [`TEST.md`](TEST.md) | **Test** it completely: the five checks, and the tests against PostgreSQL in a container of their own (German) |
| [`docs/getting-started-demo/`](docs/getting-started-demo/README.md) | **Demonstrate** it: four Docker setups from one developer to an SME with Keycloak, each with backup to a folder and to S3 (German) |
| [`docs/betrieb-container.md`](docs/betrieb-container.md) | Run it in **production** with Docker Compose: layout (rpxy gateways), first start, checks, backup and restore (German) |
| [`docs/betriebshandbuch.md`](docs/betriebshandbuch.md) | What the **operator** must decide, and what the code does not guarantee (German) |
| [`docs/adr/`](docs/adr/) | Architecture decisions, e.g. [ADR 0002](docs/adr/0002-eingang-rpxy.md): rpxy as the gateway (German) |
| [`docs/taflux-konzept_verbessert.md`](docs/taflux-konzept_verbessert.md) | Why it is built this way (German) |
| [`docs/glossary.md`](docs/glossary.md) | Terms (German); in English: [glossary](docs/technical/index.md#glossary) |
| [`SECURITY.md`](SECURITY.md) | How to report a vulnerability, and the **known limitations** |
| [`docs/entwurf/`](docs/entwurf/) | Designs and build plans, one per undertaking (German) |

## License

Apache License 2.0 ([`LICENSE`](LICENSE)).
