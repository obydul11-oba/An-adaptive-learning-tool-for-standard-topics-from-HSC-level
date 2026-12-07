import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { chapterService } from "../services/chapter.service.js";

export const chapterController = {
  async analysis(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await chapterService.getChapterAnalysis(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async topics(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await chapterService.getChapterTopics(req.params.id!, req.user.id);
    res.status(200).json(result);
  },
};
