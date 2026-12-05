import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";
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

  const close = async () => {
    controller.abort();
    await reader.cancel().catch(() => {});
  };

  return { nextEvent, close };
}

describe("Phase 4 — Alert Rules, Incidents & Remote Command Queue", () => {
  let ctx: TestAppContext;
  let baseUrl: string;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0, "127.0.0.1");
    baseUrl = await ctx.app.getUrl();
  });

  beforeEach(async () => {
    await ctx.resetDatabase();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("TEST-alerts-and-incidents: manages threshold alert rules with RBAC and isolation, deduplicates breaching telemetry into incidents, and enforces audited OPEN -> ACKNOWLEDGED -> RESOLVED transitions", async () => {
    // 1. Register OWNER in Workspace A, VIEWER in Workspace A, and OWNER in Workspace B
    const ownerAgent = request.agent(ctx.app.getHttpServer());
    const ownerReg = await ownerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "alerts-owner@pulsegrid.dev",
        password: "strong-password-123",
        name: "Alerts Owner",
        workspaceName: "Alpha Lab",
      })
      .expect(201);
    const workspaceAId = ownerReg.body.activeWorkspaceId as string;
    const ownerUserId = ownerReg.body.user.id as string;
    const ownerCookies = extractCookieHeader(ownerReg.headers["set-cookie"]);

    const viewerAgent = request.agent(ctx.app.getHttpServer());
    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "alerts-viewer@pulsegrid.dev",
        password: "strong-password-123",
        name: "Alerts Viewer",
      })
      .expect(201);

    await ownerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/members`)
      .send({ email: "alerts-viewer@pulsegrid.dev", role: "VIEWER" })
      .expect(201);

    const otherAgent = request.agent(ctx.app.getHttpServer());
    const otherReg = await otherAgent
      .post("/api/v1/auth/register")
      .send({
        email: "alerts-other@pulsegrid.dev",
        password: "strong-password-123",
        name: "Other Tenant",
        workspaceName: "Beta Lab",
      })
      .expect(201);
    const workspaceBId = otherReg.body.activeWorkspaceId as string;

    // 2. Create device + API key in Workspace A
    const devRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/devices`)
      .send({
        slug: "esp32-lab-02",
        name: "esp32-lab-02",
        kind: "ESP32-S3 Sensor",
        location: "Bench Enclosure",
      })
      .expect(201);
    const deviceId = devRes.body.id as string;

    const keyRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/devices/${deviceId}/keys`)
      .send({ name: "Ingest Key" })
      .expect(201);
    const deviceKey = keyRes.body.plaintextKey as string;

    // 3. RBAC & cross-workspace enforcement on Alert Rules CRUD
    await viewerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/alert-rules`)
      .send({
        name: "Forbidden Rule",
        metric: "temperature_c",
        operator: "GT",
        threshold: 75,
      })
      .expect(403);

    const createdRuleRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/alert-rules`)
      .send({
        name: "Bench Thermal Limit",
        deviceId,
        metric: "temperature_c",
        operator: "GT",
        threshold: 75,
        severity: "CRITICAL",
      })
      .expect(201);
    const ruleId = createdRuleRes.body.id as string;
    expect(createdRuleRes.body).toMatchObject({
      name: "Bench Thermal Limit",
      deviceId,
      deviceSlug: "esp32-lab-02",
      metric: "temperature_c",
      operator: "GT",
      threshold: 75,
      severity: "CRITICAL",
      enabled: true,
    });

    // Cross-workspace tenant cannot read or mutate Workspace A's rule
    await otherAgent
      .get(`/api/v1/workspaces/${workspaceAId}/alert-rules`)
      .expect(403);
    await otherAgent
      .get(`/api/v1/workspaces/${workspaceBId}/alert-rules/${ruleId}`)
      .expect(404);

    // VIEWER can read alert rules
    const listRulesRes = await viewerAgent
      .get(`/api/v1/workspaces/${workspaceAId}/alert-rules`)
      .expect(200);
    expect(listRulesRes.body).toHaveLength(1);

    // Create a paused (disabled) rule to verify disabled rules never trigger
    const pausedRuleRes = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceAId}/alert-rules`)
      .send({
        name: "Paused Voltage Check",
        metric: "voltage_v",
        operator: "LT",
        threshold: 3.1,
        severity: "WARNING",
        enabled: false,
      })
      .expect(201);
    const pausedRuleId = pausedRuleRes.body.id as string;

    // 4. Open SSE stream on Workspace A to verify real-time incident lifecycle events
    const sse = await openSseReader(
      `${baseUrl}/api/v1/stream?workspaceId=${workspaceAId}`,
      ownerCookies,
    );

    try {
      const connected = await sse.nextEvent();
      expect(connected.type).toBe("connected");

      // 5. Two consecutive breaching readings open EXACTLY ONE OPEN incident and update observedValue
      const ingest1 = await request(ctx.app.getHttpServer())
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${deviceKey}`)
        .send({
          readings: [
            { metric: "temperature_c", value: 76.4, unit: "°C" },
            { metric: "voltage_v", value: 2.9, unit: "V" }, // disabled rule should NOT fire
          ],
        })
        .expect(200);

      expect(ingest1.body.triggeredIncidents).toHaveLength(1);
      expect(ingest1.body.deviceStatus).toBe("DEGRADED");
      const incidentId = ingest1.body.triggeredIncidents[0].id as string;
      expect(ingest1.body.triggeredIncidents[0]).toMatchObject({
        status: "OPEN",
        severity: "CRITICAL",
        observedValue: 76.4,
      });

      const ingest2 = await request(ctx.app.getHttpServer())
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${deviceKey}`)
        .send({
          readings: [{ metric: "temperature_c", value: 77.1, unit: "°C" }],
        })
        .expect(200);

      expect(ingest2.body.triggeredIncidents).toHaveLength(1);
      expect(ingest2.body.triggeredIncidents[0].id).toBe(incidentId);
      expect(ingest2.body.triggeredIncidents[0].observedValue).toBe(77.1);

      const allIncidents = await ownerAgent
        .get(`/api/v1/workspaces/${workspaceAId}/incidents`)
        .expect(200);
      expect(allIncidents.body).toHaveLength(1);

      // 6. VIEWER cannot acknowledge or resolve incidents
      await viewerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/acknowledge`,
        )
        .send({ note: "Should be denied" })
        .expect(403);

      // 7. OWNER acknowledges OPEN -> ACKNOWLEDGED with note
      const ackRes = await ownerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/acknowledge`,
        )
        .send({ note: "Inspecting enclosure fan curve" })
        .expect(200);
      expect(ackRes.body.status).toBe("ACKNOWLEDGED");
      expect(ackRes.body.acknowledgedAt).toBeTruthy();

      // Re-acknowledging an already ACKNOWLEDGED incident is rejected (409)
      await ownerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/acknowledge`,
        )
        .send({})
        .expect(409);

      // Consecutive breaching reading while ACKNOWLEDGED still deduplicates without opening a 2nd incident
      await request(ctx.app.getHttpServer())
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${deviceKey}`)
        .send({
          readings: [{ metric: "temperature_c", value: 78.2, unit: "°C" }],
        })
        .expect(200);
      const afterAckIngest = await ownerAgent
        .get(`/api/v1/workspaces/${workspaceAId}/incidents`)
        .expect(200);
      expect(afterAckIngest.body).toHaveLength(1);
      expect(afterAckIngest.body[0].observedValue).toBe(78.2);
      expect(afterAckIngest.body[0].status).toBe("ACKNOWLEDGED");

      // 8. OWNER resolves ACKNOWLEDGED -> RESOLVED; device returns to ONLINE
      const resolveRes = await ownerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/resolve`,
        )
        .send({ note: "Cooling restored" })
        .expect(200);
      expect(resolveRes.body.status).toBe("RESOLVED");
      expect(resolveRes.body.resolvedAt).toBeTruthy();

      // Backward or duplicate transitions from terminal RESOLVED state are rejected (409)
      await ownerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/acknowledge`,
        )
        .send({})
        .expect(409);
      await ownerAgent
        .post(
          `/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/resolve`,
        )
        .send({})
        .expect(409);

      // Device status automatically recovered to ONLINE
      const deviceAfterResolve = await ownerAgent
        .get(`/api/v1/workspaces/${workspaceAId}/devices/${deviceId}`)
        .expect(200);
      expect(deviceAfterResolve.body.status).toBe("ONLINE");

      // 9. Verify immutable audit trail captures actor, channel, timestamp, previous/next state, and notes
      const auditRes = await viewerAgent
        .get(`/api/v1/workspaces/${workspaceAId}/incidents/${incidentId}/audit`)
        .expect(200);
      expect(auditRes.body).toHaveLength(3);
      const actions = auditRes.body.map((e: { action: string }) => e.action);
      expect(actions).toEqual([
        "incident.resolved",
        "incident.acknowledged",
        "incident.opened",
      ]);
      expect(auditRes.body[0]).toMatchObject({
        actorUserId: ownerUserId,
        channel: "web",
        metadata: {
          previousStatus: "ACKNOWLEDGED",
          nextStatus: "RESOLVED",
          note: "Cooling restored",
        },
      });
      expect(auditRes.body[1]).toMatchObject({
        actorUserId: ownerUserId,
        channel: "web",
        metadata: {
          previousStatus: "OPEN",
          nextStatus: "ACKNOWLEDGED",
          note: "Inspecting enclosure fan curve",
        },
      });

      // 10. Update and delete alert rules
      const updatedRule = await ownerAgent
        .patch(`/api/v1/workspaces/${workspaceAId}/alert-rules/${ruleId}`)
        .send({ threshold: 80, enabled: false })
        .expect(200);
      expect(updatedRule.body.threshold).toBe(80);
      expect(updatedRule.body.enabled).toBe(false);

      await ownerAgent
        .delete(`/api/v1/workspaces/${workspaceAId}/alert-rules/${pausedRuleId}`)
        .expect(204);

      // Collect SSE events and confirm incident lifecycle + alert_rule.updated arrived
      const events: WorkspaceStreamEvent[] = [];
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const hasResolved = events.some(
          (e) => e.type === "incident.updated" && e.action === "resolved",
        );
        const hasRuleDeleted = events.some(
          (e) => e.type === "alert_rule.updated" && e.action === "deleted",
        );
        if (hasResolved && hasRuleDeleted) break;
        events.push(await sse.nextEvent(2000));
      }

      expect(
        events.some(
          (e) => e.type === "incident.updated" && e.action === "acknowledged",
        ),
      ).toBe(true);
      expect(
        events.some(
          (e) => e.type === "incident.updated" && e.action === "resolved",
        ),
      ).toBe(true);
      expect(
        events.some(
          (e) => e.type === "alert_rule.updated" && e.action === "deleted",
        ),
      ).toBe(true);
    } finally {
      await sse.close();
    }
  });

  it("TEST-remote-command-queue: enforces validated QUEUED -> ACKED -> EXECUTED/FAILED state machine with piggybacked delivery, device poll/ack/complete endpoints, RBAC, and audit logs", async () => {
    // 1. Register OWNER + VIEWER in Workspace A and create two devices with API keys
    const ownerAgent = request.agent(ctx.app.getHttpServer());
    const ownerReg = await ownerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "cmd-owner@pulsegrid.dev",
        password: "strong-password-123",
        name: "Command Owner",
        workspaceName: "Command Fleet",
      })
      .expect(201);
    const workspaceId = ownerReg.body.activeWorkspaceId as string;
    const ownerUserId = ownerReg.body.user.id as string;
    const ownerCookies = extractCookieHeader(ownerReg.headers["set-cookie"]);

    const viewerAgent = request.agent(ctx.app.getHttpServer());
    await viewerAgent
      .post("/api/v1/auth/register")
      .send({
        email: "cmd-viewer@pulsegrid.dev",
        password: "strong-password-123",
        name: "Command Viewer",
      })
      .expect(201);
    await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .send({ email: "cmd-viewer@pulsegrid.dev", role: "VIEWER" })
      .expect(201);

    const dev1Res = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices`)
      .send({
        slug: "esp32-cmd-01",
        name: "esp32-cmd-01",
        kind: "ESP32-S3",
        location: "Rack A",
      })
      .expect(201);
    const device1Id = dev1Res.body.id as string;

    const dev2Res = await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices`)
      .send({
        slug: "esp32-cmd-02",
        name: "esp32-cmd-02",
        kind: "ESP32-S3",
        location: "Rack B",
      })
      .expect(201);
    const device2Id = dev2Res.body.id as string;

    const key1 = (
      await ownerAgent
        .post(`/api/v1/workspaces/${workspaceId}/devices/${device1Id}/keys`)
        .send({ name: "Device 1 Key" })
        .expect(201)
    ).body.plaintextKey as string;

    const key2 = (
      await ownerAgent
        .post(`/api/v1/workspaces/${workspaceId}/devices/${device2Id}/keys`)
        .send({ name: "Device 2 Key" })
        .expect(201)
    ).body.plaintextKey as string;

    // 2. RBAC & payload validation on command enqueue
    await viewerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices/${device1Id}/commands`)
      .send({ type: "REBOOT" })
      .expect(403);

    await ownerAgent
      .post(`/api/v1/workspaces/${workspaceId}/devices/${device1Id}/commands`)
      .send({ type: "SET_INTERVAL", payload: { intervalSeconds: -5 } })
      .expect(400);

    // 3. Open SSE stream to confirm command.updated live transitions
    const sse = await openSseReader(
      `${baseUrl}/api/v1/stream?workspaceId=${workspaceId}`,
      ownerCookies,
    );

    try {
      const connected = await sse.nextEvent();
      expect(connected.type).toBe("connected");

      // 4. Queue REBOOT and SET_INTERVAL commands for device 1
      const rebootRes = await ownerAgent
        .post(`/api/v1/workspaces/${workspaceId}/devices/${device1Id}/commands`)
        .send({ type: "REBOOT", payload: { reason: "Thermal recovery" } })
        .expect(201);
      const rebootId = rebootRes.body.id as string;
      expect(rebootRes.body).toMatchObject({
        type: "REBOOT",
        status: "QUEUED",
        channel: "web",
        requestedByUserId: ownerUserId,
      });

      const intervalRes = await ownerAgent
        .post(`/api/v1/workspaces/${workspaceId}/devices/${device1Id}/commands`)
        .send({ type: "SET_INTERVAL", payload: { intervalSeconds: 15 } })
        .expect(201);
      const intervalId = intervalRes.body.id as string;

      // 5. Piggybacked delivery on telemetry POST returns both QUEUED commands
      const ingestRes = await request(ctx.app.getHttpServer())
        .post("/api/v1/ingest/telemetry")
        .set("Authorization", `Bearer ${key1}`)
        .send({
          readings: [{ metric: "temperature_c", value: 55.2, unit: "°C" }],
        })
        .expect(200);
      expect(
        ingestRes.body.pendingCommands.map((c: { id: string }) => c.id),
      ).toEqual([rebootId, intervalId]);

      // 6. Dedicated device poll endpoint also returns pending QUEUED commands
      const pollRes = await request(ctx.app.getHttpServer())
        .get("/api/v1/device/commands/pending")
        .set("Authorization", `Bearer ${key1}`)
        .expect(200);
      expect(pollRes.body).toHaveLength(2);

      // Device 2 cannot poll or acknowledge Device 1's commands
      const pollDev2 = await request(ctx.app.getHttpServer())
        .get("/api/v1/device/commands/pending")
        .set("Authorization", `Bearer ${key2}`)
        .expect(200);
      expect(pollDev2.body).toHaveLength(0);

      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/ack`)
        .set("Authorization", `Bearer ${key2}`)
        .send({})
        .expect(404);

      // Skipping ACKED (QUEUED -> EXECUTED directly) is rejected (409)
      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/complete`)
        .set("Authorization", `Bearer ${key1}`)
        .send({ status: "EXECUTED", result: { ok: true } })
        .expect(409);

      // 7. Device 1 acknowledges REBOOT (QUEUED -> ACKED) and completes (ACKED -> EXECUTED)
      const ackReboot = await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/ack`)
        .set("Authorization", `Bearer ${key1}`)
        .send({ message: "Reboot scheduled in 1s" })
        .expect(200);
      expect(ackReboot.body.status).toBe("ACKED");
      expect(ackReboot.body.ackedAt).toBeTruthy();

      const execReboot = await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/complete`)
        .set("Authorization", `Bearer ${key1}`)
        .send({ status: "EXECUTED", result: { ok: true, uptimeSeconds: 2 } })
        .expect(200);
      expect(execReboot.body.status).toBe("EXECUTED");
      expect(execReboot.body.completedAt).toBeTruthy();
      expect(execReboot.body.result).toEqual({ ok: true, uptimeSeconds: 2 });

      // 8. Terminal state guard: reverting EXECUTED -> ACKED or re-completing is rejected (409)
      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/ack`)
        .set("Authorization", `Bearer ${key1}`)
        .send({})
        .expect(409);

      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${rebootId}/complete`)
        .set("Authorization", `Bearer ${key1}`)
        .send({ status: "FAILED", errorMessage: "Late error" })
        .expect(409);

      // Confirm REBOOT remains EXECUTED
      const fetchedReboot = await viewerAgent
        .get(`/api/v1/workspaces/${workspaceId}/commands/${rebootId}`)
        .expect(200);
      expect(fetchedReboot.body.status).toBe("EXECUTED");

      // 9. Second command transitions QUEUED -> ACKED -> FAILED and terminal guard holds
      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${intervalId}/ack`)
        .set("Authorization", `Bearer ${key1}`)
        .send({})
        .expect(200);

      const failInterval = await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${intervalId}/complete`)
        .set("Authorization", `Bearer ${key1}`)
        .send({ status: "FAILED", errorMessage: "Flash write protected" })
        .expect(200);
      expect(failInterval.body.status).toBe("FAILED");
      expect(failInterval.body.errorMessage).toBe("Flash write protected");

      await request(ctx.app.getHttpServer())
        .post(`/api/v1/device/commands/${intervalId}/ack`)
        .set("Authorization", `Bearer ${key1}`)
        .send({})
        .expect(409);

      // Pending poll is now empty
      const emptyPoll = await request(ctx.app.getHttpServer())
        .get("/api/v1/device/commands/pending")
        .set("Authorization", `Bearer ${key1}`)
        .expect(200);
      expect(emptyPoll.body).toHaveLength(0);

      // 10. Immutable audit trail recorded dispatch, ack, and completion
      const auditRes = await viewerAgent
        .get(`/api/v1/workspaces/${workspaceId}/commands/${rebootId}/audit`)
        .expect(200);
      expect(auditRes.body.map((e: { action: string }) => e.action)).toEqual([
        "command.executed",
        "command.acked",
        "command.queued",
      ]);
      expect(auditRes.body[2]).toMatchObject({
        actorUserId: ownerUserId,
        channel: "web",
        metadata: { nextStatus: "QUEUED", type: "REBOOT" },
      });
      expect(auditRes.body[0]).toMatchObject({
        actorDeviceId: device1Id,
        channel: "device",
        metadata: { previousStatus: "ACKED", nextStatus: "EXECUTED" },
      });

      // 11. SSE emitted live command.updated transitions
      const events: WorkspaceStreamEvent[] = [];
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const hasExecuted = events.some(
          (e) =>
            e.type === "command.updated" &&
            e.command.id === rebootId &&
            e.command.status === "EXECUTED",
        );
        const hasFailed = events.some(
          (e) =>
            e.type === "command.updated" &&
            e.command.id === intervalId &&
            e.command.status === "FAILED",
        );
        if (hasExecuted && hasFailed) break;
        events.push(await sse.nextEvent(2000));
      }

      expect(
        events.some(
          (e) =>
            e.type === "command.updated" &&
            e.command.id === rebootId &&
            e.command.status === "EXECUTED",
        ),
      ).toBe(true);
      expect(
        events.some(
          (e) =>
            e.type === "command.updated" &&
            e.command.id === intervalId &&
            e.command.status === "FAILED",
        ),
      ).toBe(true);
    } finally {
      await sse.close();
    }
  });
});
