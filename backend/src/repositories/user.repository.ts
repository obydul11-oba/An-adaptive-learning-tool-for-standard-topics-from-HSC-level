import { ClientSession, Types } from "mongoose";
import { IUser, UserModel } from "../models/user.model.js";
import { UserRole } from "../schemas/enums.js";

export interface CreateUserRecord {
  email: string;
  passwordHash: string;
  displayName: string;
  role?: UserRole;
  dailyUploadQuota?: number;
}

export class UserRepository {
  async findByEmail(email: string): Promise<IUser | null> {
    return UserModel.findOne({ email: email.toLowerCase().trim() }).exec();
  }

  async findById(id: string | Types.ObjectId): Promise<IUser | null> {
    return UserModel.findById(id).exec();
  }

  async create(data: CreateUserRecord, session?: ClientSession): Promise<IUser> {
    const [doc] = await UserModel.create([data], session ? { session } : undefined);
    if (!doc) throw new Error("Failed to create user record");
    return doc;
  }

  async setRefreshTokenHash(
    userId: string | Types.ObjectId,
    refreshTokenHash: string | null
  ): Promise<void> {
    await UserModel.updateOne({ _id: userId }, { $set: { refreshTokenHash } }).exec();
  }

  async invalidateSessions(userId: string | Types.ObjectId): Promise<void> {
    await UserModel.updateOne(
      { _id: userId },
      { $set: { refreshTokenHash: null }, $inc: { tokenVersion: 1 } }
    ).exec();
  }

  async promoteOrResetAdmin(
    userId: string | Types.ObjectId,
    passwordHash: string,
    displayName?: string
  ): Promise<IUser | null> {
    const update: Record<string, unknown> = {
      role: "ADMIN",
      isActive: true,
      passwordHash,
      refreshTokenHash: null,
    };
    if (displayName) update.displayName = displayName;
    return UserModel.findOneAndUpdate(
      { _id: userId },
      { $set: update, $inc: { tokenVersion: 1 } },
      { new: true }
    ).exec();
  }
}

export const userRepository = new UserRepository();
