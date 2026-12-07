import { Router } from "express";
import { adminController } from "../controllers/admin.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { requireRole } from "../middlewares/role.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { objectIdParamSchema } from "../schemas/document.schema.js";
import {
  adminReviewActionBodySchema,
  adminReviewQueueQuerySchema,
} from "../schemas/learning.schema.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole("ADMIN"));

adminRouter.get(
  "/review-queue",
  validate({ query: adminReviewQueueQuerySchema }),
  asyncHandler(adminController.reviewQueue)
);

adminRouter.post(
  "/questions/:id/review",
  validate({ params: objectIdParamSchema, body: adminReviewActionBodySchema }),
  asyncHandler(adminController.reviewQuestion)
);

adminRouter.get(
  "/documents/:id/runs",
  validate({ params: objectIdParamSchema }),
  asyncHandler(adminController.documentRuns)
);
