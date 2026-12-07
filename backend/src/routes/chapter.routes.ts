import { Router } from "express";
import { chapterController } from "../controllers/chapter.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { objectIdParamSchema } from "../schemas/document.schema.js";

export const chapterRouter = Router();

chapterRouter.use(requireAuth);

chapterRouter.get(
  "/:id/analysis",
  validate({ params: objectIdParamSchema }),
  asyncHandler(chapterController.analysis)
);

chapterRouter.get(
  "/:id/topics",
  validate({ params: objectIdParamSchema }),
  asyncHandler(chapterController.topics)
);
