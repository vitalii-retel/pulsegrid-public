import "dotenv/config";
import { Logger } from "@nestjs/common";
import { createPulseGridApp } from "./app-factory.js";

async function bootstrap() {
  const { app, config } = await createPulseGridApp();
  app.enableShutdownHooks();
  await app.listen(config.port);
  Logger.log(
    `PulseGrid API listening on http://localhost:${config.port}/api/v1`,
    "Bootstrap",
  );
}

bootstrap().catch((err) => {
  console.error("Failed to start PulseGrid API:", err);
  process.exit(1);
});
