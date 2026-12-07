import mongoose, { Document, Schema, Types } from "mongoose";
import {
  EXTRACTION_METHODS,
  ExtractionMethod,
  PAGE_CLASSES,
  PAGE_QUALITIES,
  PageClass,
  PageQuality,
} from "../schemas/enums.js";

export interface IPageFlags {
  formulaRisk: boolean;
  tablePresent: boolean;
  hasVectorGraphics: boolean;
  legacyFont: boolean;
  replacementChar: boolean;
  oddRatio: number;
  imgRatio: number;
}

export interface IFigureCrop {
  path: string;
  bbox: [number, number, number, number];
  captionBn: string | null;
}

export interface IFormulaCrop {
  path: string;
  bbox: [number, number, number, number];
  rawText: string;
  latex: string | null;
  confidence: "HIGH" | "LOW";
}

export interface IExtractedTable {
  rows: string[][];
  rowCount: number;
  colCount: number;
}

export interface IHeadingCandidate {
  text: string;
  level: number;
  fontSize: number;
  isBold: boolean;
}

export interface IBilingualTerm {
  termBn: string;
  termEn: string;
}

export interface IPageAssets {
  pageImagePath: string | null;
  figureCrops: IFigureCrop[];
  formulaCrops: IFormulaCrop[];
  tables: IExtractedTable[];
  headings: IHeadingCandidate[];
  bilingualTerms: IBilingualTerm[];
  removedHeadersFooters: string[];
}

export interface IDocumentPage extends Document {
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
  createdAt: Date;
  updatedAt: Date;
}

const documentPageSchema = new Schema<IDocumentPage>(
  {
    documentId: {
      type: Schema.Types.ObjectId,
      ref: "Document",
      required: true,
    },
    pdfIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    printedLabel: {
      type: String,
      default: null,
    },
    pageClass: {
      type: String,
      enum: PAGE_CLASSES,
      required: true,
    },
    method: {
      type: String,
      enum: EXTRACTION_METHODS,
      required: true,
    },
    quality: {
      type: String,
      enum: PAGE_QUALITIES,
      required: true,
    },
    qualityScore: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
    },
    ocrConfidence: {
      type: Number,
      default: null,
    },
    textDisplay: {
      type: String,
      default: "",
    },
    textSearch: {
      type: String,
      default: "",
    },
    flags: {
      type: Schema.Types.Mixed,
      required: true,
    },
    assets: {
      type: Schema.Types.Mixed,
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
    },
    extractionVersion: {
      type: String,
      default: "v1",
      required: true,
    },
  },
  {
    timestamps: true,
    collection: "document_pages",
  }
);

documentPageSchema.index({ documentId: 1, pdfIndex: 1 }, { unique: true });
documentPageSchema.index({ documentId: 1, quality: 1 });

export const DocumentPageModel = mongoose.model<IDocumentPage>(
  "DocumentPage",
  documentPageSchema
);
