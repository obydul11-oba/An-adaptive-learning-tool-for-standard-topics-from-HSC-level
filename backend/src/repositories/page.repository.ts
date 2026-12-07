import { ClientSession, Types } from "mongoose";
import {
  DocumentPageModel,
  IDocumentPage,
  IPageAssets,
  IPageFlags,
} from "../models/documentPage.model.js";
import { ExtractionMethod, PageClass, PageQuality } from "../schemas/enums.js";

export interface UpsertDocumentPageInput {
  documentId: Types.ObjectId;
  pdfIndex: number;
  printedLabel: string | null;
  pageClass: PageClass;
  method: ExtractionMethod;
  quality: PageQuality;
  qualityScore: number;
  ocrConfidence: number | null;
  textDisplay: string;
  textSearch: string;
  flags: IPageFlags;
  assets: IPageAssets;
  contentHash: string;
  extractionVersion: string;
}

export class PageRepository {
  async upsertPage(
    input: UpsertDocumentPageInput,
    session?: ClientSession
  ): Promise<IDocumentPage> {
    return DocumentPageModel.findOneAndUpdate(
      { documentId: input.documentId, pdfIndex: input.pdfIndex },
      { $set: input },
      { upsert: true, new: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) }
    ).exec();
  }

  async findByDocumentId(documentId: string | Types.ObjectId): Promise<IDocumentPage[]> {
    return DocumentPageModel.find({ documentId }).sort({ pdfIndex: 1 }).exec();
  }

  async findUsableByDocumentId(documentId: string | Types.ObjectId): Promise<IDocumentPage[]> {
    return DocumentPageModel.find({
      documentId,
      quality: { $in: ["GOOD", "FAIR"] },
      pageClass: { $ne: "BLANK" },
    })
      .sort({ pdfIndex: 1 })
      .exec();
  }

  async deleteByDocumentId(
    documentId: string | Types.ObjectId,
    session?: ClientSession
  ): Promise<void> {
    await DocumentPageModel.deleteMany({ documentId }, session ? { session } : undefined).exec();
  }
}

export const pageRepository = new PageRepository();
