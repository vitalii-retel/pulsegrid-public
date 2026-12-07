import { readFileSync } from "node:fs";
import { z } from "zod";

export const APP_CONFIG_TOKEN = Symbol("APP_CONFIG");

const booleanFlagSchema = z
  .enum(["true", "false"])
  .optional()
  .transform((val) => (val === undefined ? undefined : val === "true"));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().trim().min(1).optional(),
  DATABASE_URL_FILE: z.string().trim().min(1).optional(),
  DATABASE_SSL_CA_FILE: z.string().trim().min(1).optional(),
  PGLITE_DATA_DIR: z.string().trim().min(1).optional(),
  WEB_ORIGIN: z.string().trim().min(1).default("http://localhost:5173"),
  MCP_ALLOWED_ORIGINS: z.string().trim().optional(),
  PULSEGRID_MCP_UI_DIR: z.string().trim().min(1).optional(),
  JWT_SECRET: z.string().min(16).optional(),
  JWT_SECRET_FILE: z.string().trim().min(1).optional(),
  COOKIE_SECURE: booleanFlagSchema,
  TRUST_PROXY: booleanFlagSchema,
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).default(604_800),
  GOOGLE_CLIENT_ID: z.string().trim().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1).optional(),
  GOOGLE_CLIENT_SECRET_FILE: z.string().trim().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.string().trim().url().optional(),
});

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  databaseUrl?: string;
  databaseSslCa?: string;
  pgliteDataDir: string;
  webOrigin: string;
  mcpAllowedOrigins: string[];
  mcpUiDistDir?: string;
  jwtSecret: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  googleOAuth?: GoogleOAuthConfig;
}

const DEV_JWT_FALLBACK =
  "pulsegrid-local-development-jwt-secret-do-not-use-in-prod";

function readSecretFile(filePath: string, varName: string): string {
  let content: string;
  try {
    content = readFileSync(filePath, "utf8").trim();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read ${varName} at '${filePath}': ${message}`, {
      cause: error,
    });
  }
  if (!content) {
    throw new Error(`${varName} at '${filePath}' is empty.`);
  }
  return content;
}

export function loadAppConfig(
  env: Record<string, string | undefined> = process.env,
  overrides: Partial<AppConfig> = {},
): AppConfig {
  const parsed = EnvSchema.parse(env);

  const databaseUrl = parsed.DATABASE_URL_FILE
    ? readSecretFile(parsed.DATABASE_URL_FILE, "DATABASE_URL_FILE")
    : parsed.DATABASE_URL;

  const databaseSslCa = parsed.DATABASE_SSL_CA_FILE
    ? readSecretFile(parsed.DATABASE_SSL_CA_FILE, "DATABASE_SSL_CA_FILE")
    : undefined;

  const jwtSecretFromEnv = parsed.JWT_SECRET_FILE
    ? readSecretFile(parsed.JWT_SECRET_FILE, "JWT_SECRET_FILE")
    : parsed.JWT_SECRET;

  const googleClientSecret = parsed.GOOGLE_CLIENT_SECRET_FILE
    ? readSecretFile(
        parsed.GOOGLE_CLIENT_SECRET_FILE,
        "GOOGLE_CLIENT_SECRET_FILE",
      )
    : parsed.GOOGLE_CLIENT_SECRET;

  const googleOAuth: GoogleOAuthConfig | undefined =
    parsed.GOOGLE_CLIENT_ID && googleClientSecret
      ? {
          clientId: parsed.GOOGLE_CLIENT_ID,
          clientSecret: googleClientSecret,
          redirectUri:
            parsed.GOOGLE_REDIRECT_URI ??
            `${parsed.WEB_ORIGIN.replace(/\/+$/, "")}/api/v1/auth/google/callback`,
        }
      : undefined;

  const resolvedDatabaseUrl = overrides.databaseUrl ?? databaseUrl;
  const resolvedJwtSecret = overrides.jwtSecret ?? jwtSecretFromEnv;

  if (parsed.NODE_ENV === "production") {
    if (!resolvedDatabaseUrl) {
      throw new Error(
        "DATABASE_URL or DATABASE_URL_FILE is required in production.",
      );
    }
    if (!resolvedJwtSecret) {
      throw new Error(
        "JWT_SECRET or JWT_SECRET_FILE is required in production.",
      );
    }
    if (resolvedJwtSecret.length < 32) {
      throw new Error(
        "JWT_SECRET must be at least 32 characters in production.",
      );
    }
  }

  const extraOrigins = (parsed.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    databaseUrl,
    databaseSslCa,
    pgliteDataDir: parsed.PGLITE_DATA_DIR ?? ".pglite/dev-db",
    webOrigin: parsed.WEB_ORIGIN,
    mcpAllowedOrigins: extraOrigins,
    mcpUiDistDir: parsed.PULSEGRID_MCP_UI_DIR,
    jwtSecret: jwtSecretFromEnv ?? DEV_JWT_FALLBACK,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === "production",
    trustProxy: parsed.TRUST_PROXY ?? parsed.NODE_ENV === "production",
    accessTokenTtlSeconds: parsed.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: parsed.REFRESH_TOKEN_TTL_SECONDS,
    googleOAuth,
    ...overrides,
  };
}
