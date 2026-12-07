import { assertPasswordStrength, hashPassword } from "../core/password.js";
import { SeedSubjectInput, subjectRepository } from "../repositories/subject.repository.js";
import { userRepository } from "../repositories/user.repository.js";

export const DEFAULT_SUBJECTS: SeedSubjectInput[] = [
  {
    code: "physics",
    curriculum: "NCTB-HSC",
    nameBn: "পদার্থবিজ্ঞান",
    nameEn: "Physics",
    isActive: true,
    settings: {
      levelDistribution: { 1: 0.5, 2: 0.35, 3: 0.15 },
    },
  },
  {
    code: "chemistry",
    curriculum: "NCTB-HSC",
    nameBn: "রসায়ন",
    nameEn: "Chemistry",
    isActive: true,
    settings: {
      levelDistribution: { 1: 0.5, 2: 0.35, 3: 0.15 },
    },
  },
];

/**
 * Provides idempotent database seeding helpers safe to run at startup or via CLI.
 */
export class SeedService {
  async seedDefaultSubjects(): Promise<void> {
    for (const subject of DEFAULT_SUBJECTS) {
      await subjectRepository.upsert(subject);
    }
  }

  async seedAdminUser(params: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<{ id: string; email: string; action: "created" | "updated" }> {
    const email = params.email.toLowerCase().trim();
    const displayName = params.displayName?.trim() || "Platform Admin";
    assertPasswordStrength(params.password);
    const passwordHash = await hashPassword(params.password);

    const existing = await userRepository.findByEmail(email);
    if (existing) {
      await userRepository.promoteOrResetAdmin(existing._id, passwordHash, displayName);
      return { id: String(existing._id), email, action: "updated" };
    }

    const created = await userRepository.create({
      email,
      passwordHash,
      displayName,
      role: "ADMIN",
      dailyUploadQuota: 1000,
    });
    return { id: String(created._id), email, action: "created" };
  }
}

export const seedService = new SeedService();
