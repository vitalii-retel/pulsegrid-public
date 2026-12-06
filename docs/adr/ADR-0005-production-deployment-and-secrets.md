# ADR-0005: Self-Hosted Proxmox Docker Deployment, External LAN PostgreSQL & File-Based Secrets

- **Status:** Accepted
- **Date:** 2026-12-06

## Context

PulseGrid is deployed on a self-hosted Proxmox homelab where:
- An existing `cloudflared` tunnel daemon on Proxmox Host A provides public HTTPS ingress (`https://pulsegrid.vitalii-retel.com`) with zero inbound router/firewall ports.
- PostgreSQL runs on a separate Proxmox server (Host B) on the same local network.
- The Docker host VM on Proxmox Host A may host additional containerized services in the future.
- Production secrets (PostgreSQL credentials and JWT signing secret) must never be committed to Git, baked into container images, exposed in `docker inspect`, or stored in GitHub's cloud if avoidable.

## Decision

1. **Dedicated Debian Docker VM on Proxmox:** Run PulseGrid's `api` and `web` (unprivileged Nginx reverse proxy + static SPA) containers in a dedicated Debian VM on Proxmox rather than on the Proxmox host or nested inside an LXC, ensuring full kernel isolation and reliable container hardening (`read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, non-root users).
2. **External LAN PostgreSQL:** Production `deploy/docker-compose.yml` does not bundle PostgreSQL. Instead, `api` connects to the external Proxmox PostgreSQL server using a dedicated least-privilege `pulsegrid` role restricted in `pg_hba.conf` to the Docker VM's `/32` IP, with optional verified LAN TLS (`DATABASE_SSL_CA_FILE`).
3. **Host-Managed Docker Compose File Secrets (`*_FILE`):** Store `database_url` and `jwt_secret` exclusively on the Proxmox Docker VM under `/opt/pulsegrid/secrets/` (`0700` dir, `0600` files) and mount them read-only into `/run/secrets/*`. Both `apps/api` (`loadAppConfig`) and `prisma.config.ts` read `DATABASE_URL_FILE` and `JWT_SECRET_FILE`.
4. **Same-Origin Unprivileged Nginx Proxy:** Serve `apps/web/dist` and reverse-proxy `/api/` (with SSE buffering disabled on `/api/v1/stream`) and `/mcp` from one hardened `nginxinc/nginx-unprivileged` container, binding a single configurable port for the existing Proxmox `cloudflared` instance.
5. **GHCR + Self-Hosted Runner CI/CD:** GitHub Actions builds and pushes immutable `sha-<short>` images to GHCR on `ubuntu-latest`, and a `main`-only `production` environment job on a self-hosted runner on the Proxmox Docker VM pulls the image, runs `prisma migrate deploy`, updates the stack, and verifies `GET /api/v1/health/ready`.

## Consequences

- **Positive:** Zero application or database secrets live in Git or GitHub Actions; zero inbound ports are opened to the internet; deployments require minimal CPU/RAM on Proxmox because builds run on GitHub; rollbacks are a single `IMAGE_TAG=sha-... docker compose up -d` command; the Docker VM cleanly scales to host future services in isolated Compose stacks.
- **Trade-off:** Initial one-time provisioning of `/opt/pulsegrid/secrets/` and the self-hosted runner must be performed manually on the Proxmox VM (documented in `deploy/README.md`).
