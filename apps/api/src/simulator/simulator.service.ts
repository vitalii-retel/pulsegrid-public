import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
} from "@nestjs/common";
import type {
  AuditChannel,
  SimulatorActiveScenario,
  SimulatorScenario,
  SimulatorScenarioResult,
  SimulatorScenarioTriggerInput,
  SimulatorStartInput,
  SimulatorStatus,
  TelemetryIngestResponse,
  TelemetryReading,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import { CommandsService } from "../commands/commands.service.js";
import type { Device } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";
import { TelemetryIngestionService } from "../telemetry/telemetry-ingestion.service.js";

const DEFAULT_INTERVAL_MS = 2500;
const DEFAULT_SCENARIO_TICKS = 5;
export const DEFAULT_AUTO_STOP_MS = 10 * 60 * 1000;

interface MetricProfile {
  metric: string;
  unit: string;
  baseline: number;
  min: number;
  max: number;
  step: number;
  decimals: number;
}

interface ActiveScenarioState {
  scenario: Exclude<SimulatorScenario, "recovery">;
  deviceId: string;
  deviceSlug: string;
  remainingTicks: number;
  startedAt: Date;
}

interface WorkspaceSimulatorState {
  workspaceId: string;
  running: boolean;
  intervalMs: number;
  tickCount: number;
  lastTickAt: Date | null;
  autoStopAt: Date | null;
  timer: NodeJS.Timeout | null;
  autoStopTimer: NodeJS.Timeout | null;
  inFlight: boolean;
  activeScenarios: Map<string, ActiveScenarioState>;
  metricValues: Map<string, number>;
}

const SLUG_PROFILES: Record<string, readonly MetricProfile[]> = {
  "proxmox-node-01": [
    {
      metric: "cpu_temp_c",
      unit: "°C",
      baseline: 56.5,
      min: 44,
      max: 68,
      step: 1.4,
      decimals: 1,
    },
    {
      metric: "load_1m",
      unit: "",
      baseline: 1.35,
      min: 0.4,
      max: 3.2,
      step: 0.25,
      decimals: 2,
    },
  ],
  "esp32-lab-02": [
    {
      metric: "temperature_c",
      unit: "°C",
      baseline: 66.0,
      min: 58,
      max: 72,
      step: 1.5,
      decimals: 1,
    },
    {
      metric: "voltage_v",
      unit: "V",
      baseline: 3.3,
      min: 3.22,
      max: 3.36,
      step: 0.02,
      decimals: 2,
    },
    {
      metric: "rssi_dbm",
      unit: "dBm",
      baseline: -58,
      min: -68,
      max: -48,
      step: 2,
      decimals: 0,
    },
  ],
  "esp32-rack-env": [
    {
      metric: "intake_temp_c",
      unit: "°C",
      baseline: 30.8,
      min: 25,
      max: 34,
      step: 0.9,
      decimals: 1,
    },
    {
      metric: "rssi_dbm",
      unit: "dBm",
      baseline: -60,
      min: -70,
      max: -50,
      step: 2,
      decimals: 0,
    },
  ],
  "edge-gw-eu1": [
    {
      metric: "rtt_ms",
      unit: "ms",
      baseline: 11.8,
      min: 8.5,
      max: 19.5,
      step: 1.3,
      decimals: 1,
    },
  ],
};

const DEFAULT_PROFILES: readonly MetricProfile[] = [
  {
    metric: "temperature_c",
    unit: "°C",
    baseline: 42.0,
    min: 32,
    max: 58,
    step: 1.2,
    decimals: 1,
  },
  {
    metric: "voltage_v",
    unit: "V",
    baseline: 3.3,
    min: 3.2,
    max: 3.38,
    step: 0.02,
    decimals: 2,
  },
  {
    metric: "rssi_dbm",
    unit: "dBm",
    baseline: -62,
    min: -72,
    max: -50,
    step: 2,
    decimals: 0,
  },
];

function getProfilesForDevice(device: Pick<Device, "slug">): readonly MetricProfile[] {
  return SLUG_PROFILES[device.slug] ?? DEFAULT_PROFILES;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function scenarioDefaultSlug(scenario: SimulatorScenario): string | null {
  switch (scenario) {
    case "thermal_spike":
    case "voltage_sag":
      return "esp32-lab-02";
    case "signal_drop":
      return "esp32-rack-env";
    case "latency_spike":
      return "edge-gw-eu1";
    case "recovery":
      return null;
  }
}

@Injectable()
export class SimulatorService implements OnModuleDestroy {
  private readonly states = new Map<string, WorkspaceSimulatorState>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TelemetryIngestionService)
    private readonly ingestionService: TelemetryIngestionService,
    @Inject(CommandsService)
    private readonly commandsService: CommandsService,
    @Inject(WorkspaceEventBus) private readonly eventBus: WorkspaceEventBus,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  private clearTimers(state: WorkspaceSimulatorState): void {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    if (state.autoStopTimer) {
      clearTimeout(state.autoStopTimer);
      state.autoStopTimer = null;
    }
  }

  onModuleDestroy(): void {
    for (const state of this.states.values()) {
      this.clearTimers(state);
      state.running = false;
      state.autoStopAt = null;
    }
    this.states.clear();
  }

  private getOrCreateState(workspaceId: string): WorkspaceSimulatorState {
    let state = this.states.get(workspaceId);
    if (!state) {
      state = {
        workspaceId,
        running: false,
        intervalMs: DEFAULT_INTERVAL_MS,
        tickCount: 0,
        lastTickAt: null,
        autoStopAt: null,
        timer: null,
        autoStopTimer: null,
        inFlight: false,
        activeScenarios: new Map(),
        metricValues: new Map(),
      };
      this.states.set(workspaceId, state);
    }
    return state;
  }

  private toStatus(state: WorkspaceSimulatorState): SimulatorStatus {
    const activeScenarios: SimulatorActiveScenario[] = Array.from(
      state.activeScenarios.values(),
    ).map((entry) => ({
      scenario: entry.scenario,
      deviceId: entry.deviceId,
      deviceSlug: entry.deviceSlug,
      remainingTicks: entry.remainingTicks,
      startedAt: entry.startedAt.toISOString(),
    }));

    return {
      workspaceId: state.workspaceId,
      running: state.running,
      intervalMs: state.intervalMs,
      tickCount: state.tickCount,
      lastTickAt: state.lastTickAt ? state.lastTickAt.toISOString() : null,
      autoStopAt: state.autoStopAt ? state.autoStopAt.toISOString() : null,
      activeScenarios,
    };
  }

  private broadcastStatus(state: WorkspaceSimulatorState): SimulatorStatus {
    const status = this.toStatus(state);
    this.eventBus.publish({
      type: "simulator.updated",
      workspaceId: state.workspaceId,
      simulator: status,
    });
    return status;
  }

  getStatus(workspaceId: string): SimulatorStatus {
    const state = this.getOrCreateState(workspaceId);
    return this.toStatus(state);
  }

  async start(
    workspaceId: string,
    actorUserId: string,
    input: SimulatorStartInput = {},
    channel: AuditChannel = "web",
  ): Promise<SimulatorStatus> {
    const state = this.getOrCreateState(workspaceId);
    const intervalMs = input.intervalMs ?? state.intervalMs ?? DEFAULT_INTERVAL_MS;

    this.clearTimers(state);

    state.intervalMs = intervalMs;
    state.running = true;
    state.autoStopAt = new Date(Date.now() + DEFAULT_AUTO_STOP_MS);

    await this.runTick(workspaceId);

    if (state.running) {
      state.timer = setInterval(() => {
        void this.runTick(workspaceId).catch(() => {
          // Keep simulator resilient across transient tick errors
        });
      }, intervalMs);
      state.timer.unref?.();

      const remainingMs = Math.max(
        0,
        (state.autoStopAt?.getTime() ?? Date.now() + DEFAULT_AUTO_STOP_MS) -
          Date.now(),
      );
      state.autoStopTimer = setTimeout(() => {
        void this.autoStop(workspaceId).catch(() => {
          // Keep simulator cleanup resilient if audit logging fails
        });
      }, remainingMs);
      state.autoStopTimer.unref?.();
    }

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "simulator.started",
      targetType: "simulator",
      targetId: workspaceId,
      metadata: {
        intervalMs,
        autoStopAt: state.autoStopAt?.toISOString() ?? null,
      },
    });

    return this.broadcastStatus(state);
  }

  async stop(
    workspaceId: string,
    actorUserId: string,
    channel: AuditChannel = "web",
  ): Promise<SimulatorStatus> {
    const state = this.getOrCreateState(workspaceId);
    this.clearTimers(state);
    state.running = false;
    state.autoStopAt = null;

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "simulator.stopped",
      targetType: "simulator",
      targetId: workspaceId,
      metadata: { tickCount: state.tickCount },
    });

    return this.broadcastStatus(state);
  }

  private async autoStop(workspaceId: string): Promise<void> {
    const state = this.states.get(workspaceId);
    if (!state || !state.running) {
      return;
    }

    this.clearTimers(state);
    state.running = false;
    state.autoStopAt = null;
    this.broadcastStatus(state);

    await this.auditService.record({
      workspaceId,
      actorUserId: null,
      channel: "system",
      action: "simulator.auto_stopped",
      targetType: "simulator",
      targetId: workspaceId,
      metadata: {
        tickCount: state.tickCount,
        autoStopMs: DEFAULT_AUTO_STOP_MS,
      },
    });
  }

  async triggerScenario(
    workspaceId: string,
    actorUserId: string,
    input: SimulatorScenarioTriggerInput,
    channel: AuditChannel = "web",
  ): Promise<SimulatorScenarioResult> {
    const state = this.getOrCreateState(workspaceId);
    const devices = await this.prisma.client.device.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
    });

    if (devices.length === 0) {
      throw new BadRequestException(
        "Workspace has no devices to simulate telemetry for",
      );
    }

    let targetDevices: Device[];

    if (input.deviceId) {
      const found = devices.find((d) => d.id === input.deviceId);
      if (!found) {
        throw new NotFoundException("Device not found in this workspace");
      }
      targetDevices = [found];
    } else if (input.deviceSlug) {
      const found = devices.find((d) => d.slug === input.deviceSlug);
      if (!found) {
        throw new NotFoundException("Device slug not found in this workspace");
      }
      targetDevices = [found];
    } else if (input.scenario === "recovery") {
      targetDevices = devices;
    } else {
      const preferredSlug = scenarioDefaultSlug(input.scenario);
      const preferred = preferredSlug
        ? devices.find((d) => d.slug === preferredSlug)
        : undefined;
      targetDevices = [preferred ?? devices[0]!];
    }

    const durationTicks = input.durationTicks ?? DEFAULT_SCENARIO_TICKS;

    if (input.scenario === "recovery") {
      const targetIds = new Set(targetDevices.map((d) => d.id));
      for (const [key, entry] of state.activeScenarios.entries()) {
        if (targetIds.has(entry.deviceId)) {
          state.activeScenarios.delete(key);
        }
      }
      for (const device of targetDevices) {
        for (const profile of getProfilesForDevice(device)) {
          state.metricValues.set(
            `${device.id}:${profile.metric}`,
            profile.baseline,
          );
        }
      }
    } else {
      for (const device of targetDevices) {
        const key = `${device.id}:${input.scenario}`;
        state.activeScenarios.set(key, {
          scenario: input.scenario,
          deviceId: device.id,
          deviceSlug: device.slug,
          remainingTicks: durationTicks,
          startedAt: new Date(),
        });
      }
    }

    // Immediately emit a simulated reading batch through the shared TelemetryIngestionService
    const ingestResults: TelemetryIngestResponse[] = [];
    for (const device of targetDevices) {
      const readings = this.buildReadingsForDevice(state, device);
      const result = await this.ingestionService.ingest({
        deviceId: device.id,
        workspaceId,
        readings,
        source: "simulator",
      });
      ingestResults.push(result);
    }

    state.tickCount += 1;
    state.lastTickAt = new Date();
    this.decrementScenarioTicks(
      state,
      new Set(targetDevices.map((d) => d.id)),
    );

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "simulator.scenario_triggered",
      targetType: "simulator",
      targetId: targetDevices[0]?.id ?? workspaceId,
      metadata: {
        scenario: input.scenario,
        targetSlugs: targetDevices.map((d) => d.slug),
        durationTicks,
      },
    });

    const status = this.broadcastStatus(state);
    return { status, ingestResults };
  }

  async runTick(workspaceId: string): Promise<TelemetryIngestResponse[]> {
    const state = this.getOrCreateState(workspaceId);
    if (state.inFlight) {
      return [];
    }

    state.inFlight = true;
    try {
      const devices = await this.prisma.client.device.findMany({
        where: { workspaceId },
        orderBy: { createdAt: "asc" },
      });

      const activeDevices = devices.filter((d) => d.status !== "MAINTENANCE");
      const results: TelemetryIngestResponse[] = [];
      const tickAtIso = new Date().toISOString();

      for (const device of activeDevices) {
        const readings = this.buildReadingsForDevice(state, device, tickAtIso);
        const result = await this.ingestionService.ingest({
          deviceId: device.id,
          workspaceId,
          readings,
          source: "simulator",
        });
        results.push(result);
        await this.commandsService.advanceSimulatedCommandsForDevice(
          workspaceId,
          device.id,
        );
      }

      if (activeDevices.length > 0) {
        state.tickCount += 1;
        state.lastTickAt = new Date();
        this.decrementScenarioTicks(
          state,
          new Set(activeDevices.map((d) => d.id)),
        );
        this.broadcastStatus(state);
      }

      return results;
    } finally {
      state.inFlight = false;
    }
  }

  private decrementScenarioTicks(
    state: WorkspaceSimulatorState,
    processedDeviceIds: Set<string>,
  ): void {
    for (const [key, entry] of state.activeScenarios.entries()) {
      if (!processedDeviceIds.has(entry.deviceId)) {
        continue;
      }
      entry.remainingTicks -= 1;
      if (entry.remainingTicks <= 0) {
        state.activeScenarios.delete(key);
      }
    }
  }

  private buildReadingsForDevice(
    state: WorkspaceSimulatorState,
    device: Pick<Device, "id" | "slug">,
    recordedAtIso?: string,
  ): TelemetryReading[] {
    const profiles = getProfilesForDevice(device);
    const deviceScenarios = new Set<Exclude<SimulatorScenario, "recovery">>();

    for (const entry of state.activeScenarios.values()) {
      if (entry.deviceId === device.id && entry.remainingTicks > 0) {
        deviceScenarios.add(entry.scenario);
      }
    }

    const nowIso = recordedAtIso ?? new Date().toISOString();
    const readings: TelemetryReading[] = [];
    const emittedMetrics = new Set<string>();

    for (const profile of profiles) {
      const key = `${device.id}:${profile.metric}`;
      const previous = state.metricValues.get(key) ?? profile.baseline;
      // Gentle mean-reverting random walk around nominal baseline
      const pullToBaseline = (profile.baseline - previous) * 0.25;
      const noise = (Math.random() * 2 - 1) * profile.step;
      let nextValue = clamp(
        previous + pullToBaseline + noise,
        profile.min,
        profile.max,
      );

      if (
        deviceScenarios.has("thermal_spike") &&
        (profile.metric === "temperature_c" ||
          profile.metric === "cpu_temp_c" ||
          profile.metric === "intake_temp_c")
      ) {
        nextValue =
          profile.metric === "intake_temp_c"
            ? 42.5 + Math.random() * 4.5
            : 84.0 + Math.random() * 6.0;
      }

      if (
        deviceScenarios.has("signal_drop") &&
        profile.metric === "rssi_dbm"
      ) {
        nextValue = -91 - Math.random() * 6;
      }

      if (
        deviceScenarios.has("voltage_sag") &&
        profile.metric === "voltage_v"
      ) {
        nextValue = 2.82 + Math.random() * 0.1;
      }

      if (
        deviceScenarios.has("latency_spike") &&
        profile.metric === "rtt_ms"
      ) {
        nextValue = 165 + Math.random() * 45;
      }

      const rounded = roundTo(nextValue, profile.decimals);
      state.metricValues.set(key, rounded);
      emittedMetrics.add(profile.metric);

      readings.push({
        metric: profile.metric,
        value: rounded,
        unit: profile.unit || undefined,
        recordedAt: nowIso,
      });
    }

    // Ensure triggered fault scenarios always emit their fault metric even if the device's default profile didn't list it
    if (
      deviceScenarios.has("thermal_spike") &&
      !emittedMetrics.has("temperature_c") &&
      !emittedMetrics.has("cpu_temp_c") &&
      !emittedMetrics.has("intake_temp_c")
    ) {
      readings.push({
        metric: "temperature_c",
        value: roundTo(84.0 + Math.random() * 6.0, 1),
        unit: "°C",
        recordedAt: nowIso,
      });
    }

    if (deviceScenarios.has("signal_drop") && !emittedMetrics.has("rssi_dbm")) {
      readings.push({
        metric: "rssi_dbm",
        value: roundTo(-91 - Math.random() * 6, 0),
        unit: "dBm",
        recordedAt: nowIso,
      });
    }

    if (
      deviceScenarios.has("voltage_sag") &&
      !emittedMetrics.has("voltage_v")
    ) {
      readings.push({
        metric: "voltage_v",
        value: roundTo(2.82 + Math.random() * 0.1, 2),
        unit: "V",
        recordedAt: nowIso,
      });
    }

    if (
      deviceScenarios.has("latency_spike") &&
      !emittedMetrics.has("rtt_ms")
    ) {
      readings.push({
        metric: "rtt_ms",
        value: roundTo(165 + Math.random() * 45, 1),
        unit: "ms",
        recordedAt: nowIso,
      });
    }

    return readings;
  }
}
