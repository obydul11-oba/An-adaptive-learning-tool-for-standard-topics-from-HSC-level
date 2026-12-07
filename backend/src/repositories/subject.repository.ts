import { ISubject, SubjectModel } from "../models/subject.model.js";

export interface SeedSubjectInput {
  code: string;
  curriculum: string;
  nameBn: string;
  nameEn: string;
  isActive: boolean;
  settings?: Record<string, unknown>;
}

export class SubjectRepository {
  async findAllActive(): Promise<ISubject[]> {
    return SubjectModel.find({ isActive: true }).sort({ code: 1 }).exec();
  }

  async findActiveByCode(code: string, curriculum = "NCTB-HSC"): Promise<ISubject | null> {
    return SubjectModel.findOne({
      code: code.toLowerCase().trim(),
      curriculum,
      isActive: true,
    }).exec();
  }

  async upsert(data: SeedSubjectInput): Promise<ISubject> {
    return SubjectModel.findOneAndUpdate(
      { code: data.code.toLowerCase().trim(), curriculum: data.curriculum },
      { $set: data },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).exec();
  }
}

export const subjectRepository = new SubjectRepository();
