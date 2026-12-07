import { Router } from "express";
import { topicController } from "../controllers/topic.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { objectIdParamSchema } from "../schemas/document.schema.js";
import { topicQuestionsQuerySchema } from "../schemas/learning.schema.js";

export const topicRouter = Router();

topicRouter.use(requireAuth);

topicRouter.get(
  "/:id",
  validate({ params: objectIdParamSchema }),
  asyncHandler(topicController.detail)
);

topicRouter.get(
  "/:id/questions",
  validate({ params: objectIdParamSchema, query: topicQuestionsQuerySchema }),
  asyncHandler(topicController.questions)
);
