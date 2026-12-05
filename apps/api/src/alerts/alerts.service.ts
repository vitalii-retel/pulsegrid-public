import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  canTransitionIncidentStatus,
  type AlertOperator,
  type AlertRuleQueryInput,
  type AlertRuleSummary,
  type AuditChannel,
  type AuditLogEntry,
  type CreateAlertRuleParsed,
  type IncidentQueryInput,
  type IncidentSummary,
  type TransitionIncidentInput,
  type UpdateAlertRuleInput,
} from "@pulsegrid/shared";
import { AuditService } from "../audit/audit.service.js";
import type {
  AlertRule,
  Device,
  Incident,
} from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { WorkspaceEventBus } from "../stream/workspace-event-bus.service.js";

export interface NormalizedTelemetryPoint {
  metric: string;
  value: number;
  unit: string | null;
  recordedAt: Date;
}

export interface EvaluatedTelemetryIncidents {
  triggeredIncidents: IncidentSummary[];
  incidentEvents: Array<{
    action: "opened" | "updated";
    incident: IncidentSummary;
  }>;
}

function matchesRuleOperator(
  value: number,
  operator: AlertOperator,
  threshold: number,
): boolean {
  switch (operator) {
    case "GT":
      return value > threshold;
    case "GTE":
      return value >= threshold;
    case "LT":
      return value < threshold;
    case "LTE":
      return value <= threshold;
  }
}

function operatorSymbol(operator: AlertOperator): string {
  switch (operator) {
    case "GT":
      return ">";
    case "GTE":
      return "≥";
    case "LT":
      return "<";
    case "LTE":
      return "≤";
  }
}

