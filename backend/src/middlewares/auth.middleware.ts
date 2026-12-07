import { NextFunction, Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { authService, PublicUserDto } from "../services/auth.service.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: PublicUserDto;
  }
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }
  const cookieToken = req.cookies?.access_token as string | undefined;
  return cookieToken ?? null;
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      throw Errors.unauthorized();
    }
    req.user = await authService.authenticateAccessToken(token);
    next();
  } catch (err) {
    next(err);
  }
}
