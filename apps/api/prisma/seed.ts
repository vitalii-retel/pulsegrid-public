import "dotenv/config";
import { PasswordService } from "../src/auth/password.service.js";
import { loadAppConfig } from "../src/config/env.js";
import { DemoSeedService } from "../src/demo/demo-seed.service.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

async function runSeed() {
  const config = loadAppConfig();
  const prisma = new PrismaService(config);
  await prisma.onModuleInit();

  try {
    const demoSeed = new DemoSeedService(prisma, new PasswordService());
    const result = await demoSeed.ensureDemoWorkspace();
    console.log(
      `Demo workspace ready (workspaceId=${result.workspaceId}, seededNow=${result.seededNow})`,
    );
  } finally {
    await prisma.onModuleDestroy();
  }
}

runSeed().catch((err) => {
  console.error("Failed to seed Demo Workspace:", err);
  process.exit(1);
});
