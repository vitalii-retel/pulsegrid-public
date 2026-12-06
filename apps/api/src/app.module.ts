import { Global, Module, type DynamicModule } from "@nestjs/common";
import { AlertsModule } from "./alerts/alerts.module.js";
import { AuditModule } from "./audit/audit.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CommandsModule } from "./commands/commands.module.js";
import {
  APP_CONFIG_TOKEN,
  loadAppConfig,
  type AppConfig,
} from "./config/env.js";
import { DemoModule } from "./demo/demo.module.js";
import { DevicesModule } from "./devices/devices.module.js";
import { HealthController } from "./health/health.controller.js";
import { McpModule } from "./mcp/mcp.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { SimulatorModule } from "./simulator/simulator.module.js";
import { StreamModule } from "./stream/stream.module.js";
import { TelemetryModule } from "./telemetry/telemetry.module.js";
import { WorkspacesModule } from "./workspaces/workspaces.module.js";

@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG_TOKEN, useValue: config }],
      exports: [APP_CONFIG_TOKEN],
    };
  }
}

@Module({})
export class AppModule {
  static register(overrides: Partial<AppConfig> = {}): DynamicModule {
    const config = loadAppConfig(process.env, overrides);
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        PrismaModule,
        AuditModule,
        StreamModule,
        DemoModule,
        AuthModule,
        WorkspacesModule,
        DevicesModule,
        AlertsModule,
        CommandsModule,
        TelemetryModule,
        SimulatorModule,
        McpModule,
      ],
      controllers: [HealthController],
    };
  }
}
