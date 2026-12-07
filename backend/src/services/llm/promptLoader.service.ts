import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nunjucks from "nunjucks";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolvePromptsDir(): string {
  const relToSrc = path.resolve(__dirname, "../../prompts");
  return relToSrc;
}

export interface RenderedPrompt {
  name: string;
  version: string;
  system: string;
  user: string;
}

export interface PagePromptChunk {
  pdfIndex: number;
  printedLabel: string | null;
  text: string;
}

/**
 * Neutralizes XML-like delimiter tags inside untrusted PDF content so injected instructions
 * cannot break out of <textbook_content> (PDF §24.5).
 */
export function escapeTextbookDelimiters(text: string): string {
  return text.replace(/<\/?textbook_content>/gi, "[textbook_content]");
}

export function formatTextbookPagesXml(pages: PagePromptChunk[]): string {
  const inner = pages
    .map((p) => {
      const label = p.printedLabel ?? String(p.pdfIndex + 1);
      const safeText = escapeTextbookDelimiters(p.text);
      return `<page pdf_index="${p.pdfIndex}" printed_label="${label}">\n${safeText}\n</page>`;
    })
    .join("\n");
  return `<textbook_content>\n${inner}\n</textbook_content>`;
}

export class PromptLoaderService {
  private readonly env: nunjucks.Environment;
  private readonly promptsDir: string;

  constructor(promptsDir: string = resolvePromptsDir()) {
    this.promptsDir = promptsDir;
    this.env = nunjucks.configure(promptsDir, {
      autoescape: false,
      trimBlocks: true,
      lstripBlocks: true,
    });
  }

  private parseTemplateSections(raw: string, fallbackName: string): {
    name: string;
    version: string;
    systemTemplate: string;
    userTemplate: string;
  } {
    let name = fallbackName;
    let version = "1.0.0";
    let body = raw;

    const headerMatch = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
    if (headerMatch) {
      const header = headerMatch[1] ?? "";
      body = headerMatch[2] ?? "";
      const nameMatch = header.match(/^name:\s*(.+)$/m);
      const verMatch = header.match(/^version:\s*(.+)$/m);
      if (nameMatch?.[1]) name = nameMatch[1].trim();
      if (verMatch?.[1]) version = verMatch[1].trim();
    }

    const parts = body.split(/^===USER===\s*$/m);
    const systemTemplate = (parts[0] ?? "").replace(/^===SYSTEM===\s*$/m, "").trim();
    const userTemplate = (parts[1] ?? "").trim();

    return { name, version, systemTemplate, userTemplate };
  }

  async render(
    templateRelPath: string,
    context: Record<string, unknown>
  ): Promise<RenderedPrompt> {
    const absPath = path.join(this.promptsDir, templateRelPath);
    const raw = await fs.readFile(absPath, "utf8");
    const sharedPath = path.join(this.promptsDir, "sharedRules.md.njk");
    const sharedRules = await fs.readFile(sharedPath, "utf8").catch(() => "");

    const parsed = this.parseTemplateSections(raw, templateRelPath);
    const fullCtx = { ...context, shared_rules: sharedRules.trim() };

    const system = this.env.renderString(parsed.systemTemplate, fullCtx).trim();
    const user = this.env.renderString(parsed.userTemplate, fullCtx).trim();

    return {
      name: parsed.name,
      version: parsed.version,
      system,
      user,
    };
  }
}

export const promptLoaderService = new PromptLoaderService();
