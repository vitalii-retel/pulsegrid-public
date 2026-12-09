import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";
import {
  createIntegrationTestApp,
  type TestAppContext,
} from "../test/test-db.js";

function extractCookieHeader(
  setCookieHeaders: string[] | string | undefined,
): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  return list.map((c) => c.split(";")[0]).join("; ");
}

async function openSseReader(
  url: string,
  cookieHeader: string,
): Promise<{
  nextEvent: (timeoutMs?: number) => Promise<WorkspaceStreamEvent>;
  close: () => Promise<void>;
}> {
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: {
      Cookie: cookieHeader,
      Accept: "text/event-stream",
    },
    signal: controller.signal,
  });

  if (!response.ok || !response.body) {
    throw new Error(`SSE connection failed with HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const queue: WorkspaceStreamEvent[] = [];

  const drainBuffer = () => {
    while (true) {
      const boundary = buffer.indexOf("\n\n");
      if (boundary === -1) break;
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const dataLines = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim());
      if (dataLines.length > 0) {
        const parsed = JSON.parse(
          dataLines.join("\n"),
        ) as WorkspaceStreamEvent;
        queue.push(parsed);
      }
    }
  };

  const nextEvent = async (timeoutMs = 5000): Promise<WorkspaceStreamEvent> => {
    drainBuffer();
    if (queue.length > 0) {
      return queue.shift()!;
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const remaining = Math.max(10, deadline - Date.now());
      const readResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Timed out waiting for SSE event")),
            remaining,
          ),
        ),
      ]);

      if (readResult.done) {
        throw new Error("SSE stream closed unexpectedly");
      }

      buffer += decoder.decode(readResult.value, { stream: true });
      drainBuffer();
      if (queue.length > 0) {
        return queue.shift()!;
      }
    }

    throw new Error("Timed out waiting for SSE event");
  };

  return {
    nextEvent,
    close: async () => {
      controller.abort();
      try {
        await reader.cancel();
      } catch {
        // Ignore abort cancel error
      }
    },
  };
}

describe("Fleet Telemetry Ingestion, Simulator, Time-Range Queries & Live SSE", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  beforeEach(async () => {
    await ctx.resetDatabase();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("TEST-telemetry-ingest-and-simulator: ingests validated HTTPS device telemetry with alert evaluation and queued command piggybacking, and controls server-side simulator with fault scenarios", async () => {
    const httpServer = ctx.app.getHttpServer();

    // 1. Register workspace owner and create a device + API key
    const ownerAgent = request.agent(httpServer);
    const regRes = await ownerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "telemetry-owner@pulsegrid.dev",
        password: "strong-password-123",
        name: "Telemetry Owner",
        workspaceName: "Lab Telemetry Fleet",
      })
      .expect(201);
    const workspaceId = regRes.body.activeWorkspaceId as string;

    const deviceRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices`)
      .send({
        slug: "esp32-bench-01",
        name: "ESP32 Bench 01",
        kind: "ESP32-S3 Sensor",
        location: "Bench Enclosure",
      })
      .expect(201);
    const deviceId = deviceRes.body.id as string;

    const keyRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices/${deviceId}/keys`)
      .send({ name: "Firmware Ingest Token" })
      .expect(201);
    const deviceToken = keyRes.body.plaintextKey as string;

    // Seed an enabled threshold rule and a QUEUED command for this device
    const rule = await ctx.prisma.client.alertRule.create({
      data: {
        workspaceId,
        deviceId,
        name: "Bench Overheat",
        metric: "temperature_c",
        operator: "GT",
        threshold: 75,
        severity: "CRITICAL",
        enabled: true,
      },
    });

    const queuedCmd = await ctx.prisma.client.deviceCommand.create({
      data: {
        workspaceId,
        deviceId,
        type: "SET_INTERVAL",
        payloadJson: { intervalSeconds: 5 },
        status: "QUEUED",
        channel: "web",
      },
    });

    // 2. Unauthenticated and invalid payloads are rejected
    await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .send({ readings: [{ metric: "temperature_c", value: 65 }] })
      .expect(401);

    await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .set("Authorization", "Bearer pg_dev_invalidtoken")
      .send({ readings: [{ metric: "temperature_c", value: 65 }] })
      .expect(401);

    await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .set("Authorization", `Bearer ${deviceToken}`)
      .send({ readings: [] })
      .expect(400);

    // 3. Valid device ingest persists points, updates last-seen & status, and piggybacks queued commands
    const nominalIngest = await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .set("Authorization", `Bearer ${deviceToken}`)
      .send({
        readings: [
          { metric: "temperature_c", value: 68.4, unit: "°C" },
          { metric: "voltage_v", value: 3.31, unit: "V" },
        ],
      })
      .expect(200);

    expect(nominalIngest.body.accepted).toBe(2);
    expect(nominalIngest.body.deviceId).toBe(deviceId);
    expect(nominalIngest.body.deviceStatus).toBe("ONLINE");
    expect(nominalIngest.body.lastSeenAt).toBeTruthy();
    expect(nominalIngest.body.triggeredIncidents).toHaveLength(0);
    expect(nominalIngest.body.pendingCommands).toHaveLength(1);
    expect(nominalIngest.body.pendingCommands[0]).toMatchObject({
      id: queuedCmd.id,
      type: "SET_INTERVAL",
      status: "QUEUED",
      payload: { intervalSeconds: 5 },
    });

    const deviceAfterNominal = await ctx.prisma.client.device.findUniqueOrThrow({
      where: { id: deviceId },
    });
    expect(deviceAfterNominal.status).toBe("ONLINE");
    expect(deviceAfterNominal.lastSeenAt).not.toBeNull();

    // 4. Breaching telemetry (using metrics map format) triggers alert evaluation & deduplicates incidents
    const breach1 = await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .set("Authorization", `Bearer ${deviceToken}`)
      .send({
        metrics: { temperature_c: 81.2 },
        units: { temperature_c: "°C" },
      })
      .expect(200);

    expect(breach1.body.deviceStatus).toBe("DEGRADED");
    expect(breach1.body.triggeredIncidents).toHaveLength(1);
    expect(breach1.body.triggeredIncidents[0]).toMatchObject({
      deviceId,
      alertRuleId: rule.id,
      status: "OPEN",
      severity: "CRITICAL",
      observedValue: 81.2,
    });

    // Consecutive breach updates existing incident instead of creating duplicate flood
    const breach2 = await request(httpServer)
      .post("/api/v1/ingest/telemetry")
      .set("Authorization", `Bearer ${deviceToken}`)
      .send({
        readings: [{ metric: "temperature_c", value: 84.6, unit: "°C" }],
      })
      .expect(200);

    expect(breach2.body.triggeredIncidents).toHaveLength(1);
    expect(breach2.body.triggeredIncidents[0].id).toBe(
      breach1.body.triggeredIncidents[0].id,
    );
    expect(breach2.body.triggeredIncidents[0].observedValue).toBe(84.6);

    const openIncidentsCount = await ctx.prisma.client.incident.count({
      where: { workspaceId, deviceId, alertRuleId: rule.id },
    });
    expect(openIncidentsCount).toBe(1);

    // 5. Built-in Simulator RBAC + start/stop + fault scenario triggers in Demo Workspace
    const viewerAgent = request.agent(httpServer);
    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "sim-viewer@pulsegrid.dev",
        password: "password-viewer-123",
        name: "Sim Viewer",
      })
      .expect(201);

    await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .send({ email: "sim-viewer@pulsegrid.dev", role: "VIEWER" })
      .expect(201);

    // VIEWER can read status but cannot start/stop/trigger scenarios
    await viewerAgent
      .get(`/api/v1/workspaces/${workspaceId}/simulator/status`)
      .expect(200);
    await viewerAgent
      .post(`/api/v1/workspaces/${workspaceId}/simulator/start`)
      .send({})
      .expect(403);
    await viewerAgent
      .post(`/api/v1/workspaces/${workspaceId}/simulator/scenario`)
      .send({ scenario: "thermal_spike", deviceId })
      .expect(403);

    // Launch Demo Workspace and exercise simulator start, thermal_spike, signal_drop, recovery, and stop
    const demoAgent = request.agent(httpServer);
    const demoRes = await demoAgent.post("/api/v1/auth/demo").expect(200);
    const demoWorkspaceId = demoRes.body.activeWorkspaceId as string;

    const beforePoints = await ctx.prisma.client.telemetryPoint.count({
      where: { workspaceId: demoWorkspaceId },
    });

    const startRes = await demoAgent
      .post(`/api/v1/workspaces/${demoWorkspaceId}/simulator/start`)
      .send({ intervalMs: 5000 })
      .expect(200);
    expect(startRes.body.running).toBe(true);
    expect(startRes.body.tickCount).toBeGreaterThanOrEqual(1);
    expect(typeof startRes.body.autoStopAt).toBe("string");

    const afterStartPoints = await ctx.prisma.client.telemetryPoint.count({
      where: { workspaceId: demoWorkspaceId },
    });
    expect(afterStartPoints).toBeGreaterThan(beforePoints);

    // Trigger thermal spike on esp32-lab-02 -> breaches temperature_c > 75 rule via TelemetryIngestionService
    const spikeRes = await demoAgent
      .post(`/api/v1/workspaces/${demoWorkspaceId}/simulator/scenario`)
      .send({
        scenario: "thermal_spike",
        deviceSlug: "esp32-lab-02",
        durationTicks: 4,
      })
      .expect(200);

    expect(spikeRes.body.ingestResults).toHaveLength(1);
    expect(spikeRes.body.ingestResults[0].triggeredIncidents.length).toBeGreaterThanOrEqual(1);
    expect(spikeRes.body.ingestResults[0].triggeredIncidents[0].observedValue).toBeGreaterThan(75);
    expect(
      spikeRes.body.status.activeScenarios.some(
        (s: { scenario: string; deviceSlug: string }) =>
          s.scenario === "thermal_spike" && s.deviceSlug === "esp32-lab-02",
      ),
    ).toBe(true);

    // Trigger signal drop on esp32-rack-env
    const dropRes = await demoAgent
      .post(`/api/v1/workspaces/${demoWorkspaceId}/simulator/scenario`)
      .send({
        scenario: "signal_drop",
        deviceSlug: "esp32-rack-env",
      })
      .expect(200);
    expect(dropRes.body.ingestResults).toHaveLength(1);

    // Trigger recovery -> clears active scenarios
    const recoveryRes = await demoAgent
      .post(`/api/v1/workspaces/${demoWorkspaceId}/simulator/scenario`)
      .send({ scenario: "recovery" })
      .expect(200);
    expect(recoveryRes.body.status.activeScenarios).toHaveLength(0);

    // Stop simulator
    const stopRes = await demoAgent
      .post(`/api/v1/workspaces/${demoWorkspaceId}/simulator/stop`)
      .expect(200);
    expect(stopRes.body.running).toBe(false);
    expect(stopRes.body.autoStopAt).toBeNull();
  });

  it("TEST-telemetry-queries-and-sse: queries historical device and zone time windows with summary stats and streams workspace-scoped live SSE events", async () => {
    const httpServer = ctx.app.getHttpServer();

    // 1. Register two separate tenants (Workspace A and Workspace B)
    const userA = request.agent(httpServer);
    const regA = await userA
      .post("/api/v1/auth/register")
      .send({
        email: "stream-a@pulsegrid.dev",
        password: "password-stream-a",
        name: "Stream User A",
        workspaceName: "Tenant A Fleet",
      })
      .expect(201);
    const workspaceAId = regA.body.activeWorkspaceId as string;
    const cookieA = extractCookieHeader(regA.headers["set-cookie"]);

    const userB = request.agent(httpServer);
    const regB = await userB
      .post("/api/v1/auth/register")
      .send({
        email: "stream-b@pulsegrid.dev",
        password: "password-stream-b",
        name: "Stream User B",
        workspaceName: "Tenant B Fleet",
      })
      .expect(201);
    const workspaceBId = regB.body.activeWorkspaceId as string;

    // Create two devices in different zones in Workspace A, plus one in Workspace B
    const devRack = await userA
      .post(`/api/v1/workspaces/${workspaceAId}/devices`)
      .send({
        slug: "rack-node-01",
        name: "Rack Node 01",
        kind: "Proxmox Host",
        location: "Homelab Rack A",
      })
      .expect(201);
    const devRackId = devRack.body.id as string;

    const devBench = await userA
      .post(`/api/v1/workspaces/${workspaceAId}/devices`)
      .send({
        slug: "bench-sensor-01",
        name: "Bench Sensor 01",
        kind: "ESP32-S3 Sensor",
        location: "Bench Enclosure",
      })
      .expect(201);
    const devBenchId = devBench.body.id as string;

    const devB = await userB
      .post(`/api/v1/workspaces/${workspaceBId}/devices`)
      .send({
        slug: "tenant-b-node",
        name: "Tenant B Node",
        kind: "ESP32-S3 Sensor",
        location: "Secret Lab",
      })
      .expect(201);
    const devBId = devB.body.id as string;

    // Seed points spanning 10m, 40m, 3h, and 12h ago in Workspace A
    const now = Date.now();
    await ctx.prisma.client.telemetryPoint.createMany({
      data: [
        {
          workspaceId: workspaceAId,
          deviceId: devRackId,
          metric: "cpu_temp_c",
          value: 50,
          unit: "°C",
          recordedAt: new Date(now - 12 * 60 * 60 * 1000), // 12h ago (24h only)
        },
        {
          workspaceId: workspaceAId,
          deviceId: devRackId,
          metric: "cpu_temp_c",
          value: 54,
          unit: "°C",
          recordedAt: new Date(now - 3 * 60 * 60 * 1000), // 3h ago (6h, 24h)
        },
        {
          workspaceId: workspaceAId,
          deviceId: devRackId,
          metric: "cpu_temp_c",
          value: 58,
          unit: "°C",
          recordedAt: new Date(now - 40 * 60 * 1000), // 40m ago (1h, 6h, 24h)
        },
        {
          workspaceId: workspaceAId,
          deviceId: devRackId,
          metric: "cpu_temp_c",
          value: 62,
          unit: "°C",
          recordedAt: new Date(now - 10 * 60 * 1000), // 10m ago (15m, 1h, 6h, 24h)
        },
        {
          workspaceId: workspaceAId,
          deviceId: devBenchId,
          metric: "temperature_c",
          value: 71,
          unit: "°C",
          recordedAt: new Date(now - 5 * 60 * 1000), // 5m ago
        },
      ],
    });

    // 2. Verify selectable time-window queries (15m, 1h, 6h, 24h) return chronological points + accurate stats
    const q15m = await userA
      .get(
        `/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/telemetry?window=15m`,
      )
      .expect(200);
    expect(q15m.body.points.map((p: { value: number }) => p.value)).toEqual([62]);
    expect(q15m.body.summary[0]).toMatchObject({
      metric: "cpu_temp_c",
      count: 1,
      min: 62,
      max: 62,
      avg: 62,
      latest: 62,
    });

    const q6h = await userA
      .get(
        `/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/telemetry?window=6h`,
      )
      .expect(200);
    expect(q6h.body.points.map((p: { value: number }) => p.value)).toEqual([
      54, 58, 62,
    ]);
    expect(q6h.body.summary[0]).toMatchObject({
      metric: "cpu_temp_c",
      count: 3,
      min: 54,
      max: 62,
      avg: 58,
      latest: 62,
    });

    const q24h = await userA
      .get(
        `/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/telemetry?window=24h`,
      )
      .expect(200);
    expect(q24h.body.points.map((p: { value: number }) => p.value)).toEqual([
      50, 54, 58, 62,
    ]);

    // Custom zoomed [from, to] range query
    const zoomFrom = new Date(now - 4 * 60 * 60 * 1000).toISOString();
    const zoomTo = new Date(now - 30 * 60 * 1000).toISOString();
    const qZoom = await userA
      .get(
        `/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/telemetry?from=${encodeURIComponent(zoomFrom)}&to=${encodeURIComponent(zoomTo)}`,
      )
      .expect(200);
    expect(qZoom.body.window).toBeNull();
    expect(qZoom.body.points.map((p: { value: number }) => p.value)).toEqual([
      54, 58,
    ]);

    // Zone (location) query filters strictly to devices in that zone
    const qZone = await userA
      .get(
        `/api/v1/workspaces/${workspaceAId}/telemetry?window=6h&location=${encodeURIComponent("Bench Enclosure")}`,
      )
      .expect(200);
    expect(qZone.body.points).toHaveLength(1);
    expect(qZone.body.points[0].deviceId).toBe(devBenchId);
    expect(qZone.body.points[0].metric).toBe("temperature_c");

    // Device context endpoint returns device, alertRules, incidents, latestMetrics
    const devCtx = await userA
      .get(`/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/context`)
      .expect(200);
    expect(devCtx.body.device.id).toBe(devRackId);
    expect(devCtx.body.latestMetrics).toHaveLength(1);
    expect(devCtx.body.latestMetrics[0].value).toBe(62);

    // Cross-workspace telemetry query is blocked
    await userA
      .get(`/api/v1/workspaces/${workspaceBId}/telemetry?window=6h`)
      .expect(403);
    await userA
      .get(`/api/v1/workspaces/${workspaceAId}/devices/${devBId}/telemetry`)
      .expect(404);

    // 2b. High-density uneven multi-series query exceeding `limit` preserves full window span,
    //     spike extrema, exact raw stats, and deterministic (deviceSlug, metric) ordering.
    const fiveHoursAgo = new Date(now - 5 * 60 * 60 * 1000);
    const burstPoints: Array<{
      workspaceId: string;
      deviceId: string;
      metric: string;
      value: number;
      unit: string;
      recordedAt: Date;
    }> = [
      {
        workspaceId: workspaceAId,
        deviceId: devBenchId,
        metric: "temperature_c",
        value: 65,
        unit: "°C",
        recordedAt: fiveHoursAgo,
      },
    ];
    for (let i = 0; i < 60; i += 1) {
      const ts = new Date(now - (60 - i) * 2500);
      burstPoints.push(
        {
          workspaceId: workspaceAId,
          deviceId: devRackId,
          metric: "cpu_temp_c",
          value: 55 + (i % 5),
          unit: "°C",
          recordedAt: ts,
        },
        {
          workspaceId: workspaceAId,
          deviceId: devBenchId,
          metric: "temperature_c",
          value: i === 25 ? 96.5 : 70 + (i % 4),
          unit: "°C",
          recordedAt: ts,
        },
      );
    }
    await ctx.prisma.client.telemetryPoint.createMany({ data: burstPoints });

    const qAllZonesCapped = await userA
      .get(`/api/v1/workspaces/${workspaceAId}/telemetry?window=6h&limit=40`)
      .expect(200);

    const allSeries = qAllZonesCapped.body.series as Array<{
      deviceId: string;
      deviceSlug: string;
      metric: string;
      stats: { count: number; min: number; max: number };
      points: Array<{ value: number; recordedAt: string }>;
    }>;
    expect(allSeries.map((s) => `${s.deviceSlug}:${s.metric}`)).toEqual([
      "bench-sensor-01:temperature_c",
      "rack-node-01:cpu_temp_c",
    ]);

    const benchSeries = allSeries[0]!;
    const rackSeries = allSeries[1]!;

    // Both series keep their oldest in-window historical point despite dense recent bursts
    expect(Date.parse(benchSeries.points[0]!.recordedAt)).toBe(
      fiveHoursAgo.getTime(),
    );
    expect(Date.parse(rackSeries.points[0]!.recordedAt)).toBe(
      now - 3 * 60 * 60 * 1000,
    );
    // Min/max downsampling preserves the 96.5 spike and exact raw counts
    expect(benchSeries.points.some((p) => p.value === 96.5)).toBe(true);
    expect(benchSeries.stats.max).toBe(96.5);
    expect(benchSeries.stats.count).toBe(62);
    expect(rackSeries.stats.count).toBe(63);
    expect(qAllZonesCapped.body.points.length).toBeLessThanOrEqual(40);

    // 3. Verify live SSE stream auth, strict workspace isolation, and real-time event delivery
    await request(httpServer)
      .get(`/api/v1/stream?workspaceId=${workspaceAId}`)
      .expect(401);

    await userA
      .get(`/api/v1/stream?workspaceId=${workspaceBId}`)
      .expect(403);

    // Create API keys for Workspace A and Workspace B devices + alert rule in Workspace A
    const keyA = await userA
      .post(`/api/v1/workspaces/${workspaceAId}/devices/${devRackId}/keys`)
      .send({ name: "Key A" })
      .expect(201);
    const keyB = await userB
      .post(`/api/v1/workspaces/${workspaceBId}/devices/${devBId}/keys`)
      .send({ name: "Key B" })
      .expect(201);

    await ctx.prisma.client.alertRule.create({
      data: {
        workspaceId: workspaceAId,
        deviceId: devRackId,
        name: "Rack Thermal Alert",
        metric: "cpu_temp_c",
        operator: "GT",
        threshold: 70,
        severity: "WARNING",
        enabled: true,
      },
    });

    // Listen on an ephemeral local port to test real chunked HTTP SSE streaming
    await ctx.app.listen(0, "127.0.0.1");
    const baseUrl = await ctx.app.getUrl();

    const sse = await openSseReader(
      `${baseUrl}/api/v1/stream?workspaceId=${workspaceAId}`,
      cookieA,
    );

    try {
      const connectedEvt = await sse.nextEvent();
      expect(connectedEvt.type).toBe("connected");
      expect(connectedEvt.workspaceId).toBe(workspaceAId);

      // Ingest on Workspace B first — must NEVER leak into Workspace A's SSE stream
      await request(httpServer)
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${keyB.body.plaintextKey as string}`)
        .send({
          readings: [{ metric: "temperature_c", value: 99.9, unit: "°C" }],
        })
        .expect(200);

      // Ingest breaching telemetry on Workspace A — triggers telemetry.ingested + incident.updated
      await request(httpServer)
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${keyA.body.plaintextKey as string}`)
        .send({
          readings: [{ metric: "cpu_temp_c", value: 78.5, unit: "°C" }],
        })
        .expect(200);

      // Also publish a command.updated event on Workspace A to verify command transition streaming
      const eventBus = ctx.app.get(WorkspaceEventBus);
      eventBus.publish({
        type: "command.updated",
        workspaceId: workspaceAId,
        deviceId: devRackId,
        command: {
          id: "cmd_test_1",
          type: "REBOOT",
          payload: null,
          status: "ACKED",
          createdAt: new Date().toISOString(),
        },
      });

      const received: WorkspaceStreamEvent[] = [];
      for (let i = 0; i < 4; i += 1) {
        const evt = await sse.nextEvent();
        received.push(evt);
        if (
          received.some((e) => e.type === "telemetry.ingested") &&
          received.some((e) => e.type === "incident.updated") &&
          received.some((e) => e.type === "command.updated")
        ) {
          break;
        }
      }

      // Every received event must belong strictly to Workspace A (zero Workspace B leakage)
      for (const evt of received) {
        expect(evt.workspaceId).toBe(workspaceAId);
      }

      const telemetryEvt = received.find((e) => e.type === "telemetry.ingested");
      expect(telemetryEvt).toBeDefined();
      if (telemetryEvt?.type === "telemetry.ingested") {
        expect(telemetryEvt.deviceId).toBe(devRackId);
        expect(telemetryEvt.points[0]?.value).toBe(78.5);
      }

      const incidentEvt = received.find((e) => e.type === "incident.updated");
      expect(incidentEvt).toBeDefined();
      if (incidentEvt?.type === "incident.updated") {
        expect(incidentEvt.action).toBe("opened");
        expect(incidentEvt.incident.observedValue).toBe(78.5);
      }

      const commandEvt = received.find((e) => e.type === "command.updated");
      expect(commandEvt).toBeDefined();
      if (commandEvt?.type === "command.updated") {
        expect(commandEvt.command.status).toBe("ACKED");
      }
    } finally {
      await sse.close();
    }
  });
});
