import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAppConfig } from "./env.js";

describe("loadAppConfig", () => {
  const tempDirs: string[] = [];

  function createSecretFile(filename: string, content: string): string {
    const dir = mkdtempSync(path.join(tmpdir(), "pulsegrid-env-test-"));
    tempDirs.push(dir);
    const fullPath = path.join(dir, filename);
    writeFileSync(fullPath, content, "utf8");
    return fullPath;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("loads DATABASE_URL_FILE, JWT_SECRET_FILE, and DATABASE_SSL_CA_FILE in production", () => {
    const dbFile = createSecretFile(
      "database_url",
      "postgresql://pulsegrid:secret@192.168.1.50:5432/pulsegrid?schema=public\n",
    );
    const jwtFile = createSecretFile(
      "jwt_secret",
      "0123456789abcdef0123456789abcdef0123456789abcdef\n",
    );
    const caFile = createSecretFile(
      "ca.crt",
      "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n",
    );

    const config = loadAppConfig({
      NODE_ENV: "production",
      DATABASE_URL_FILE: dbFile,
      JWT_SECRET_FILE: jwtFile,
      DATABASE_SSL_CA_FILE: caFile,
      WEB_ORIGIN: "https://pulsegrid.vitalii-retel.com",
    });

    expect(config.databaseUrl).toBe(
      "postgresql://pulsegrid:secret@192.168.1.50:5432/pulsegrid?schema=public",
    );
    expect(config.jwtSecret).toBe(
      "0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    expect(config.databaseSslCa).toContain("BEGIN CERTIFICATE");
    expect(config.cookieSecure).toBe(true);
    expect(config.trustProxy).toBe(true);
  });

  it("rejects production startup when JWT_SECRET is shorter than 32 characters", () => {
    const dbFile = createSecretFile(
      "database_url",
      "postgresql://pulsegrid:secret@192.168.1.50:5432/pulsegrid",
    );
    const shortJwtFile = createSecretFile("jwt_secret", "too-short-secret");

    expect(() =>
      loadAppConfig({
        NODE_ENV: "production",
        DATABASE_URL_FILE: dbFile,
        JWT_SECRET_FILE: shortJwtFile,
      }),
    ).toThrow(/at least 32 characters/);
  });

  it("throws a clear error when a configured secret file is missing or empty", () => {
    expect(() =>
      loadAppConfig({
        NODE_ENV: "development",
        DATABASE_URL_FILE: "/nonexistent/path/database_url",
      }),
    ).toThrow(/Failed to read DATABASE_URL_FILE/);

    const emptyFile = createSecretFile("empty_secret", "   \n");
    expect(() =>
      loadAppConfig({
        NODE_ENV: "development",
        JWT_SECRET_FILE: emptyFile,
      }),
    ).toThrow(/JWT_SECRET_FILE.*is empty/);
  });

  it("defaults trustProxy and cookieSecure to false in development", () => {
    const config = loadAppConfig({ NODE_ENV: "development" });
    expect(config.trustProxy).toBe(false);
    expect(config.cookieSecure).toBe(false);
  });
});
