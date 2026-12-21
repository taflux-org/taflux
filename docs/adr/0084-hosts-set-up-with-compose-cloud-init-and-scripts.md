# ADR 0084 — The hosts are set up with Docker Compose, cloud-init and scripts; the DMZ host is replaced, not changed, and has no SSH

## Status

Accepted and decided by the user, 2026-12-12

## Context

With the cloud endpoint on a host of its own
([ADR 0083](0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)),
taflux runs on at least two hosts: one inside, one in a DMZ. The draft
named Ansible for setting them up without weighing it.

What shapes the choice:

- **Two kinds of deployment.** (a) On the operator's own machines, where
  SSH inside the internal network is acceptable. (b) At Infomaniak's
  Public Cloud, which runs on OpenStack: hosts can be created, started and
  stopped by script. A stopped instance costs only its storage and, on a
  public network, its IPv4 address; every hour begun is billed.
- **One operator**, for now: as little to learn and maintain as possible.
- **No SSH server in the DMZ** (ADR 0083). Ansible changes hosts over SSH,
  so it would bring an SSH server back to the DMZ host.
- **The DMZ host holds almost nothing that must survive.** Its inbox is
  taken over into the main repository within seconds; its database
  `taflux_cloud` is filled from inside by the index service.
- **Docker runs as root by default.** Whoever controls the Docker daemon,
  or breaks out of a container whose process runs as root, is root on the
  host. The taflux image runs as its own user (`Dockerfile`, `USER taflux`);
  the Compose files set none of the usual restrictions.

### Out of Scope

- High availability (two hosts for the same role) is not part of this
  decision.
- The developer's own machine (Docker Desktop on the Mac) is not changed by
  this decision.

## Decision

1. **Docker Compose, cloud-init and scripts.** One Compose file per role
   (DMZ host, inside host), one `.env` per customer, and a cloud-init file
   that installs Docker and starts Compose on a host's first boot.
   cloud-init is the standard way a new host gets its settings at first
   start; OpenStack supports it.
2. **At Infomaniak, scripts with the OpenStack command line tool**
   (`openstack`): one creates network, security groups (OpenStack's
   firewall rules) and hosts; two others start and stop them.
3. **The DMZ host is replaced, not changed**, in both kinds of deployment:
   an update is a new host from the cloud-init file (at Infomaniak
   `openstack server rebuild`; on own machines through the virtualisation
   or the console). It has no SSH server and no open port 22.
4. **The inside host keeps its data on a volume of its own.** SSH there
   only from the operator's address.
5. **Docker without root (rootless Docker) and hardened Compose files** on
   every host in operation: per service `cap_drop: [ALL]`,
   `security_opt: [no-new-privileges:true]`, `read_only: true` where the
   service allows it, and a user other than root.

## Considered Options

- **Ansible:** pays off with many hosts and customers; for two or three
  hosts per customer and one operator, scripts are less to learn and keep.
  It would also need SSH on the DMZ host. To be decided again with more
  than about three customers.
- **OpenTofu (the open fork of Terraform) for the OpenStack resources:**
  the usual next step when many resources are described; more than one
  operator needs now.
- **SSH on the DMZ host, limited to the operator's machine and a key:**
  smaller risk than an open SSH server, but not none, and a second way of
  running the DMZ host next to replacing it. Rejected.
- **Podman instead of Docker:** no daemon at all; but its Compose support
  differs in details, and the demo and the guides are written for Docker.
  To be looked at again if rootless Docker gets in the way.
- **Docker as root, only hardened:** less work, but the daemon stays root.
  Rejected for operation.

## Consequences

- A change on the DMZ host is a rebuild; the inbox must be empty of notes
  not yet taken over, which the takeover every few seconds ensures.
- Ports below 1024 under rootless Docker need a system setting
  (`net.ipv4.ip_unprivileged_port_start`) or a gateway on a high port.
- Shutting down at night saves at Infomaniak only whole hours; storage and
  public IPv4 addresses are billed while stopped.

## References

- [`entwurf/cloud-endpoint-own-host.md`](../entwurf/cloud-endpoint-own-host.md#tfx-409bfb4)
- [ADR 0083](0083-cloud-endpoint-on-a-host-of-its-own-inside-fetches-over-https.md)
- Infomaniak, «Understanding Public Cloud billing»: https://www.infomaniak.com/en/support/faq/2605/comprendre-la-facturation-public-cloud
