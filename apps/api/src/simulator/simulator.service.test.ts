import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditService } from "../audit/audit.service.js";
import type { CommandsService } from "../commands/commands.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";
import type { TelemetryIngestionService } from "../telemetry/telemetry-ingestion.service.js";
import {
  DEFAULT_AUTO_STOP_MS,
  SimulatorService,
} from "./simulator.service.js";

function createTestHarness() {
  const prisma = {
    client: {
      device: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dev_1",
            slug: "esp32-lab-02",
            status: "ONLINE",
          },
        ]),
      },
    },
  } as unknown as PrismaService;

  const ingestionService = {
    ingest: vi.fn().mockResolvedValue({
      deviceId: "dev_1",
      workspaceId: "ws_1",
      accepted: 3,
      deviceStatus: "ONLINE",
      lastSeenAt: "2026-06-01T12:00:00.000Z",
      triggeredIncidents: [],
      pendingCommands: [],
    }),
  } as unknown as TelemetryIngestionService;

  const commandsService = {
    advanceSimulatedCommandsForDevice: vi.fn().mockResolvedValue(undefined),
  } as unknown as CommandsService;

  const eventBus = {
    publish: vi.fn(),
  } as unknown as WorkspaceEventBus;

  const auditService = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;

  const service = new SimulatorService(
    prisma,
    ingestionService,
    commandsService,
    eventBus,
    auditService,
  );

  return {
    service,
    ingestionService,
    eventBus,
    auditService,
  };
}

describe("SimulatorService auto-stop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("TEST-simulator-auto-stop: automatically stops a running simulator after 10 minutes, records a system audit event, and broadcasts stopped status", async () => {
    const { service, ingestionService, eventBus, auditService } =
      createTestHarness();

    const started = await service.start("ws_1", "user_1", {
      intervalMs: 60_000,
    });

    expect(DEFAULT_AUTO_STOP_MS).toBe(10 * 60 * 1000);
    expect(started.running).toBe(true);
    expect(started.autoStopAt).toBe("2026-06-01T12:10:00.000Z");

    // Still running just before the 10-minute mark
    await vi.advanceTimersByTimeAsync(9 * 60 * 1000 + 59_000);
    expect(service.getStatus("ws_1").running).toBe(true);

    // Crossing the 10-minute mark triggers automatic stop
    await vi.advanceTimersByTimeAsync(1000);

    const stoppedStatus = service.getStatus("ws_1");
    expect(stoppedStatus.running).toBe(false);
    expect(stoppedStatus.autoStopAt).toBeNull();

    const ingestCallsAtStop = vi.mocked(ingestionService.ingest).mock.calls
      .length;

    // No further ticks fire after auto-stop
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    expect(vi.mocked(ingestionService.ingest).mock.calls.length).toBe(
      ingestCallsAtStop,
    );

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws_1",
        actorUserId: null,
        channel: "system",
        action: "simulator.auto_stopped",
        targetType: "simulator",
        targetId: "ws_1",
        metadata: expect.objectContaining({
          autoStopMs: DEFAULT_AUTO_STOP_MS,
        }),
      }),
    );

    const publishedEvents = vi.mocked(eventBus.publish).mock.calls.map(
      (call) => call[0],
    );
    const lastEvent = publishedEvents[publishedEvents.length - 1];
    expect(lastEvent).toMatchObject({
      type: "simulator.updated",
      workspaceId: "ws_1",
      simulator: {
        running: false,
        autoStopAt: null,
      },
    });

    service.onModuleDestroy();
  });

  it("resets the 10-minute auto-stop timer when restarted while running", async () => {
    const { service } = createTestHarness();

    await service.start("ws_1", "user_1", { intervalMs: 60_000 });
    await vi.advanceTimersByTimeAsync(6 * 60 * 1000);

    const restarted = await service.start("ws_1", "user_1", {
      intervalMs: 60_000,
    });
    expect(restarted.autoStopAt).toBe("2026-06-01T12:16:00.000Z");

    // Past the original 10-minute mark, still running because restart reset the timer
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(service.getStatus("ws_1").running).toBe(true);

    // 10 minutes after restart, stops automatically
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(service.getStatus("ws_1").running).toBe(false);
    expect(service.getStatus("ws_1").autoStopAt).toBeNull();

    service.onModuleDestroy();
  });

  it("cancels the auto-stop timer on manual stop without recording an auto-stop audit event", async () => {
    const { service, auditService } = createTestHarness();

    await service.start("ws_1", "user_1", { intervalMs: 60_000 });
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);

    const stopped = await service.stop("ws_1", "user_1");
    expect(stopped.running).toBe(false);
    expect(stopped.autoStopAt).toBeNull();

    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);

    const actions = vi
      .mocked(auditService.record)
      .mock.calls.map((call) => call[0].action);
    expect(actions).not.toContain("simulator.auto_stopped");

    service.onModuleDestroy();
  });
});
