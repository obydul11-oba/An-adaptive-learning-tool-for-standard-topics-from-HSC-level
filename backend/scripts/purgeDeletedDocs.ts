import { connectDb, disconnectDb } from "../src/config/db.js";
import { logger } from "../src/core/logger.js";
import { documentService } from "../src/services/document.service.js";

/**
 * Hard-deletes expired soft-deleted documents and ensures stored files are removed (PDF §18.1).
 * Usage: npx tsx scripts/purgeDeletedDocs.ts [--days 7]
 */
async function main() {
  const daysIdx = process.argv.indexOf("--days");
  const days = daysIdx >= 0 ? Number(process.argv[daysIdx + 1] ?? "7") : 7;

  await connectDb();
  const { purged, cutoff } = await documentService.purgeExpiredDocuments(days);

  logger.info({ purged, cutoff: cutoff.toISOString() }, "Purged expired soft-deleted documents");
  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
