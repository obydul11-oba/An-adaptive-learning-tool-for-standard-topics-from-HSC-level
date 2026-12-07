import mongoose, { Document, Schema } from "mongoose";

export interface ISubject extends Document {
  code: string;
  curriculum: string;
  nameBn: string;
  nameEn: string;
  isActive: boolean;
  settings: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const subjectSchema = new Schema<ISubject>(
  {
    code: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    curriculum: {
      type: String,
      required: true,
      default: "NCTB-HSC",
      trim: true,
    },
    nameBn: {
      type: String,
      required: true,
      trim: true,
    },
    nameEn: {
      type: String,
      required: true,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    settings: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: "subjects",
  }
);

subjectSchema.index({ code: 1, curriculum: 1 }, { unique: true });

export const SubjectModel = mongoose.model<ISubject>("Subject", subjectSchema);
