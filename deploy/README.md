# PulseGrid — Self-Hosted Production Deployment (`deploy/`)

Production deployment assets for running PulseGrid on a **Proxmox Debian Docker VM** backed by an **external PostgreSQL server on your local network**, routed through your existing **Cloudflare Tunnel (`cloudflared`)**, and deployed automatically from **GitHub Actions + GHCR**.

See [ADR-0005](../docs/adr/ADR-0005-production-deployment-and-secrets.md) for architectural rationale.

---

## Architecture Overview

```text
Internet (HTTPS)
   │
   ▼
Cloudflare Edge ──(outbound tunnel)──► Existing cloudflared (Proxmox Host A)
                                              │
                                              ▼ http://<DOCKER_VM_IP>:8080
                                       [web] nginx-unprivileged (UID 101, read-only)
                                         ├── /             -> React SPA (apps/web/dist)
                                         ├── /api/v1/stream -> SSE proxy (buffering off)
                                         ├── /api/         -> REST proxy
                                         └── /mcp          -> Streamable HTTP MCP proxy
                                              │
                                              ▼ http://api:3001 (internal bridge network)
                                       [api] Node 26 NestJS (UID 1000, read-only)
                                         ├── /run/secrets/database_url
                                         └── /run/secrets/jwt_secret
                                              │
                                              ▼ TCP 5432 (LAN, /32 allowlisted)
                                       PostgreSQL 18 (Proxmox Host B)
```

---

## Step 1 — Provision External PostgreSQL (Proxmox Host B)

Create a **dedicated, least-privilege** database role and database for PulseGrid (never use the `postgres` superuser):

```bash
# Generate a strong random password (save it for Step 2)
openssl rand -base64 32
```

```sql
-- Run as postgres superuser on Proxmox Host B:
CREATE ROLE pulsegrid WITH LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE DATABASE pulsegrid OWNER pulsegrid;
REVOKE ALL ON DATABASE pulsegrid FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE pulsegrid TO pulsegrid;
```

### Restrict Network Access (`postgresql.conf` & `pg_hba.conf`)

1. In `/etc/postgresql/18/main/postgresql.conf`:
   ```ini
   listen_addresses = 'localhost,<POSTGRES_LAN_IP>'
   password_encryption = scram-sha-256
   ```
2. In `/etc/postgresql/18/main/pg_hba.conf`, allow **only** the exact `/32` LAN IP of your PulseGrid Docker VM:
   ```text
   # Without LAN TLS (simple initial setup):
   host     pulsegrid  pulsegrid  <DOCKER_VM_IP>/32  scram-sha-256

   # Recommended upgrade once TLS is enabled (ssl = on in postgresql.conf):
   # hostssl  pulsegrid  pulsegrid  <DOCKER_VM_IP>/32  scram-sha-256
   ```
3. Reload PostgreSQL and restrict port `5432` in your firewall (`ufw` / Proxmox Firewall) to `<DOCKER_VM_IP>/32`.

---

## Step 2 — Provision the Proxmox Docker VM (Proxmox Host A)

Recommended initial VM sizing (leaves room for future Docker apps on the same VM):
- **OS:** Debian 12/13 (minimal server)
- **Resources:** 2 vCPU, 2 GB RAM, 25–32 GB disk
- **Software:** Official Docker Engine + `docker-compose-plugin`

### Create `/opt/pulsegrid` and Secret Files

Secrets are stored **only** as `chmod 600` files on the VM and mounted read-only into `/run/secrets/*` inside containers — they never appear in Git, GitHub Actions, or `docker inspect`.

```bash
sudo install -d -m 755 /opt/pulsegrid
sudo install -d -m 700 /opt/pulsegrid/secrets

# 1. PostgreSQL connection URL (URL-encode special characters in the password if any)
printf 'postgresql://pulsegrid:REPLACE_WITH_STRONG_PASSWORD@<POSTGRES_LAN_IP>:5432/pulsegrid?schema=public' \
  | sudo tee /opt/pulsegrid/secrets/database_url > /dev/null

# 2. 64-byte JWT signing secret
openssl rand -hex 64 | tr -d '\n' | sudo tee /opt/pulsegrid/secrets/jwt_secret > /dev/null

# Lock down permissions (owned by the deploy/runner user or root; readable by UID 1000 via Docker secrets)
sudo chmod 600 /opt/pulsegrid/secrets/database_url /opt/pulsegrid/secrets/jwt_secret
```

