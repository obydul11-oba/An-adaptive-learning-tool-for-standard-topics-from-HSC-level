import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { adminService } from "../services/admin.service.js";

export const adminController = {
  async reviewQueue(req: Request, res: Response): Promise<void> {
    const result = await adminService.getReviewQueue(req.query as never);
    res.status(200).json(result);
  },

  async reviewQuestion(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await adminService.reviewQuestion(req.params.id!, req.user.id, req.body);
    res.status(200).json(result);
  },

  async documentRuns(req: Request, res: Response): Promise<void> {
    const result = await adminService.getDocumentRuns(req.params.id!);
    res.status(200).json(result);
  },
};
