import type { INestApplication } from "@nestjs/common";
import { createPulseGridApp } from "../app-factory.js";
import type { AppConfig } from "../config/env.js";
import {
  startEmbeddedPGlite,
  type PGliteServerHandle,
} from "../prisma/pglite-dev.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SimulatorService } from "../simulator/simulator.service.js";

export interface TestAppContext {
  app: INestApplication;
  prisma: PrismaService;
  resetDatabase: () => Promise<void>;
  close: () => Promise<void>;
}

export async function createIntegrationTestApp(
  overrides: Partial<AppConfig> = {},
): Promise<TestAppContext> {
  let pglite: PGliteServerHandle | null = null;
  let databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    pglite = await startEmbeddedPGlite("memory://");
    databaseUrl = pglite.connectionString;
  }

  const { app } = await createPulseGridApp({
    nodeEnv: "test",
    databaseUrl,
    jwtSecret: "pulsegrid-integration-test-jwt-secret-32chars",
    cookieSecure: false,
    webOrigin: "http://localhost:5173",
    ...overrides,
  });

  await app.init();
  const prisma = app.get(PrismaService);
  const simulator = app.get(SimulatorService);

  const resetDatabase = async () => {
    simulator.onModuleDestroy();
    const db = prisma.client;
    await db.auditLog.deleteMany();
    await db.mcpOAuthAuthorizationCode.deleteMany();
    await db.mcpOAuthRefreshToken.deleteMany();
    await db.mcpOAuthClient.deleteMany();
    await db.mcpAccessToken.deleteMany();
    await db.deviceCommand.deleteMany();
    await db.incident.deleteMany();
    await db.alertRule.deleteMany();
    await db.telemetryPoint.deleteMany();
    await db.deviceApiKey.deleteMany();
    await db.device.deleteMany();
    await db.session.deleteMany();
    await db.membership.deleteMany();
    await db.workspace.deleteMany();
    await db.user.deleteMany();
  };

  await resetDatabase();

  return {
    app,
    prisma,
    resetDatabase,
    close: async () => {
      await app.close();
      if (pglite) {
        await pglite.stop();
      }
    },
  };
}
