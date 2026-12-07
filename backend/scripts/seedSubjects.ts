import { connectDb, disconnectDb } from "../src/config/db.js";
import { logger } from "../src/core/logger.js";
import { DEFAULT_SUBJECTS, seedService } from "../src/services/seed.service.js";

export { DEFAULT_SUBJECTS };

export async function seedDefaultSubjects(): Promise<void> {
  await seedService.seedDefaultSubjects();
}

const isDirectRun =
  process.argv[1]?.endsWith("seedSubjects.ts") || process.argv[1]?.endsWith("seedSubjects.js");

if (isDirectRun) {
  (async () => {
    await connectDb();
    await seedService.seedDefaultSubjects();
    logger.info("Seeded default NCTB HSC subjects (physics, chemistry)");
    await disconnectDb();
  })().catch(async (err) => {
    logger.error({ err }, "Failed to seed subjects");
    await disconnectDb().catch(() => undefined);
    process.exit(1);
  });
}
