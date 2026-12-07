import { Errors } from "../core/errors.js";
import { ISubject } from "../models/subject.model.js";
import { subjectRepository } from "../repositories/subject.repository.js";

export interface SubjectDto {
  id: string;
  code: string;
  nameBn: string;
  nameEn: string;
  curriculum: string;
}

function toSubjectDto(s: ISubject): SubjectDto {
  return {
    id: String(s._id),
    code: s.code,
    nameBn: s.nameBn,
    nameEn: s.nameEn,
    curriculum: s.curriculum,
  };
}

export class SubjectService {
  async listActiveSubjects(): Promise<SubjectDto[]> {
    const subjects = await subjectRepository.findAllActive();
    return subjects.map(toSubjectDto);
  }

  async requireActiveSubject(code: string): Promise<ISubject> {
    const subject = await subjectRepository.findActiveByCode(code);
    if (!subject) {
      throw Errors.notFound("SUBJECT_NOT_FOUND", "নির্বাচিত বিষয়টি পাওয়া যায়নি।");
    }
    return subject;
  }
}

export const subjectService = new SubjectService();
