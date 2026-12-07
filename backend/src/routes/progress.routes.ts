import { Router } from "express";
import { progressController } from "../controllers/progress.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

export const progressRouter = Router();

progressRouter.get("/me/progress", requireAuth, asyncHandler(progressController.myProgress));
