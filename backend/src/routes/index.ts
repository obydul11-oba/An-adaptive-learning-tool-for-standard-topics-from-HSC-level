import { Router } from "express";
import { adminRouter } from "./admin.routes.js";
import { authRouter } from "./auth.routes.js";
import { chapterRouter } from "./chapter.routes.js";
import { documentRouter } from "./document.routes.js";
import { healthRouter } from "./health.routes.js";
import { jobRouter } from "./job.routes.js";
import { progressRouter } from "./progress.routes.js";
import { questionRouter } from "./question.routes.js";
import { subjectRouter } from "./subject.routes.js";
import { topicRouter } from "./topic.routes.js";

export const v1Router = Router();

v1Router.use("/auth", authRouter);
v1Router.use("/subjects", subjectRouter);
v1Router.use("/documents", documentRouter);
v1Router.use("/jobs", jobRouter);
v1Router.use("/chapters", chapterRouter);
v1Router.use("/topics", topicRouter);
v1Router.use("/questions", questionRouter);
v1Router.use("/students", progressRouter);
v1Router.use("/admin", adminRouter);
v1Router.use("/healthz", healthRouter);
