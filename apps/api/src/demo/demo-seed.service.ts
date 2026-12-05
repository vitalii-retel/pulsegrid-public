import { Inject, Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { PasswordService } from "../auth/password.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

export const DEMO_WORKSPACE_SLUG = "demo-homelab";
export const DEMO_WORKSPACE_NAME = "Homelab Demo Fleet";
export const DEMO_USER_EMAIL = "demo@pulsegrid.local";
export const DEMO_USER_NAME = "Demo Operator";

export interface DemoWorkspaceSeedResult {
  workspaceId: string;
  userId: string;
  seededNow: boolean;
}

interface SeedDeviceDef {
  slug: string;
  name: string;
  kind: string;
  location: string;
  status: "ONLINE" | "DEGRADED" | "OFFLINE" | "MAINTENANCE";
  metrics: Array<{
    metric: string;
    unit: string;
    series: readonly number[];
  }>;
}

const DEMO_DEVICES: readonly SeedDeviceDef[] = [
  {
    slug: "proxmox-node-01",
    name: "proxmox-node-01",
    kind: "Proxmox Host",
    location: "Homelab Rack A",
    status: "ONLINE",
    metrics: [
      {
        metric: "cpu_temp_c",
        unit: "°C",
        series: [52.1, 53.8, 54.4, 55.2, 56.9, 57.5, 58.1, 58.4],
      },
      {
        metric: "load_1m",
        unit: "",
        series: [1.1, 1.3, 1.2, 1.4, 1.6, 1.5, 1.4, 1.35],
      },
    ],
  },
  {
    slug: "esp32-lab-02",
    name: "esp32-lab-02",
    kind: "ESP32-S3 Sensor",
    location: "Bench Enclosure",
    status: "DEGRADED",
    metrics: [
      {
        metric: "temperature_c",
        unit: "°C",
        series: [64.2, 66.0, 68.5, 71.1, 73.4, 75.8, 76.9, 77.4],
      },
      {
        metric: "voltage_v",
        unit: "V",
        series: [3.31, 3.3, 3.29, 3.3, 3.28, 3.28, 3.27, 3.28],
      },
      {
        metric: "rssi_dbm",
        unit: "dBm",
        series: [-56, -57, -58, -57, -59, -58, -57, -58],
      },
    ],
  },
  {
    slug: "esp32-rack-env",
    name: "esp32-rack-env",
    kind: "ESP32-S3 Env Node",
    location: "Homelab Rack A",
    status: "DEGRADED",
    metrics: [
      {
        metric: "intake_temp_c",
        unit: "°C",
        series: [28.4, 29.1, 30.2, 31.5, 32.9, 34.1, 35.3, 35.8],
      },
      {
        metric: "rssi_dbm",
        unit: "dBm",
        series: [-58, -59, -58, -60, -61, -60, -59, -60],
      },
    ],
  },
  {
    slug: "edge-gw-eu1",
    name: "edge-gw-eu1",
    kind: "Cloudflare Tunnel",
    location: "EU Edge Ingress",
    status: "ONLINE",
    metrics: [
      {
        metric: "rtt_ms",
        unit: "ms",
        series: [12.1, 11.8, 12.6, 11.2, 10.9, 11.6, 11.1, 11.4],
      },
    ],
  },
];

@Injectable()
export class DemoSeedService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PasswordService) private readonly passwordService: PasswordService,
  ) {}

  async ensureDemoWorkspace(): Promise<DemoWorkspaceSeedResult> {
    const db = this.prisma.client;

    const existingWorkspace = await db.workspace.findUnique({
      where: { slug: DEMO_WORKSPACE_SLUG },
      include: {
        _count: {
          select: {
            devices: true,
            telemetryPoints: true,
            alertRules: true,
            incidents: true,
          },
        },
      },
    });

    let user = await db.user.findUnique({
      where: { email: DEMO_USER_EMAIL },
    });

    if (!user) {
      const randomPasswordHash = await this.passwordService.hash(
        `demo-${randomBytes(24).toString("hex")}`,
      );
      user = await db.user.create({
        data: {
          email: DEMO_USER_EMAIL,
          name: DEMO_USER_NAME,
          passwordHash: randomPasswordHash,
          isDemo: true,
        },
      });
    }

    const workspace =
      existingWorkspace ??
      (await db.workspace.create({
        data: {
          slug: DEMO_WORKSPACE_SLUG,
          name: DEMO_WORKSPACE_NAME,
          isDemo: true,
        },
      }));

    await db.membership.upsert({
      where: {
        workspaceId_userId: {
          workspaceId: workspace.id,
          userId: user.id,
        },
      },
      update: { role: "OWNER" },
      create: {
        workspaceId: workspace.id,
        userId: user.id,
        role: "OWNER",
      },
    });

    const alreadyPopulated =
      existingWorkspace !== null &&
      existingWorkspace._count.devices >= DEMO_DEVICES.length &&
      existingWorkspace._count.telemetryPoints > 0 &&
      existingWorkspace._count.alertRules > 0 &&
      existingWorkspace._count.incidents > 0;

    if (alreadyPopulated) {
      return {
        workspaceId: workspace.id,
        userId: user.id,
        seededNow: false,
      };
    }

    const now = Date.now();
    const deviceIdsBySlug = new Map<string, string>();

    for (const def of DEMO_DEVICES) {
      const device = await db.device.upsert({
        where: {
          workspaceId_slug: {
            workspaceId: workspace.id,
            slug: def.slug,
          },
        },
        update: {
          name: def.name,
          kind: def.kind,
          location: def.location,
          status: def.status,
          lastSeenAt: new Date(now - 30_000),
        },
        create: {
          workspaceId: workspace.id,
          slug: def.slug,
          name: def.name,
          kind: def.kind,
          location: def.location,
          status: def.status,
          lastSeenAt: new Date(now - 30_000),
        },
      });
      deviceIdsBySlug.set(def.slug, device.id);
    }

    const existingTelemetryCount = await db.telemetryPoint.count({
      where: { workspaceId: workspace.id },
    });

    if (existingTelemetryCount === 0) {
      const points: Array<{
        workspaceId: string;
        deviceId: string;
        metric: string;
        value: number;
        unit: string | null;
        recordedAt: Date;
      }> = [];

      // Seed points spanning ~18h down to 1m ago so 15m, 1h, 6h, and 24h windows
      // all show rich historical curves immediately upon launching Demo Workspace.
      const offsetMinutes = [
        1080, 720, 480, 320, 220, 140, 80, 45, 25, 12, 6, 2,
      ];
      for (const def of DEMO_DEVICES) {
        const deviceId = deviceIdsBySlug.get(def.slug)!;
        for (const m of def.metrics) {
          const baseSeries = m.series;
          offsetMinutes.forEach((minsAgo, idx) => {
            const ratio = idx / Math.max(1, offsetMinutes.length - 1);
            const scaledIdx = ratio * (baseSeries.length - 1);
            const lowIdx = Math.floor(scaledIdx);
            const highIdx = Math.min(baseSeries.length - 1, lowIdx + 1);
            const frac = scaledIdx - lowIdx;
            const interpolated =
              baseSeries[lowIdx]! * (1 - frac) + baseSeries[highIdx]! * frac;
            points.push({
              workspaceId: workspace.id,
              deviceId,
              metric: m.metric,
              value: Number(interpolated.toFixed(2)),
              unit: m.unit || null,
              recordedAt: new Date(now - minsAgo * 60 * 1000),
            });
          });
        }
      }

      await db.telemetryPoint.createMany({ data: points });
    }

    const existingRuleCount = await db.alertRule.count({
      where: { workspaceId: workspace.id },
    });

    let thermalRuleId: string | null = null;
    let intakeRuleId: string | null = null;

    if (existingRuleCount === 0) {
      const thermalRule = await db.alertRule.create({
        data: {
          workspaceId: workspace.id,
          deviceId: deviceIdsBySlug.get("esp32-lab-02")!,
          name: "Bench Thermal Limit",
          metric: "temperature_c",
          operator: "GT",
          threshold: 75,
          severity: "CRITICAL",
          enabled: true,
        },
      });
      thermalRuleId = thermalRule.id;

      const intakeRule = await db.alertRule.create({
        data: {
          workspaceId: workspace.id,
          deviceId: deviceIdsBySlug.get("esp32-rack-env")!,
          name: "Rack Intake Temperature Warning",
          metric: "intake_temp_c",
          operator: "GT",
          threshold: 35,
          severity: "WARNING",
          enabled: true,
        },
      });
      intakeRuleId = intakeRule.id;
    }

    const existingIncidentCount = await db.incident.count({
      where: { workspaceId: workspace.id },
    });

    if (existingIncidentCount === 0) {
      const labDeviceId = deviceIdsBySlug.get("esp32-lab-02")!;
      const rackDeviceId = deviceIdsBySlug.get("esp32-rack-env")!;

      const openIncident = await db.incident.create({
        data: {
          workspaceId: workspace.id,
          deviceId: labDeviceId,
          alertRuleId: thermalRuleId,
          status: "OPEN",
          severity: "CRITICAL",
          title: "esp32-lab-02 temperature_c exceeded 75°C",
          observedValue: 77.4,
          openedAt: new Date(now - 20 * 60 * 1000),
        },
      });

      const ackedIncident = await db.incident.create({
        data: {
          workspaceId: workspace.id,
          deviceId: rackDeviceId,
          alertRuleId: intakeRuleId,
          status: "ACKNOWLEDGED",
          severity: "WARNING",
          title: "esp32-rack-env intake_temp_c exceeded 35°C",
          observedValue: 35.8,
          openedAt: new Date(now - 50 * 60 * 1000),
          acknowledgedAt: new Date(now - 35 * 60 * 1000),
        },
      });

      await db.auditLog.createMany({
        data: [
          {
            workspaceId: workspace.id,
            actorDeviceId: labDeviceId,
            channel: "system",
            action: "incident.opened",
            targetType: "incident",
            targetId: openIncident.id,
            metadataJson: {
              previousStatus: null,
              nextStatus: "OPEN",
              metric: "temperature_c",
              threshold: 75,
              observedValue: 77.4,
            },
            createdAt: new Date(now - 20 * 60 * 1000),
          },
          {
            workspaceId: workspace.id,
            actorDeviceId: rackDeviceId,
            channel: "system",
            action: "incident.opened",
            targetType: "incident",
            targetId: ackedIncident.id,
            metadataJson: {
              previousStatus: null,
              nextStatus: "OPEN",
              metric: "intake_temp_c",
              threshold: 35,
              observedValue: 35.8,
            },
            createdAt: new Date(now - 50 * 60 * 1000),
          },
          {
            workspaceId: workspace.id,
            actorUserId: user.id,
            channel: "web",
            action: "incident.acknowledged",
            targetType: "incident",
            targetId: ackedIncident.id,
            metadataJson: {
              previousStatus: "OPEN",
              nextStatus: "ACKNOWLEDGED",
              note: "Checking rack intake filter airflow",
            },
            createdAt: new Date(now - 35 * 60 * 1000),
          },
        ],
      });
    }

    const existingCommandCount = await db.deviceCommand.count({
      where: { workspaceId: workspace.id },
    });

    if (existingCommandCount === 0) {
      const labDeviceId = deviceIdsBySlug.get("esp32-lab-02")!;
      const seededCmd = await db.deviceCommand.create({
        data: {
          workspaceId: workspace.id,
          deviceId: labDeviceId,
          type: "SET_INTERVAL",
          payloadJson: { intervalSeconds: 10 },
          status: "EXECUTED",
          requestedByUserId: user.id,
          channel: "system",
          ackedAt: new Date(now - 15 * 60 * 1000),
          completedAt: new Date(now - 14 * 60 * 1000),
          resultJson: { ok: true, appliedIntervalSeconds: 10 },
        },
      });

      await db.auditLog.createMany({
        data: [
          {
            workspaceId: workspace.id,
            actorUserId: user.id,
            channel: "system",
            action: "command.queued",
            targetType: "command",
            targetId: seededCmd.id,
            metadataJson: {
              deviceId: labDeviceId,
              type: "SET_INTERVAL",
              payload: { intervalSeconds: 10 },
              previousStatus: null,
              nextStatus: "QUEUED",
            },
            createdAt: new Date(now - 16 * 60 * 1000),
          },
          {
            workspaceId: workspace.id,
            actorDeviceId: labDeviceId,
            channel: "device",
            action: "command.acked",
            targetType: "command",
            targetId: seededCmd.id,
            metadataJson: {
              previousStatus: "QUEUED",
              nextStatus: "ACKED",
            },
            createdAt: new Date(now - 15 * 60 * 1000),
          },
          {
            workspaceId: workspace.id,
            actorDeviceId: labDeviceId,
            channel: "device",
            action: "command.executed",
            targetType: "command",
            targetId: seededCmd.id,
            metadataJson: {
              previousStatus: "ACKED",
              nextStatus: "EXECUTED",
              result: { ok: true, appliedIntervalSeconds: 10 },
            },
            createdAt: new Date(now - 14 * 60 * 1000),
          },
        ],
      });
    }

    await db.auditLog.create({
      data: {
        workspaceId: workspace.id,
        actorUserId: user.id,
        channel: "system",
        action: "demo.workspace_seeded",
        targetType: "workspace",
        targetId: workspace.id,
        metadataJson: { devices: DEMO_DEVICES.length },
      },
    });

    return {
      workspaceId: workspace.id,
      userId: user.id,
      seededNow: true,
    };
  }
}
