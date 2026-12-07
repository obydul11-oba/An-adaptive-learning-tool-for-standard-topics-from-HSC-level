import { Router } from "express";
import { subjectController } from "../controllers/subject.controller.js";
import { asyncHandler } from "../core/asyncHandler.js";
import { requireAuth } from "../middlewares/auth.middleware.js";

export const subjectRouter = Router();

subjectRouter.get("/", requireAuth, asyncHandler(subjectController.list));
