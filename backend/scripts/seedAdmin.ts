import { connectDb, disconnectDb } from "../src/config/db.js";
import { logger } from "../src/core/logger.js";
import { seedService } from "../src/services/seed.service.js";

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

/**
 * Creates or promotes a platform ADMIN user from CLI flags or ADMIN_EMAIL/ADMIN_PASSWORD env vars.
 * Usage: npx tsx scripts/seedAdmin.ts --email admin@example.com --password "..." [--name "Admin"]
 */
async function main() {
  const email = readArg("--email") ?? process.env.ADMIN_EMAIL;
  const password = readArg("--password") ?? process.env.ADMIN_PASSWORD;
  const displayName = readArg("--name") ?? process.env.ADMIN_DISPLAY_NAME ?? "Platform Admin";

  if (!email || !password) {
    console.error(
      "Usage: npx tsx scripts/seedAdmin.ts --email <email> --password <strongPassword> [--name <displayName>]"
    );
    process.exit(1);
  }

  await connectDb();
  const res = await seedService.seedAdminUser({ email, password, displayName });
  logger.info(res, "Admin user ready");
  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
