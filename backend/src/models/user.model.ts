import mongoose, { Document, Schema } from "mongoose";
import { USER_ROLES, UserRole } from "../schemas/enums.js";

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  dailyUploadQuota: number;
  refreshTokenHash: string | null;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: "STUDENT",
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    dailyUploadQuota: {
      type: Number,
      default: 10,
      required: true,
    },
    refreshTokenHash: {
      type: String,
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: "users",
  }
);

export const UserModel = mongoose.model<IUser>("User", userSchema);