### Create `/opt/pulsegrid/.env` (Non-Secret Config Only)

Copy `deploy/.env.example` to `/opt/pulsegrid/.env` and set `PULSEGRID_BIND`:

```env
IMAGE_TAG=latest
WEB_ORIGIN=https://pulsegrid.vitalii-retel.com
MCP_ALLOWED_ORIGINS=
COOKIE_SECURE=true
TRUST_PROXY=true
PULSEGRID_BIND=<DOCKER_VM_LAN_IP>:8080
SECRETS_DIR=/opt/pulsegrid/secrets
```

> **Tip:** If your existing `cloudflared` runs on the **same** VM, set `PULSEGRID_BIND=127.0.0.1:8080`. If `cloudflared` runs in another guest on Proxmox Host A, bind to `<DOCKER_VM_LAN_IP>:8080` and restrict TCP `8080` via Proxmox Firewall to only the `cloudflared` guest's IP.

---

## Step 3 — Route Traffic in Your Existing `cloudflared`

In Cloudflare Zero Trust Dashboard (or your `cloudflared` `config.yml`), add a public hostname route:

- **Hostname:** `pulsegrid.vitalii-retel.com`
- **Service:** `http://<DOCKER_VM_LAN_IP>:8080` (or `http://127.0.0.1:8080` if local)

Ensure **Always Use HTTPS** and **HSTS** are enabled in Cloudflare SSL/TLS settings.

---

## Step 4 — Configure GitHub Actions Self-Hosted Runner

The workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) builds and pushes images to GHCR on GitHub's `ubuntu-latest` runners, then deploys on your Proxmox VM via a self-hosted runner with **zero inbound SSH exposure**.

1. In GitHub: **Settings → Environments → New environment → `production`** (restrict deployment branches to `main` only).
2. In GitHub: **Settings → Actions → Runners → New self-hosted runner** (Linux x64) and add label `proxmox` (so the runner has labels `self-hosted, linux, proxmox`).
3. Install the runner on the Proxmox Docker VM as a dedicated non-root user (e.g. `ghrunner`) that belongs to the `docker` group and owns `/opt/pulsegrid`:
   ```bash
   sudo usermod -aG docker ghrunner
   sudo chown -R ghrunner:ghrunner /opt/pulsegrid
   sudo chmod 700 /opt/pulsegrid/secrets
   sudo chmod 600 /opt/pulsegrid/secrets/*
   ```
4. Register and start the runner as a `systemd` service (`sudo ./svc.sh install ghrunner && sudo ./svc.sh start`).

Every passing push to `main` will automatically:
1. Run full verification (`./scripts/verify.sh`).
2. Build & push `ghcr.io/vitalii-retel/pulsegrid-api:sha-<short>` and `pulsegrid-web:sha-<short>`.
3. Pull the immutable `sha-<short>` images on your Proxmox VM, run `prisma migrate deploy`, restart containers, and verify `GET /api/v1/health/ready`.

---

## Optional: Enabling Verified LAN TLS to PostgreSQL Later

When you enable `ssl = on` on Proxmox Host B:
1. Place your CA certificate at `/opt/pulsegrid/secrets/database_ssl_ca.crt` (`chmod 644`).
2. Append `&sslmode=verify-full` to `/opt/pulsegrid/secrets/database_url`.
3. Mount the CA file in `docker-compose.yml` (or a `docker-compose.override.yml`) and set `DATABASE_SSL_CA_FILE=/run/secrets/database_ssl_ca`.

---

## Local Production-Image Smoke Test

To test the exact production Dockerfiles, Nginx SSE/MCP proxy, and secret-file wiring locally:

```bash
mkdir -p deploy/secrets
printf 'postgresql://pulsegrid:pulsegrid@postgres:5432/pulsegrid?schema=public' > deploy/secrets/database_url
openssl rand -hex 32 | tr -d '\n' > deploy/secrets/jwt_secret

SECRETS_DIR=./secrets docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml build
SECRETS_DIR=./secrets docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml up -d postgres
SECRETS_DIR=./secrets docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml run --rm --no-deps api npm run db:migrate:deploy
SECRETS_DIR=./secrets docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml up -d
```

Then verify:
- `curl -f http://127.0.0.1:8080/api/v1/health/ready`
- Open `http://127.0.0.1:8080/` and `http://127.0.0.1:8080/design-system`
