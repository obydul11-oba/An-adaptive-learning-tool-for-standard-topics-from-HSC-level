import { Request, Response } from "express";
import { subjectService } from "../services/subject.service.js";

export const subjectController = {
  async list(_req: Request, res: Response): Promise<void> {
    const items = await subjectService.listActiveSubjects();
    res.status(200).json({ items });
  },
};
