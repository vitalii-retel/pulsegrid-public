import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import {
  LoginSchema,
  RegisterSchema,
  type AuthProvidersResponse,
  type AuthSessionResponse,
  type LoginInput,
  type RegisterInput,
} from "@pulsegrid/shared";
import {
  CurrentUser,
  type AuthenticatedRequest,
  type UserPrincipal,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { AuthCookieGuard } from "./auth-cookie.guard.js";
import { AuthService, type RequestMeta } from "./auth.service.js";
import {
  ACCESS_COOKIE_NAME,
  CookieService,
  GOOGLE_OAUTH_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from "./cookie.service.js";
import {
  GoogleOAuthError,
  GoogleOAuthService,
  sanitizeNextPath,
} from "./google-oauth.service.js";

function extractMeta(req: AuthenticatedRequest): RequestMeta {
  const userAgent = req.headers["user-agent"];
  return {
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, 256) : undefined,
    ipAddress: req.ip,
  };
}

function buildLoginErrorRedirect(errorCode: string, nextPath?: string): string {
  const params = new URLSearchParams({ error: errorCode });
  const safeNext = sanitizeNextPath(nextPath);
  if (safeNext !== "/") {
    params.set("next", safeNext);
  }
  return `/login?${params.toString()}`;
}

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(CookieService) private readonly cookieService: CookieService,
    @Inject(GoogleOAuthService)
    private readonly googleOAuthService: GoogleOAuthService,
  ) {}

  @Get("providers")
  getProviders(): AuthProvidersResponse {
    return {
      google: this.googleOAuthService.isEnabled(),
    };
  }

  @Get("google")
  async startGoogleAuth(
    @Query("next") next: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!this.googleOAuthService.isEnabled()) {
      res.redirect(
        HttpStatus.FOUND,
        buildLoginErrorRedirect("google_not_configured", next),
      );
      return;
    }

    const { url, stateCookieValue } =
      await this.googleOAuthService.createAuthorizationRequest(next);
    this.cookieService.setGoogleOAuthStateCookie(res, stateCookieValue);
    res.redirect(HttpStatus.FOUND, url);
  }

  @Get("google/callback")
  async handleGoogleCallback(
    @Query("code") code: string | undefined,
    @Query("state") state: string | undefined,
    @Query("error") error: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const stateCookie = req.cookies?.[GOOGLE_OAUTH_COOKIE_NAME];
    this.cookieService.clearGoogleOAuthStateCookie(res);

    try {
      const { profile, nextPath } =
        await this.googleOAuthService.verifyCallbackAndExchange({
          code,
          state,
          error,
          stateCookie,
        });

      const result = await this.authService.authenticateWithGoogle(
        profile,
        extractMeta(req),
        nextPath,
      );
      this.cookieService.setAuthCookies(res, result);
      res.redirect(HttpStatus.FOUND, nextPath);
    } catch (err) {
      if (err instanceof GoogleOAuthError) {
        res.redirect(
          HttpStatus.FOUND,
          buildLoginErrorRedirect(err.code, err.nextPath),
        );
        return;
      }
      res.redirect(
        HttpStatus.FOUND,
        buildLoginErrorRedirect("google_auth_failed"),
      );
    }
  }

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body(new ZodValidationPipe(RegisterSchema)) body: RegisterInput,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const result = await this.authService.register(body, extractMeta(req));
    this.cookieService.setAuthCookies(res, result);
    return result.sessionResponse;
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) body: LoginInput,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const result = await this.authService.login(body, extractMeta(req));
    this.cookieService.setAuthCookies(res, result);
    return result.sessionResponse;
  }

  @Post("demo")
  @HttpCode(HttpStatus.OK)
  async launchDemo(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const result = await this.authService.launchDemo(extractMeta(req));
    this.cookieService.setAuthCookies(res, result);
    return result.sessionResponse;
  }

  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const result = await this.authService.refresh(rawRefresh, extractMeta(req));
      this.cookieService.setAuthCookies(res, result);
      return result.sessionResponse;
    } catch (err) {
      this.cookieService.clearAuthCookies(res);
      throw err;
    }
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout(
      req.cookies?.[REFRESH_COOKIE_NAME],
      req.cookies?.[ACCESS_COOKIE_NAME],
    );
    this.cookieService.clearAuthCookies(res);
  }

  @Get("me")
  @UseGuards(AuthCookieGuard)
  async me(@CurrentUser() user: UserPrincipal): Promise<AuthSessionResponse> {
    return this.authService.getSessionResponse(user.id);
  }
}
