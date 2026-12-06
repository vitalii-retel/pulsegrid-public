import "dotenv/config";
import { readFileSync } from "node:fs";
import { defineConfig } from "prisma/config";

const fallbackDatabaseUrl =
  "postgresql://pulsegrid:pulsegrid@127.0.0.1:5432/pulsegrid?schema=public";

function resolveDatabaseUrl(): string {
  const secretFile =
    process.env.MIGRATION_DATABASE_URL_FILE ?? process.env.DATABASE_URL_FILE;
  if (secretFile) {
    const content = readFileSync(secretFile, "utf8").trim();
    if (!content) {
      throw new Error(`Database URL secret file '${secretFile}' is empty.`);
    }
    return content;
  }

  return (
    process.env.MIGRATION_DATABASE_URL ??
    process.env.DATABASE_URL ??
    fallbackDatabaseUrl
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: resolveDatabaseUrl(),
  },
});
