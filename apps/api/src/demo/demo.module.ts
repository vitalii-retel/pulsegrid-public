import { Module } from "@nestjs/common";
import { PasswordService } from "../auth/password.service.js";
import { DemoSeedService } from "./demo-seed.service.js";

@Module({
  providers: [PasswordService, DemoSeedService],
  exports: [DemoSeedService],
})
export class DemoModule {}
