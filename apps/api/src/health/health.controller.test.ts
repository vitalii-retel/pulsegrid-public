import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service.js";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
  it("returns ok for liveness check", () => {
    const prisma = { ping: vi.fn() } as unknown as PrismaService;
    const controller = new HealthController(prisma);

    expect(controller.check()).toEqual({
      status: "ok",
      service: "pulsegrid-api",
    });
  });

  it("returns ok when database ping succeeds", async () => {
    const prisma = {
      ping: vi.fn().mockResolvedValue(true),
    } as unknown as PrismaService;
    const controller = new HealthController(prisma);

    await expect(controller.ready()).resolves.toEqual({
      status: "ok",
      service: "pulsegrid-api",
      database: "ok",
    });
  });

  it("throws 503 ServiceUnavailableException when database ping fails", async () => {
    const prisma = {
      ping: vi.fn().mockResolvedValue(false),
    } as unknown as PrismaService;
    const controller = new HealthController(prisma);

    await expect(controller.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
