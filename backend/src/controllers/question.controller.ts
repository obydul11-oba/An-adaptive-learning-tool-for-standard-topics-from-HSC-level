import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { questionService } from "../services/question.service.js";

export const questionController = {
  async getById(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await questionService.getQuestion(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async getSolution(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await questionService.getSolution(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async recordAttempt(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await questionService.recordAttempt(req.params.id!, req.user.id, req.body);
    res.status(201).json(result);
  },

  async report(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await questionService.reportQuestion(
      req.params.id!,
      req.user.id,
      req.body.reason
    );
    res.status(200).json(result);
  },
};
