import "reflect-metadata";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module.js";
import { APP_CONFIG_TOKEN, type AppConfig } from "./config/env.js";

export function configureApp(app: INestApplication, config: AppConfig): void {
  app.use(cookieParser());
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: "mcp", method: RequestMethod.ALL }],
  });
  app.enableCors({
    origin: config.webOrigin,
    credentials: true,
  });
}

export async function createPulseGridApp(
  overrides: Partial<AppConfig> = {},
): Promise<{ app: INestApplication; config: AppConfig }> {
  const app = await NestFactory.create(AppModule.register(overrides), {
    logger:
      overrides.nodeEnv === "test"
        ? ["error", "warn"]
        : ["log", "error", "warn"],
  });
  const config = app.get<AppConfig>(APP_CONFIG_TOKEN);
  configureApp(app, config);
  return { app, config };
}
