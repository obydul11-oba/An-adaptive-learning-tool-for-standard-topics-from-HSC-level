import multer from "multer";
import { env } from "../config/env.js";

const maxBytes = Math.floor(env.MAX_UPLOAD_MB * 1024 * 1024);

export const uploadPdfMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxBytes,
    files: 1,
  },
}).single("file");
