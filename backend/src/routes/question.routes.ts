import { Router } from "express";
import { questionController } from "../controllers/question.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { objectIdParamSchema } from "../schemas/document.schema.js";
import {
  recordAttemptBodySchema,
  reportQuestionBodySchema,
} from "../schemas/learning.schema.js";

export const questionRouter = Router();

questionRouter.use(requireAuth);

questionRouter.get(
  "/:id",
  validate({ params: objectIdParamSchema }),
  asyncHandler(questionController.getById)
);

questionRouter.get(
  "/:id/solution",
  validate({ params: objectIdParamSchema }),
  asyncHandler(questionController.getSolution)
);

questionRouter.post(
  "/:id/attempts",
  validate({ params: objectIdParamSchema, body: recordAttemptBodySchema }),
  asyncHandler(questionController.recordAttempt)
);

questionRouter.post(
  "/:id/report",
  validate({ params: objectIdParamSchema, body: reportQuestionBodySchema }),
  asyncHandler(questionController.report)
);
