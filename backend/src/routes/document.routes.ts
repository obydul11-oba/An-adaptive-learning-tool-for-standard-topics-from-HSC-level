import { Router } from "express";
import { documentController } from "../controllers/document.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { uploadRateLimiter } from "../middlewares/rateLimit.middleware.js";
import { uploadPdfMiddleware } from "../middlewares/upload.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  objectIdParamSchema,
  paginationQuerySchema,
  uploadDocumentBodySchema,
} from "../schemas/document.schema.js";

export const documentRouter = Router();

documentRouter.use(requireAuth);

documentRouter.post(
  "/upload",
  uploadRateLimiter,
  uploadPdfMiddleware,
  validate({ body: uploadDocumentBodySchema }),
  asyncHandler(documentController.upload)
);

documentRouter.get(
  "/",
  validate({ query: paginationQuerySchema }),
  asyncHandler(documentController.list)
);

documentRouter.get(
  "/:id",
  validate({ params: objectIdParamSchema }),
  asyncHandler(documentController.getById)
);

documentRouter.get(
  "/:id/pages",
  validate({ params: objectIdParamSchema }),
  asyncHandler(documentController.getPages)
);

documentRouter.get(
  "/:id/chapter",
  validate({ params: objectIdParamSchema }),
  asyncHandler(documentController.getChapter)
);

documentRouter.delete(
  "/:id",
  validate({ params: objectIdParamSchema }),
  asyncHandler(documentController.remove)
);

documentRouter.post(
  "/:id/retry",
  validate({ params: objectIdParamSchema }),
  asyncHandler(documentController.retry)
);
