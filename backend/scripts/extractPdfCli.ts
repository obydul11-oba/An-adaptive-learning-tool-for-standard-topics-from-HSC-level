import fs from "node:fs/promises";
import path from "node:path";
import { pageQualityService } from "../src/services/pageQuality.service.js";
import { pdfExtractionService } from "../src/services/pdfExtraction.service.js";
import { pdfValidationService } from "../src/services/pdfValidation.service.js";
import { textNormalizerService } from "../src/services/textNormalizer.service.js";

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("Usage: npx tsx scripts/extractPdfCli.ts <path-to-pdf>");
    process.exit(1);
  }

  const abs = path.resolve(filePath);
  const buffer = await fs.readFile(abs);
  const pageCount = await pdfValidationService.validate(buffer);
  const doc = pdfExtractionService.openDocument(buffer);

  const rawPages = [];
  for (let i = 0; i < pageCount; i++) {
    rawPages.push(await pdfExtractionService.extractRawPage(doc, i));
  }

  const { printedLabels, repeatedNoise } =
    pdfExtractionService.detectHeadersFootersAndLabels(rawPages);

  const report = rawPages.map((raw) => {
    const { keptLines, removed } = pdfExtractionService.stripHeadersFooters(raw, repeatedNoise);
    const ordered = pdfExtractionService.sortLinesReadingOrder(keptLines, raw.width);
    const textDisplay = textNormalizerService.normalizeDisplay(
      ordered.map((l) => l.text).join("\n")
    );
    const quality = pageQualityService.evaluate({
      pageClass: raw.pageClass,
      text: textDisplay,
      ocrConfidence: null,
    });
    return {
      pdfIndex: raw.pdfIndex,
      printedLabel: printedLabels.get(raw.pdfIndex) ?? null,
      pageClass: raw.pageClass,
      quality: quality.quality,
      qualityScore: quality.qualityScore,
      formulaRisk: quality.formulaRisk,
      headingsCount: pdfExtractionService.detectHeadings(ordered).length,
      tablesCount: pdfExtractionService.detectTablesFromLines(ordered).length,
      removedNoiseCount: removed.length,
      preview: textDisplay.slice(0, 140),
    };
  });

  console.log(JSON.stringify({ file: abs, pageCount, pages: report }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
