import fs from "node:fs/promises";
import { constants as fsConstants, createReadStream, ReadStream } from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";

export interface StorageService {
  ensureBaseDirs(): Promise<void>;
  checkWritable(): Promise<boolean>;
  saveUpload(userId: string, documentId: string, data: Buffer): Promise<string>;
  saveProcessedAsset(documentId: string, assetRelPath: string, data: Buffer): Promise<string>;
  readBuffer(relativePath: string): Promise<Buffer>;
  openReadStream(relativePath: string): ReadStream;
  deleteDocumentFiles(userId: string, documentId: string): Promise<void>;
}

export class LocalStorageService implements StorageService {
  constructor(private readonly customBaseDir?: string) {}

  private get baseDir(): string {
    return path.resolve(this.customBaseDir ?? env.STORAGE_DIR);
  }

  private resolveSafe(relativePath: string): string {
    const resolved = path.resolve(this.baseDir, relativePath);
    if (!resolved.startsWith(this.baseDir + path.sep) && resolved !== this.baseDir) {
      throw new Error("Invalid storage path traversal attempt");
    }
    return resolved;
  }

  async ensureBaseDirs(): Promise<void> {
    await fs.mkdir(path.join(this.baseDir, "uploads"), { recursive: true });
    await fs.mkdir(path.join(this.baseDir, "processed"), { recursive: true });
  }

  async checkWritable(): Promise<boolean> {
    try {
      await fs.access(this.baseDir, fsConstants.R_OK | fsConstants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  async saveUpload(userId: string, documentId: string, data: Buffer): Promise<string> {
    const relPath = path.join("uploads", userId, documentId, "original.pdf");
    const absPath = this.resolveSafe(relPath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, data);
    return relPath;
  }

  async saveProcessedAsset(
    documentId: string,
    assetRelPath: string,
    data: Buffer
  ): Promise<string> {
    const relPath = path.join("processed", documentId, assetRelPath);
    const absPath = this.resolveSafe(relPath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, data);
    return relPath;
  }

  async readBuffer(relativePath: string): Promise<Buffer> {
    const absPath = this.resolveSafe(relativePath);
    return fs.readFile(absPath);
  }

  openReadStream(relativePath: string): ReadStream {
    const absPath = this.resolveSafe(relativePath);
    return createReadStream(absPath);
  }

  async deleteDocumentFiles(userId: string, documentId: string): Promise<void> {
    const uploadDir = this.resolveSafe(path.join("uploads", userId, documentId));
    const processedDir = this.resolveSafe(path.join("processed", documentId));
    await fs.rm(uploadDir, { recursive: true, force: true });
    await fs.rm(processedDir, { recursive: true, force: true });
  }
}

export const storageService = new LocalStorageService();
