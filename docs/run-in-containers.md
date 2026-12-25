# Run taflux in containers

This page only leads to the right place. The content is in the
[technical documentation](technical/index.md).

> [!CAUTION]
> taflux does not encrypt its connections itself. This is only safe as long as all ports are bound to
> `127.0.0.1`. **As soon as other computers need access,
> [HTTPS is required](technical/interfaces/http.md#encryption).**

| You want to | Read |
| --- | --- |
| **try out** a complete example | [`getting-started-demo/`](getting-started-demo/README.md) (German) |
| **set up**, check, update taflux, or solve a problem | [Run taflux with Docker Compose](technical/guides/run-with-docker-compose.md) |
| run the **models** on a Mac | [Run the models on a Mac](technical/guides/run-the-models-on-a-mac.md) |
| let a **language model** suggest edges | [Suggest edges with a language model](technical/guides/suggest-edges-with-a-language-model.md) |
| know what is **backed up** | [Backup and restore](technical/deployment/backup-and-restore.md) |
| **restore** a backup | [Restore a backup](technical/guides/restore-a-backup.md) |
| understand the **services and networks** | [Services and networks](technical/deployment/services-and-networks.md) |

## Where the former sections are

This file used to be called `betrieb-container.md` and contained everything in German. Older documents and comments in the code still refer to these
sections:

<a id="tfx-6a395bb"></a>

| Former section | Now |
| --- | --- |
| Vektoren sichern und einspielen | [Save the vectors](technical/guides/save-the-vectors.md) |
| §1 Aufbau | [Services and networks](technical/deployment/services-and-networks.md) |
| §2 Inbetriebnahme · §3 Prüfen · §4 Laufender Betrieb | [Run taflux with Docker Compose](technical/guides/run-with-docker-compose.md) |
| §2a Modelle auf dem Mac | [Run the models on a Mac](technical/guides/run-the-models-on-a-mac.md) |
| §4 Prüfen und reparieren | [Index service](technical/building-blocks/index-service.md#other-tasks) |
| §4 git-Wartung in der Nacht | [The write path](technical/runtime/write-path.md#git-settings-in-the-knowledge-base) |
| §4 Speicher der Datenbanken · Sehr häufige Wörter | [Settings](technical/deployment/settings.md#optional-values) |
| §4 Verfall der Quarantäne | [Quarantine](technical/runtime/quarantine.md#limits) |
| §5 Sichern und Wiederherstellen | [Backup and restore](technical/deployment/backup-and-restore.md), [Restore a backup](technical/guides/restore-a-backup.md) |
| §6 Warum überhaupt Container · §7 Kein Weg nach draussen · §10 Weitere Entscheidungen | [Services and networks](technical/deployment/services-and-networks.md#why-it-is-built-this-way) |
| §7 Eingangs-Repo | [Quarantine](technical/runtime/quarantine.md) |
| §8 Der Wirkungstest als Baubedingung | [Quality](technical/quality/quality.md#five-checks) |
| §9 Der Cloud-Dienst schreibt | [One person, several models](technical/ux/usage-contexts/one-person-several-models.md) |
| §9 Auf einem eigenen Rechner in einer DMZ | [One server or several](technical/deployment/one-or-several-servers.md#settings-for-two-servers) |
| §9 Kantenvorschläge durch ein Sprachmodell | [Suggest edges with a language model](technical/guides/suggest-edges-with-a-language-model.md) |
| §11 Was noch fehlt | [Risks and open points](technical/quality/risks.md) |

## Installations with an old database

In an old installation, `taflux_cloud` may still exist on the server `postgres`. taflux no longer uses it there;
today, it is on `postgres-cloud`. It can be deleted:

```bash
docker compose exec postgres psql -U postgres \
  -c "DROP DATABASE taflux_cloud" -c "DROP ROLE taflux_cloud"
```
