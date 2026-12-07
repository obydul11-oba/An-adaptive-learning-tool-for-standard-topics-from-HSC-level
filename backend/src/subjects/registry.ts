import { Errors } from "../core/errors.js";
import { SubjectModule } from "./base.contract.js";
import { chemistryModule } from "./chemistry/chemistry.module.js";
import { physicsModule } from "./physics/physics.module.js";

const REGISTRY = new Map<string, SubjectModule>();

export function registerSubjectModule(mod: SubjectModule): void {
  REGISTRY.set(mod.code.toLowerCase(), mod);
}

export function getSubjectModule(code: string): SubjectModule {
  const mod = REGISTRY.get(code.toLowerCase());
  if (!mod) {
    throw Errors.notFound("SUBJECT_NOT_FOUND", `বিষয়টি নিবন্ধিত নয়: ${code}`);
  }
  return mod;
}

export function listRegisteredSubjectCodes(): string[] {
  return Array.from(REGISTRY.keys());
}

registerSubjectModule(physicsModule);
registerSubjectModule(chemistryModule);
