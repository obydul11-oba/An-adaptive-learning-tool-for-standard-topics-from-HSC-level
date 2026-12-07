import { NextFunction, Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { UserRole } from "../schemas/enums.js";

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(Errors.unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(Errors.forbidden());
      return;
    }
    next();
  };
}
