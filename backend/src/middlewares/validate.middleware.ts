import { NextFunction, Request, Response } from "express";
import { ZodSchema } from "zod";
import { Errors } from "../core/errors.js";

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.query = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      next(
        Errors.unprocessable("VALIDATION_ERROR", "প্রদত্ত তথ্য সঠিক নয়।", {
          issues: err instanceof Error && "errors" in err ? (err as { errors: unknown }).errors : undefined,
        })
      );
    }
  };
}
