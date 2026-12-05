import { readdirSync, readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface PGliteServerHandle {
  connectionString: string;
  stop: () => Promise<void>;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(currentDir, "../../prisma/migrations");

export function loadMigrationScripts(): Array<{ name: string; sql: string }> {
  const entries = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  return entries.map((dirName) => ({
    name: dirName,
    sql: readFileSync(
      path.join(MIGRATIONS_DIR, dirName, "migration.sql"),
      "utf8",
    ),
  }));
}

export async function startEmbeddedPGlite(
  dataDir?: string,
): Promise<PGliteServerHandle> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");

  if (dataDir && dataDir !== "memory://") {
    mkdirSync(dataDir, { recursive: true });
  }

  const db =
    dataDir && dataDir !== "memory://" ? new PGlite(dataDir) : new PGlite();
  await db.waitReady;

  await db.exec(`
    CREATE TABLE IF NOT EXISTS "_pulsegrid_pglite_migrations" (
      "name" TEXT PRIMARY KEY,
      "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedResult = await db.query<{ name: string }>(
    `SELECT "name" FROM "_pulsegrid_pglite_migrations";`,
  );
  const applied = new Set(appliedResult.rows.map((row) => row.name));

  for (const migration of loadMigrationScripts()) {
    if (!applied.has(migration.name)) {
      await db.exec(migration.sql);
      await db.query(
        `INSERT INTO "_pulsegrid_pglite_migrations" ("name") VALUES ($1);`,
        [migration.name],
      );
    }
  }

  const server = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port: 0,
    maxConnections: 10,
  });
  await server.start();

  const conn = server.getServerConn();
  const connectionString = `postgresql://postgres:postgres@${conn}/postgres?schema=public`;

  return {
    connectionString,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}
