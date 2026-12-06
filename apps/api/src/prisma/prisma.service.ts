import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";
import {
  startEmbeddedPGlite,
  type PGliteServerHandle,
} from "./pglite-dev.js";

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private pool: Pool | null = null;
  private clientInstance: PrismaClient | null = null;
  private embeddedPglite: PGliteServerHandle | null = null;

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {}

  get client(): PrismaClient {
    if (!this.clientInstance) {
      throw new Error("PrismaService has not been initialized yet.");
    }
    return this.clientInstance;
  }

  async onModuleInit(): Promise<void> {
    let connectionString = this.config.databaseUrl;

    if (!connectionString) {
      if (this.config.nodeEnv === "production") {
        throw new Error("DATABASE_URL must be configured in production.");
      }

      const dataDir =
        this.config.nodeEnv === "test"
          ? "memory://"
          : this.config.pgliteDataDir;

      this.logger.log(
        `No DATABASE_URL set; starting embedded PGlite PostgreSQL (${dataDir})`,
      );
      this.embeddedPglite = await startEmbeddedPGlite(dataDir);
      connectionString = this.embeddedPglite.connectionString;
    }

    this.pool = new Pool({
      connectionString,
      max: this.embeddedPglite ? 1 : 10,
      ...(this.config.databaseSslCa && !this.embeddedPglite
        ? {
            ssl: {
              ca: this.config.databaseSslCa,
              rejectUnauthorized: true,
            },
          }
        : {}),
    });
    const adapter = new PrismaPg(this.pool);
    this.clientInstance = new PrismaClient({ adapter });
    await this.clientInstance.$connect();
  }

  async ping(): Promise<boolean> {
    if (!this.pool) {
      return false;
    }
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.clientInstance) {
      await this.clientInstance.$disconnect();
      this.clientInstance = null;
    }
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.embeddedPglite) {
      await this.embeddedPglite.stop();
      this.embeddedPglite = null;
    }
  }
}
