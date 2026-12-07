import { z } from "zod";
import { VisionOcrFallback } from "./ocr.service.js";
import { promptLoaderService } from "./llm/promptLoader.service.js";
import { modelRouter, ModelRouter } from "./llm/router.service.js";

const FormulaTranscriptionSchema = z.object({
  latex: z.string().min(1),
  confidence: z.enum(["HIGH", "LOW"]),
});

export class LlmVisionOcrAdapter implements VisionOcrFallback {
  constructor(
    private readonly router: ModelRouter = modelRouter,
    private readonly context: { jobId: string; documentId: string; maxCostUsd?: number }
  ) {}

  async transcribePage(imagePng: Buffer): Promise<{ text: string }> {
    const prompt = await promptLoaderService.render("ocr/transcribe.md.njk", {});
    const spec = this.router.resolveModelForRole("vision_ocr");
    // Use structured wrapper with single text field so tracking & retry apply uniformly
    const PageSchema = z.object({ text: z.string() });
    const res = await this.router.generateStructured({
      role: "vision_ocr",
      system: prompt.system,
      user: `${prompt.user}\nReturn JSON: { "text": "..." }`,
      schema: PageSchema,
      images: [imagePng],
      tracking: {
        jobId: this.context.jobId,
        documentId: this.context.documentId,
        agent: "ocr_fallback",
        node: "vision_transcribe_page",
        promptName: prompt.name,
        promptVersion: prompt.version,
        maxCostUsd: this.context.maxCostUsd,
        modelOverrides: { vision_ocr: `${spec.provider}:${spec.model}` },
      },
    });
    return res.parsed;
  }

  async transcribeFormula(
    imagePng: Buffer
  ): Promise<{ latex: string; confidence: "HIGH" | "LOW" }> {
    const res = await this.router.generateStructured({
      role: "vision_ocr",
      system:
        "Transcribe the cropped mathematical/chemical equation image into clean LaTeX. Set confidence='LOW' if any symbol is blurry or ambiguous. Output JSON: { latex, confidence }.",
      user: "Transcribe this formula image into LaTeX.",
      schema: FormulaTranscriptionSchema,
      images: [imagePng],
      tracking: {
        jobId: this.context.jobId,
        documentId: this.context.documentId,
        agent: "ocr_fallback",
        node: "vision_transcribe_formula",
        promptName: "vision_formula",
        promptVersion: "1.0.0",
        maxCostUsd: this.context.maxCostUsd,
      },
    });
    return res.parsed;
  }
}
