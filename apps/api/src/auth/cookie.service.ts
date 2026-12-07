import { Inject, Injectable } from "@nestjs/common";
import type { CookieOptions, Response } from "express";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";

export const ACCESS_COOKIE_NAME = "pg_access";
export const REFRESH_COOKIE_NAME = "pg_refresh";
export const GOOGLE_OAUTH_COOKIE_NAME = "pg_google_oauth";

@Injectable()
export class CookieService {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {}

  private baseOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: "lax",
      secure: this.config.cookieSecure,
    };
  }

  setAuthCookies(
    res: Response,
    tokens: { accessToken: string; refreshToken: string },
  ): void {
    res.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
      ...this.baseOptions(),
      path: "/",
      maxAge: this.config.accessTokenTtlSeconds * 1000,
    });

    res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
      ...this.baseOptions(),
      path: "/api/v1/auth",
      maxAge: this.config.refreshTokenTtlSeconds * 1000,
    });
  }

  clearAuthCookies(res: Response): void {
    res.clearCookie(ACCESS_COOKIE_NAME, {
      ...this.baseOptions(),
      path: "/",
    });
    res.clearCookie(REFRESH_COOKIE_NAME, {
      ...this.baseOptions(),
      path: "/api/v1/auth",
    });
  }

  setGoogleOAuthStateCookie(res: Response, value: string): void {
    res.cookie(GOOGLE_OAUTH_COOKIE_NAME, value, {
      ...this.baseOptions(),
      path: "/api/v1/auth/google",
      maxAge: 10 * 60 * 1000,
    });
  }

  clearGoogleOAuthStateCookie(res: Response): void {
    res.clearCookie(GOOGLE_OAUTH_COOKIE_NAME, {
      ...this.baseOptions(),
      path: "/api/v1/auth/google",
    });
  }
}
