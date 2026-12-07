import { Router } from "express";
import { jobController } from "../controllers/job.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { objectIdParamSchema } from "../schemas/document.schema.js";

export const jobRouter = Router();

jobRouter.get(
  "/:id",
  requireAuth,
  validate({ params: objectIdParamSchema }),
  asyncHandler(jobController.getStatus)
);
