import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().trim().email("বৈধ ইমেইল দিন।").toLowerCase().max(255),
  password: z.string().min(8, "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।").max(128),
  displayName: z.string().trim().min(2, "নাম কমপক্ষে ২ অক্ষরের হতে হবে।").max(100),
});

export const loginSchema = z.object({
  email: z.string().trim().email("বৈধ ইমেইল দিন।").toLowerCase().max(255),
  password: z.string().min(1, "পাসওয়ার্ড দিন।").max(128),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
