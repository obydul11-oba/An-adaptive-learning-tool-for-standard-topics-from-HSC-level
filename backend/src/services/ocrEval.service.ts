/**
 * Evaluation helpers for OCR quality benchmarking (PDF §11.4 & §25.2).
 * Computes Character Error Rate (CER) and Word Error Rate (WER) on NFC-normalized text.
 */

function levenshteinDistance<T>(a: readonly T[], b: readonly T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = ai === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n]!;
}

export interface OcrAccuracyReport {
  cer: number;
  wer: number;
  refChars: number;
  refWords: number;
  charEdits: number;
  wordEdits: number;
}

export function computeOcrMetrics(referenceText: string, hypothesisText: string): OcrAccuracyReport {
  const refNorm = referenceText.normalize("NFC").replace(/\s+/g, " ").trim();
  const hypNorm = hypothesisText.normalize("NFC").replace(/\s+/g, " ").trim();

  const refChars = Array.from(refNorm);
  const hypChars = Array.from(hypNorm);
  const charEdits = levenshteinDistance(refChars, hypChars);
  const cer = refChars.length > 0 ? charEdits / refChars.length : hypChars.length === 0 ? 0 : 1;

  const refWords = refNorm ? refNorm.split(" ") : [];
  const hypWords = hypNorm ? hypNorm.split(" ") : [];
  const wordEdits = levenshteinDistance(refWords, hypWords);
  const wer = refWords.length > 0 ? wordEdits / refWords.length : hypWords.length === 0 ? 0 : 1;

  return {
    cer: Number(cer.toFixed(4)),
    wer: Number(wer.toFixed(4)),
    refChars: refChars.length,
    refWords: refWords.length,
    charEdits,
    wordEdits,
  };
}
