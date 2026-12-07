import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { AppError } from "../core/errors.js";
import { logger } from "../core/logger.js";

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "অনুরোধকৃত এন্ডপয়েন্টটি পাওয়া যায়নি।",
    },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        error: {
          code: "FILE_TOO_LARGE",
          message: "ফাইলটি অনুমোদিত সর্বোচ্চ আকারের চেয়ে বড়।",
        },
      });
      return;
    }
    res.status(400).json({
      error: {
        code: "UPLOAD_ERROR",
        message: "ফাইল আপলোড করা যায়নি।",
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  logger.error(
    {
      err: err instanceof Error ? { message: err.message, stack: err.stack } : err,
      method: req.method,
      path: req.originalUrl,
    },
    "Unhandled server error"
  );

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "সার্ভারে একটি অপ্রত্যাশিত সমস্যা হয়েছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।",
    },
  });
}
