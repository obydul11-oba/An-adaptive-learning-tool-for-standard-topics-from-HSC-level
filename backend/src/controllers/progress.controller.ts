import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { progressService } from "../services/progress.service.js";

export const progressController = {
  async myProgress(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await progressService.getMyProgress(req.user.id);
    res.status(200).json(result);
  },
};