function toAlertRuleSummary(
  rule: AlertRule & { device?: Pick<Device, "slug" | "name"> | null },
): AlertRuleSummary {
  return {
    id: rule.id,
    workspaceId: rule.workspaceId,
    deviceId: rule.deviceId,
    deviceSlug: rule.device?.slug ?? null,
    deviceName: rule.device?.name ?? null,
    name: rule.name,
    metric: rule.metric,
    operator: rule.operator,
    threshold: rule.threshold,
    severity: rule.severity,
    enabled: rule.enabled,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

function toIncidentSummary(
  incident: Incident,
  device: Pick<Device, "slug" | "name">,
): IncidentSummary {
  return {
    id: incident.id,
    workspaceId: incident.workspaceId,
    deviceId: incident.deviceId,
    deviceSlug: device.slug,
    deviceName: device.name,
    alertRuleId: incident.alertRuleId,
    status: incident.status,
    severity: incident.severity,
    title: incident.title,
    observedValue: incident.observedValue,
    openedAt: incident.openedAt.toISOString(),
    acknowledgedAt: incident.acknowledgedAt
      ? incident.acknowledgedAt.toISOString()
      : null,
    resolvedAt: incident.resolvedAt ? incident.resolvedAt.toISOString() : null,
  };
}

@Injectable()
export class AlertsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceEventBus) private readonly eventBus: WorkspaceEventBus,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  /* ---------- Alert Rules CRUD ---------- */

  async listRules(
    workspaceId: string,
    query: AlertRuleQueryInput = {},
  ): Promise<AlertRuleSummary[]> {
    const rules = await this.prisma.client.alertRule.findMany({
      where: {
        workspaceId,
        ...(query.deviceId ? { deviceId: query.deviceId } : {}),
        ...(query.enabled !== undefined ? { enabled: query.enabled } : {}),
      },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });

    return rules.map(toAlertRuleSummary);
  }

  async getRule(workspaceId: string, ruleId: string): Promise<AlertRuleSummary> {
    const rule = await this.prisma.client.alertRule.findFirst({
      where: { id: ruleId, workspaceId },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
    });
    if (!rule) {
      throw new NotFoundException("Alert rule not found in this workspace");
    }
    return toAlertRuleSummary(rule);
  }

  async createRule(
    workspaceId: string,
    actorUserId: string,
    input: CreateAlertRuleParsed,
    channel: AuditChannel = "web",
  ): Promise<AlertRuleSummary> {
    const db = this.prisma.client;
    const deviceId = input.deviceId ?? null;

    if (deviceId) {
      const device = await db.device.findFirst({
        where: { id: deviceId, workspaceId },
        select: { id: true },
      });
      if (!device) {
        throw new NotFoundException("Target device not found in this workspace");
      }
    }

    const created = await db.alertRule.create({
      data: {
        workspaceId,
        deviceId,
        name: input.name,
        metric: input.metric,
        operator: input.operator,
        threshold: input.threshold,
        severity: input.severity,
        enabled: input.enabled,
      },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
    });

    const summary = toAlertRuleSummary(created);

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "alert_rule.created",
      targetType: "alert_rule",
      targetId: created.id,
      metadata: {
        name: created.name,
        deviceId: created.deviceId,
        metric: created.metric,
        operator: created.operator,
        threshold: created.threshold,
        severity: created.severity,
        enabled: created.enabled,
      },
    });

    this.eventBus.publish({
      type: "alert_rule.updated",
      workspaceId,
      action: "created",
      ruleId: created.id,
      rule: summary,
    });

    return summary;
  }

  async updateRule(
    workspaceId: string,
    ruleId: string,
    actorUserId: string,
    input: UpdateAlertRuleInput,
    channel: AuditChannel = "web",
  ): Promise<AlertRuleSummary> {
    const db = this.prisma.client;
    const existing = await db.alertRule.findFirst({
      where: { id: ruleId, workspaceId },
    });
    if (!existing) {
      throw new NotFoundException("Alert rule not found in this workspace");
    }

    if (input.deviceId !== undefined && input.deviceId !== null) {
      const device = await db.device.findFirst({
        where: { id: input.deviceId, workspaceId },
        select: { id: true },
      });
      if (!device) {
        throw new NotFoundException("Target device not found in this workspace");
      }
    }

    const updated = await db.alertRule.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.deviceId !== undefined ? { deviceId: input.deviceId } : {}),
        ...(input.metric !== undefined ? { metric: input.metric } : {}),
        ...(input.operator !== undefined ? { operator: input.operator } : {}),
        ...(input.threshold !== undefined ? { threshold: input.threshold } : {}),
        ...(input.severity !== undefined ? { severity: input.severity } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
    });

    const summary = toAlertRuleSummary(updated);

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "alert_rule.updated",
      targetType: "alert_rule",
      targetId: updated.id,
      metadata: {
        previous: {
          name: existing.name,
          metric: existing.metric,
          operator: existing.operator,
          threshold: existing.threshold,
          severity: existing.severity,
          enabled: existing.enabled,
        },
        next: {
          name: updated.name,
          metric: updated.metric,
          operator: updated.operator,
          threshold: updated.threshold,
          severity: updated.severity,
          enabled: updated.enabled,
        },
      },
    });

    this.eventBus.publish({
      type: "alert_rule.updated",
      workspaceId,
      action: "updated",
      ruleId: updated.id,
      rule: summary,
    });

    return summary;
  }

  async deleteRule(
    workspaceId: string,
    ruleId: string,
    actorUserId: string,
    channel: AuditChannel = "web",
  ): Promise<void> {
    const db = this.prisma.client;
    const existing = await db.alertRule.findFirst({
      where: { id: ruleId, workspaceId },
    });
    if (!existing) {
      throw new NotFoundException("Alert rule not found in this workspace");
    }

    await db.alertRule.delete({ where: { id: existing.id } });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "alert_rule.deleted",
      targetType: "alert_rule",
      targetId: existing.id,
      metadata: {
        name: existing.name,
        metric: existing.metric,
        operator: existing.operator,
        threshold: existing.threshold,
      },
    });

    this.eventBus.publish({
      type: "alert_rule.updated",
      workspaceId,
      action: "deleted",
      ruleId: existing.id,
      rule: null,
    });
  }

  /* ---------- Threshold Evaluation (called by TelemetryIngestionService) ---------- */

  async evaluateTelemetryBatch(
    device: Pick<Device, "id" | "workspaceId" | "slug" | "name">,
    normalizedPoints: readonly NormalizedTelemetryPoint[],
  ): Promise<EvaluatedTelemetryIncidents> {
    const db = this.prisma.client;
    const uniqueMetrics = Array.from(
      new Set(normalizedPoints.map((p) => p.metric)),
    );

    if (uniqueMetrics.length === 0) {
      return { triggeredIncidents: [], incidentEvents: [] };
    }

    const rules = await db.alertRule.findMany({
      where: {
        workspaceId: device.workspaceId,
        enabled: true,
        metric: { in: uniqueMetrics },
        OR: [{ deviceId: device.id }, { deviceId: null }],
      },
    });

    const triggeredIncidents: IncidentSummary[] = [];
    const incidentEvents: Array<{
      action: "opened" | "updated";
      incident: IncidentSummary;
    }> = [];

    for (const rule of rules) {
      let breachingPoint: NormalizedTelemetryPoint | null = null;
      for (const pt of normalizedPoints) {
        if (
          pt.metric === rule.metric &&
          matchesRuleOperator(pt.value, rule.operator, rule.threshold)
        ) {
          if (
            !breachingPoint ||
            pt.recordedAt.getTime() >= breachingPoint.recordedAt.getTime()
          ) {
            breachingPoint = pt;
          }
        }
      }

      if (!breachingPoint) {
        continue;
      }

      const existingIncident = await db.incident.findFirst({
        where: {
          workspaceId: device.workspaceId,
          deviceId: device.id,
          alertRuleId: rule.id,
          status: { in: ["OPEN", "ACKNOWLEDGED"] },
        },
        orderBy: { openedAt: "desc" },
      });

      if (existingIncident) {
        const updated = await db.incident.update({
          where: { id: existingIncident.id },
          data: { observedValue: breachingPoint.value },
        });
        const summary = toIncidentSummary(updated, device);
        triggeredIncidents.push(summary);
        incidentEvents.push({ action: "updated", incident: summary });
      } else {
        const unitSuffix = breachingPoint.unit ?? "";
        const created = await db.incident.create({
          data: {
            workspaceId: device.workspaceId,
            deviceId: device.id,
            alertRuleId: rule.id,
            status: "OPEN",
            severity: rule.severity,
            title: `${device.name} ${rule.metric} breached ${operatorSymbol(rule.operator)} ${rule.threshold}${unitSuffix}`,
            observedValue: breachingPoint.value,
            openedAt: breachingPoint.recordedAt,
          },
        });

        await this.auditService.record({
          workspaceId: device.workspaceId,
          actorDeviceId: device.id,
          channel: "system",
          action: "incident.opened",
          targetType: "incident",
          targetId: created.id,
          metadata: {
            previousStatus: null,
            nextStatus: "OPEN",
            alertRuleId: rule.id,
            alertRuleName: rule.name,
            metric: rule.metric,
            operator: rule.operator,
            threshold: rule.threshold,
            observedValue: breachingPoint.value,
          },
        });

        const summary = toIncidentSummary(created, device);
        triggeredIncidents.push(summary);
        incidentEvents.push({ action: "opened", incident: summary });
      }
    }

    return { triggeredIncidents, incidentEvents };
  }

  /* ---------- Incident Lifecycle & Audit Trail ---------- */

  async listIncidents(
    workspaceId: string,
    query: IncidentQueryInput = {},
  ): Promise<IncidentSummary[]> {
    const statusFilter =
      query.status === "ACTIVE"
        ? { in: ["OPEN" as const, "ACKNOWLEDGED" as const] }
        : query.status
          ? query.status
          : undefined;

    const incidents = await this.prisma.client.incident.findMany({
      where: {
        workspaceId,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(query.severity ? { severity: query.severity } : {}),
        ...(query.deviceId ? { deviceId: query.deviceId } : {}),
      },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
      orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      take: query.limit ?? 50,
    });

    return incidents.map((inc) => toIncidentSummary(inc, inc.device));
  }

  async getIncident(
    workspaceId: string,
    incidentId: string,
  ): Promise<IncidentSummary> {
    const incident = await this.prisma.client.incident.findFirst({
      where: { id: incidentId, workspaceId },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
    });
    if (!incident) {
      throw new NotFoundException("Incident not found in this workspace");
    }
    return toIncidentSummary(incident, incident.device);
  }

  async acknowledgeIncident(
    workspaceId: string,
    incidentId: string,
    actorUserId: string,
    input: TransitionIncidentInput = {},
    channel: AuditChannel = "web",
  ): Promise<IncidentSummary> {
    const db = this.prisma.client;
    const existing = await db.incident.findFirst({
      where: { id: incidentId, workspaceId },
      include: {
        device: {
          select: { slug: true, name: true },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException("Incident not found in this workspace");
    }

    if (!canTransitionIncidentStatus(existing.status, "ACKNOWLEDGED")) {
      throw new ConflictException(
        `Cannot transition incident from ${existing.status} to ACKNOWLEDGED`,
      );
    }

    const now = new Date();
    const updated = await db.incident.update({
      where: { id: existing.id },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedAt: now,
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "incident.acknowledged",
      targetType: "incident",
      targetId: updated.id,
      metadata: {
        previousStatus: existing.status,
        nextStatus: "ACKNOWLEDGED",
        deviceId: existing.deviceId,
        deviceSlug: existing.device.slug,
        ...(input.note ? { note: input.note } : {}),
      },
    });

    const summary = toIncidentSummary(updated, existing.device);
    this.eventBus.publish({
      type: "incident.updated",
      workspaceId,
      action: "acknowledged",
      incident: summary,
    });

    return summary;
  }

  async resolveIncident(
    workspaceId: string,
    incidentId: string,
    actorUserId: string,
    input: TransitionIncidentInput = {},
    channel: AuditChannel = "web",
  ): Promise<IncidentSummary> {
    const db = this.prisma.client;
    const existing = await db.incident.findFirst({
      where: { id: incidentId, workspaceId },
      include: {
        device: true,
      },
    });
    if (!existing) {
      throw new NotFoundException("Incident not found in this workspace");
    }

    if (!canTransitionIncidentStatus(existing.status, "RESOLVED")) {
      throw new ConflictException(
        `Cannot transition incident from ${existing.status} to RESOLVED`,
      );
    }

    const now = new Date();
    const updated = await db.incident.update({
      where: { id: existing.id },
      data: {
        status: "RESOLVED",
        resolvedAt: now,
      },
    });

    await this.auditService.record({
      workspaceId,
      actorUserId,
      channel,
      action: "incident.resolved",
      targetType: "incident",
      targetId: updated.id,
      metadata: {
        previousStatus: existing.status,
        nextStatus: "RESOLVED",
        deviceId: existing.deviceId,
        deviceSlug: existing.device.slug,
        ...(input.note ? { note: input.note } : {}),
      },
    });

    const summary = toIncidentSummary(updated, existing.device);
    this.eventBus.publish({
      type: "incident.updated",
      workspaceId,
      action: "resolved",
      incident: summary,
    });

    // If no active incidents remain for this device and it was DEGRADED, restore ONLINE
    const remainingActive = await db.incident.count({
      where: {
        workspaceId,
        deviceId: existing.deviceId,
        status: { in: ["OPEN", "ACKNOWLEDGED"] },
      },
    });

    if (remainingActive === 0 && existing.device.status === "DEGRADED") {
      const updatedDevice = await db.device.update({
        where: { id: existing.deviceId },
        data: { status: "ONLINE" },
      });
      this.eventBus.publish({
        type: "device.updated",
        workspaceId,
        device: {
          id: updatedDevice.id,
          workspaceId: updatedDevice.workspaceId,
          slug: updatedDevice.slug,
          name: updatedDevice.name,
          kind: updatedDevice.kind,
          location: updatedDevice.location,
          status: updatedDevice.status,
          lastSeenAt: updatedDevice.lastSeenAt
            ? updatedDevice.lastSeenAt.toISOString()
            : null,
          createdAt: updatedDevice.createdAt.toISOString(),
          updatedAt: updatedDevice.updatedAt.toISOString(),
        },
      });
    }

    return summary;
  }

  async listIncidentAudit(
    workspaceId: string,
    incidentId: string,
  ): Promise<AuditLogEntry[]> {
    const existing = await this.prisma.client.incident.findFirst({
      where: { id: incidentId, workspaceId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Incident not found in this workspace");
    }
    return this.auditService.listForTarget(workspaceId, "incident", incidentId);
  }
}
