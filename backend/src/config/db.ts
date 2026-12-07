import mongoose, { ClientSession } from "mongoose";
import { env } from "./env.js";
import { logger } from "../core/logger.js";

export async function connectDb(uri: string = env.MONGO_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri);
  logger.info({ db: mongoose.connection.name }, "Connected to MongoDB");
  return mongoose;
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("Disconnected from MongoDB");
  }
}

export function isDbReady(): boolean {
  return mongoose.connection.readyState === 1;
}

/**
 * Executes a callback inside a MongoDB multi-document transaction.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
