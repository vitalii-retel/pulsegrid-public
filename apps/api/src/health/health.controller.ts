import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";

@Controller("health")
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  check() {
    return {
      status: "ok",
      service: "pulsegrid-api",
    };
  }

  @Get("ready")
  async ready() {
    const dbOk = await this.prisma.ping();
    if (!dbOk) {
      throw new ServiceUnavailableException({
        status: "error",
        service: "pulsegrid-api",
        database: "unreachable",
      });
    }

    return {
      status: "ok",
      service: "pulsegrid-api",
      database: "ok",
    };
  }
}
