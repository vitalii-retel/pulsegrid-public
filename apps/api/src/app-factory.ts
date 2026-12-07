import "reflect-metadata";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module.js";
import { APP_CONFIG_TOKEN, type AppConfig } from "./config/env.js";

export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app.getHttpAdapter().getInstance() as {
    disable: (setting: string) => void;
    set: (setting: string, value: unknown) => void;
  };
  expressApp.disable("x-powered-by");
  if (config.trustProxy) {
    expressApp.set("trust proxy", 1);
  }

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    next();
  });

  app.use(cookieParser());
  app.setGlobalPrefix("api/v1", {
    exclude: [
      { path: "mcp", method: RequestMethod.ALL },
      {
        path: ".well-known/oauth-protected-resource",
        method: RequestMethod.ALL,
      },
      {
        path: ".well-known/oauth-protected-resource/mcp",
        method: RequestMethod.ALL,
      },
      {
        path: ".well-known/oauth-authorization-server",
        method: RequestMethod.ALL,
      },
      {
        path: ".well-known/openid-configuration",
        method: RequestMethod.ALL,
      },
      { path: "oauth/register", method: RequestMethod.ALL },
      { path: "oauth/token", method: RequestMethod.ALL },
      { path: "oauth/revoke", method: RequestMethod.ALL },
    ],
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
