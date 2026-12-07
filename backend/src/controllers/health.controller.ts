import { Request, Response } from "express";
import { isDbReady } from "../config/db.js";
import { storageService } from "../services/storage.service.js";

export const healthController = {
  async check(_req: Request, res: Response): Promise<void> {
    const dbReady = isDbReady();
    const storageReady = await storageService.checkWritable();

    const healthy = dbReady && storageReady;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      db: dbReady,
      storage: storageReady,
    });
  },
};
