# ADR-0004: Start Simple with HTTPS JSON Device Ingestion, Protocol-Agnostic for Future MQTT

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

PulseGrid must work seamlessly with a built-in telemetry simulator for instant portfolio demos, while supporting real ESP32/STM32 devices and Proxmox host metrics through a self-hosted Cloudflare Tunnel deployment without exposing extra firewall ports.

## Decision

1. **v1 Transport:** Standard **HTTPS REST + JSON** (`POST /api/v1/ingest/telemetry`) authenticated via scoped, hashed device Bearer tokens (`pg_dev_*`). Pending remote commands can be piggybacked in the ingestion response or polled/acknowledged via dedicated device endpoints.
2. **Protocol-Agnostic Core:** All ingestion paths (HTTPS REST, built-in Simulator, and future MQTT adapters) normalize into a single NestJS `TelemetryIngestionService`.
3. **Future Extension (Phase 7):** An optional Mosquitto MQTT broker + NestJS MQTT bridge can be added later without changing database schemas, alert evaluation, SSE streaming, or UI code.

## Consequences

- **Positive:** Works immediately over standard HTTPS port 443 through Cloudflare Tunnel; compatible with ESPHome, PlatformIO/ESP-IDF C++, `curl`, and lightweight host scripts.
- **Positive:** Keeps v1 infrastructure minimal and fast to ship while preserving a clean path to MQTT.
- **Trade-off:** Push latency for commands on polling devices depends on the device's heartbeat/poll interval until MQTT is added.
