# taflux — Installation

## Which way is the right one?

| You want to | Read |
| --- | --- |
| **try out** taflux or show it to someone | [`docs/getting-started-demo/`](docs/getting-started-demo/README.md) (German) |
| **develop** taflux: build it, create a demo knowledge base, start the server and the editor by hand | [Set up taflux for development](docs/technical/guides/development-setup.md) |
| **run** taflux with Docker Compose on one computer | [Run taflux with Docker Compose](docs/technical/guides/run-with-docker-compose.md) |
| **install** taflux for production, on three servers | [Install taflux for production](docs/technical/guides/install-for-production.md), and [below](#install-taflux-for-production) |
| let **other computers** reach taflux | [Set up HTTPS](docs/technical/guides/set-up-https.md) |
| let people **sign in** with their company account | [Connect an identity provider](docs/technical/guides/connect-an-identity-provider.md) |
| **test** a change | [Run the tests](docs/technical/guides/run-tests.md) |

## Install taflux for production

taflux then runs on three servers: the identity provider where people and agents sign in, the endpoint for agents with a
cloud model, and the inside with the knowledge base. There are two ways:

| Way | Knowledge base | For |
| --- | --- | --- |
| `rauthy-prod-demo` | demo data: about 100 notes of an invented company | checking the installation, and showing taflux |
| `rauthy-prod-clean` | empty | real use |

Begin with the demo, and [throw it away](docs/technical/guides/install-for-production.md#7-from-the-demo-to-real-use)
before real use. [The guide](docs/technical/guides/install-for-production.md) describes both ways step by step. At a
provider, the identity provider and the inside have been tried, the endpoint for cloud models has not.
