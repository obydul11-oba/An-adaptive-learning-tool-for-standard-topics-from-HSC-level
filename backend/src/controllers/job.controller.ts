import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { jobService } from "../services/job.service.js";

export const jobController = {
  async getStatus(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const status = await jobService.getJobStatus(req.params.id!, req.user.id);
    res.status(200).json(status);
  },
};
