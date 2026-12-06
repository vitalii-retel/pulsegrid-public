import { z } from "zod";

export const APP_CONFIG_TOKEN = Symbol("APP_CONFIG");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().trim().min(1).optional(),
  PGLITE_DATA_DIR: z.string().trim().min(1).optional(),
  WEB_ORIGIN: z.string().trim().min(1).default("http://localhost:5173"),
  MCP_ALLOWED_ORIGINS: z.string().trim().optional(),
  PULSEGRID_MCP_UI_DIR: z.string().trim().min(1).optional(),
  JWT_SECRET: z.string().min(16).optional(),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).default(604_800),
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  databaseUrl?: string;
  pgliteDataDir: string;
  webOrigin: string;
  mcpAllowedOrigins: string[];
  mcpUiDistDir?: string;
  jwtSecret: string;
  cookieSecure: boolean;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
}

const DEV_JWT_FALLBACK =
  "pulsegrid-local-development-jwt-secret-do-not-use-in-prod";

export function loadAppConfig(
  env: Record<string, string | undefined> = process.env,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  const parsed = EnvSchema.parse(env);

  if (parsed.NODE_ENV === "production") {
    if (!parsed.DATABASE_URL && !overrides.databaseUrl) {
      throw new Error("DATABASE_URL is required in production.");
    }
    if (!parsed.JWT_SECRET && !overrides.jwtSecret) {
      throw new Error("JWT_SECRET is required in production.");
    }
  }

  const extraOrigins = (parsed.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    databaseUrl: parsed.DATABASE_URL,
    pgliteDataDir: parsed.PGLITE_DATA_DIR ?? ".pglite/dev-db",
    webOrigin: parsed.WEB_ORIGIN,
    mcpAllowedOrigins: extraOrigins,
    mcpUiDistDir: parsed.PULSEGRID_MCP_UI_DIR,
    jwtSecret: parsed.JWT_SECRET ?? DEV_JWT_FALLBACK,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === "production",
    accessTokenTtlSeconds: parsed.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: parsed.REFRESH_TOKEN_TTL_SECONDS,
    ...overrides,
  };
}
