import { Request, Response } from "express";
import { env } from "../config/env.js";
import { Errors } from "../core/errors.js";
import { authService } from "../services/auth.service.js";

function refreshCookieOptions() {
  const isProd = env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: (isProd ? "none" : "lax") as "none" | "lax",
    path: "/api/v1/auth",
  };
}

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie("refresh_token", refreshToken, {
    ...refreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export const authController = {
  async register(req: Request, res: Response): Promise<void> {
    const result = await authService.register(req.body);
    setRefreshCookie(res, result.refreshToken);
    res.status(201).json(result);
  },

  async login(req: Request, res: Response): Promise<void> {
    const result = await authService.login(req.body);
    setRefreshCookie(res, result.refreshToken);
    res.status(200).json(result);
  },

  async refresh(req: Request, res: Response): Promise<void> {
    const token =
      (req.body?.refreshToken as string | undefined) ??
      (req.cookies?.refresh_token as string | undefined);
    if (!token) {
      throw Errors.unauthorized("INVALID_REFRESH_TOKEN", "রিফ্রেশ টোকেন প্রয়োজন।");
    }
    const result = await authService.refresh(token);
    setRefreshCookie(res, result.refreshToken);
    res.status(200).json(result);
  },

  async logout(req: Request, res: Response): Promise<void> {
    if (req.user) {
      await authService.logout(req.user.id);
    }
    res.clearCookie("refresh_token", refreshCookieOptions());
    res.status(200).json({ ok: true });
  },

  async me(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw Errors.unauthorized();
    }
    const user = await authService.getMe(req.user.id);
    res.status(200).json(user);
  },
};
