import argon2 from "argon2";
import { Errors } from "./errors.js";

const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password123",
  "qwerty123",
  "abc12345",
  "letmein123",
  "admin123",
  "iloveyou",
]);

export function assertPasswordStrength(password: string): void {
  if (password.length < 8 || password.length > 128) {
    throw Errors.unprocessable(
      "WEAK_PASSWORD",
      "পাসওয়ার্ড কমপক্ষে ৮ এবং সর্বোচ্চ ১২৮ অক্ষরের হতে হবে।"
    );
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw Errors.unprocessable(
      "WEAK_PASSWORD",
      "এই পাসওয়ার্ডটি খুব সাধারণ, অনুগ্রহ করে একটি শক্তিশালী পাসওয়ার্ড দিন।"
    );
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasDigitOrSymbol = /[\d\W_]/.test(password);
  if (!hasLetter || !hasDigitOrSymbol) {
    throw Errors.unprocessable(
      "WEAK_PASSWORD",
      "পাসওয়ার্ডে অন্তত একটি অক্ষর এবং একটি সংখ্যা বা বিশেষ চিহ্ন থাকতে হবে।"
    );
  }
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
