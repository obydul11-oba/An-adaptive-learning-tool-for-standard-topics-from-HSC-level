import crypto from "node:crypto";
import jwt, { SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import { Errors } from "./errors.js";
import { UserRole } from "../schemas/enums.js";

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  type: "access";
}

export interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  jti: string;
  type: "refresh";
}

export function signAccessToken(userId: string, role: UserRole, tokenVersion: number): string {
  const payload: AccessTokenPayload = {
    sub: userId,
    role,
    tokenVersion,
    type: "access",
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export function signRefreshToken(userId: string, tokenVersion: number): { token: string; jti: string } {
  const jti = crypto.randomUUID();
  const payload: RefreshTokenPayload = {
    sub: userId,
    tokenVersion,
    jti,
    type: "refresh",
  };
  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions["expiresIn"],
  });
  return { token, jti };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    if (decoded.type !== "access" || !decoded.sub) {
      throw Errors.unauthorized("INVALID_TOKEN", "অবৈধ অ্যাক্সেস টোকেন।");
    }
    return decoded;
  } catch (err) {
    if (err instanceof Error && err.name === "TokenExpiredError") {
      throw Errors.unauthorized("TOKEN_EXPIRED", "সেশনের মেয়াদ শেষ হয়েছে, আবার লগইন করুন।");
    }
    throw Errors.unauthorized("INVALID_TOKEN", "অবৈধ অ্যাক্সেস টোকেন।");
  }
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
    if (decoded.type !== "refresh" || !decoded.sub || !decoded.jti) {
      throw Errors.unauthorized("INVALID_REFRESH_TOKEN", "অবৈধ রিফ্রেশ টোকেন।");
    }
    return decoded;
  } catch {
    throw Errors.unauthorized("INVALID_REFRESH_TOKEN", "রিফ্রেশ টোকেনটি বৈধ নয় বা মেয়াদ উত্তীর্ণ।");
  }
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
