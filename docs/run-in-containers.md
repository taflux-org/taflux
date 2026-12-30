# Run taflux in containers

This page only leads to the right place. The content is in the
[technical documentation](technical/index.md).

| You want to | Read |
| --- | --- |
| **try out** a complete example | [`getting-started-demo/`](getting-started-demo/README.md) (German) |
| **set up**, check, update taflux, or solve a problem | [Run taflux with Docker Compose](technical/guides/run-with-docker-compose.md) |
| let **other computers** reach taflux | [Set up HTTPS](technical/guides/set-up-https.md) |
| run the **models** on a Mac | [Run the models on a Mac](technical/guides/run-the-models-on-a-mac.md) |
| let a **language model** suggest edges | [Suggest edges with a language model](technical/guides/suggest-edges-with-a-language-model.md) |
| know what is **backed up** | [Backup and restore](technical/deployment/backup-and-restore.md) |
| **restore** a backup | [Restore a backup](technical/guides/restore-a-backup.md) |
| understand the **services and networks** | [Services and networks](technical/deployment/services-and-networks.md) |

## Installations with an old database

In an old installation, `taflux_cloud` may still exist on the server `postgres`. taflux no longer uses it there;
today, it is on `postgres-cloud`. It can be deleted:

```bash
docker compose exec postgres psql -U postgres \
  -c "DROP DATABASE taflux_cloud" -c "DROP ROLE taflux_cloud"
```
