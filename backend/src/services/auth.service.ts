import { env } from "../config/env.js";
import { Errors } from "../core/errors.js";
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "../core/jwt.js";
import { assertPasswordStrength, hashPassword, verifyPassword } from "../core/password.js";
import { IUser } from "../models/user.model.js";
import { userRepository } from "../repositories/user.repository.js";
import { LoginInput, RegisterInput } from "../schemas/auth.schema.js";
import { UserRole } from "../schemas/enums.js";

export interface PublicUserDto {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  dailyUploadQuota: number;
}

export interface AuthTokenResponse {
  user: PublicUserDto;
  accessToken: string;
  refreshToken: string;
}

function toPublicUser(user: IUser): PublicUserDto {
  return {
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    dailyUploadQuota: user.dailyUploadQuota,
  };
}

export class AuthService {
  async register(input: RegisterInput): Promise<AuthTokenResponse> {
    assertPasswordStrength(input.password);

    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw Errors.conflict("EMAIL_EXISTS", "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট তৈরি করা হয়েছে।");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await userRepository.create({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
      role: "STUDENT",
      dailyUploadQuota: env.DAILY_UPLOAD_QUOTA,
    });

    const accessToken = signAccessToken(String(user._id), user.role, user.tokenVersion);
    const { token: refreshToken } = signRefreshToken(String(user._id), user.tokenVersion);
    await userRepository.setRefreshTokenHash(String(user._id), hashToken(refreshToken));

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken,
    };
  }

  async login(input: LoginInput): Promise<AuthTokenResponse> {
    const user = await userRepository.findByEmail(input.email);
    if (!user || !user.isActive) {
      throw Errors.unauthorized("INVALID_CREDENTIALS", "ইমেইল বা পাসওয়ার্ড সঠিক নয়।");
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw Errors.unauthorized("INVALID_CREDENTIALS", "ইমেইল বা পাসওয়ার্ড সঠিক নয়।");
    }

    const accessToken = signAccessToken(String(user._id), user.role, user.tokenVersion);
    const { token: refreshToken } = signRefreshToken(String(user._id), user.tokenVersion);
    await userRepository.setRefreshTokenHash(String(user._id), hashToken(refreshToken));

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken,
    };
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokenResponse> {
    const payload = verifyRefreshToken(rawRefreshToken);
    const user = await userRepository.findById(payload.sub);

    if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
      throw Errors.unauthorized("INVALID_REFRESH_TOKEN", "সেশন বৈধ নয়, আবার লগইন করুন।");
    }

    const incomingHash = hashToken(rawRefreshToken);
    if (!user.refreshTokenHash || user.refreshTokenHash !== incomingHash) {
      // Possible token reuse: revoke all active sessions for safety
      await userRepository.invalidateSessions(String(user._id));
      throw Errors.unauthorized("INVALID_REFRESH_TOKEN", "সেশন বাতিল করা হয়েছে, আবার লগইন করুন।");
    }

    const accessToken = signAccessToken(String(user._id), user.role, user.tokenVersion);
    const { token: refreshToken } = signRefreshToken(String(user._id), user.tokenVersion);
    await userRepository.setRefreshTokenHash(String(user._id), hashToken(refreshToken));

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken,
    };
  }

  async logout(userId: string): Promise<void> {
    await userRepository.invalidateSessions(userId);
  }

  async getMe(userId: string): Promise<PublicUserDto> {
    const user = await userRepository.findById(userId);
    if (!user || !user.isActive) {
      throw Errors.unauthorized("UNAUTHORIZED", "ব্যবহারকারী খুঁজে পাওয়া যায়নি।");
    }
    return toPublicUser(user);
  }

  async authenticateAccessToken(token: string): Promise<PublicUserDto> {
    const payload = verifyAccessToken(token);
    const user = await userRepository.findById(payload.sub);
    if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
      throw Errors.unauthorized("UNAUTHORIZED", "সেশন বৈধ নয়, আবার লগইন করুন।");
    }
    return toPublicUser(user);
  }
}

export const authService = new AuthService();
