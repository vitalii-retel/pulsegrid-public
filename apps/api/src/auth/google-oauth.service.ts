import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SignJWT, createRemoteJWKSet, jwtVerify } from "jose";
import {
  APP_CONFIG_TOKEN,
  type AppConfig,
  type GoogleOAuthConfig,
} from "../config/env.js";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URI = new URL("https://www.googleapis.com/oauth2/v3/certs");
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const STATE_JWT_PURPOSE = "google_oauth_state";
const STATE_TTL_SECONDS = 600;

export type GoogleOAuthErrorCode =
  | "google_not_configured"
  | "google_cancelled"
  | "google_state_invalid"
  | "google_unverified_email"
  | "google_account_conflict"
  | "google_auth_failed";

export class GoogleOAuthError extends Error {
  readonly code: GoogleOAuthErrorCode;
  readonly nextPath: string;

  constructor(
    code: GoogleOAuthErrorCode,
    message: string,
    nextPath = "/",
  ) {
    super(message);
    this.name = "GoogleOAuthError";
    this.code = code;
    this.nextPath = sanitizeNextPath(nextPath);
  }
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface GoogleStatePayload {
  purpose: typeof STATE_JWT_PURPOSE;
  state: string;
  nonce: string;
  codeVerifier: string;
  nextPath: string;
}

export function sanitizeNextPath(raw: string | undefined): string {
  if (!raw || typeof raw !== "string") {
    return "/";
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 2048 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\r\n]/.test(trimmed)
  ) {
    return "/";
  }
  return trimmed;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

@Injectable()
export class GoogleOAuthService {
  private readonly secretKey: Uint8Array;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {
    this.secretKey = new TextEncoder().encode(config.jwtSecret);
  }

  isEnabled(): boolean {
    return Boolean(this.config.googleOAuth);
  }

  private requireConfig(): GoogleOAuthConfig {
    if (!this.config.googleOAuth) {
      throw new GoogleOAuthError(
        "google_not_configured",
        "Google sign-in is not configured on this server.",
      );
    }
    return this.config.googleOAuth;
  }

  private getJwks(): ReturnType<typeof createRemoteJWKSet> {
    if (!this.jwks) {
      this.jwks = createRemoteJWKSet(GOOGLE_JWKS_URI);
    }
    return this.jwks;
  }

  async createAuthorizationRequest(
    rawNextPath?: string,
  ): Promise<{ url: string; stateCookieValue: string }> {
    const cfg = this.requireConfig();
    const nextPath = sanitizeNextPath(rawNextPath);
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    const stateCookieValue = await new SignJWT({
      purpose: STATE_JWT_PURPOSE,
      state,
      nonce,
      codeVerifier,
      nextPath,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(`${STATE_TTL_SECONDS}s`)
      .sign(this.secretKey);

    const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
    authUrl.searchParams.set("client_id", cfg.clientId);
    authUrl.searchParams.set("redirect_uri", cfg.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("prompt", "select_account");

    return { url: authUrl.toString(), stateCookieValue };
  }

  async verifyCallbackAndExchange(params: {
    code?: string;
    state?: string;
    error?: string;
    stateCookie?: string;
  }): Promise<{ profile: GoogleProfile; nextPath: string }> {
    this.requireConfig();

    const parsedState = await this.verifyStateCookie(params.stateCookie);
    const nextPath = parsedState?.nextPath ?? "/";

    if (params.error) {
      if (params.error === "access_denied") {
        throw new GoogleOAuthError(
          "google_cancelled",
          "Google sign-in was cancelled.",
          nextPath,
        );
      }
      throw new GoogleOAuthError(
        "google_auth_failed",
        `Google sign-in failed (${params.error}).`,
        nextPath,
      );
    }

    if (
      !parsedState ||
      !params.state ||
      !safeEqual(params.state, parsedState.state)
    ) {
      throw new GoogleOAuthError(
        "google_state_invalid",
        "Google sign-in session expired or state mismatch. Please try again.",
        nextPath,
      );
    }

    if (!params.code) {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Missing authorization code from Google.",
        nextPath,
      );
    }

    const profile = await this.exchangeCodeForProfile(
      params.code,
      parsedState.codeVerifier,
      parsedState.nonce,
      nextPath,
    );

    if (!profile.emailVerified) {
      throw new GoogleOAuthError(
        "google_unverified_email",
        "Your Google account email address must be verified to sign in.",
        nextPath,
      );
    }

    return { profile, nextPath };
  }

  async exchangeCodeForProfile(
    code: string,
    codeVerifier: string,
    expectedNonce: string,
    nextPath = "/",
  ): Promise<GoogleProfile> {
    const cfg = this.requireConfig();

    const body = new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    });

    let tokenResponse: Response;
    try {
      tokenResponse = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
    } catch {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Unable to contact Google token endpoint.",
        nextPath,
      );
    }

    if (!tokenResponse.ok) {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Google rejected the authorization code exchange.",
        nextPath,
      );
    }

    const tokenJson = (await tokenResponse.json()) as {
      id_token?: unknown;
    };
    if (typeof tokenJson.id_token !== "string" || !tokenJson.id_token) {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Google token response did not include an ID token.",
        nextPath,
      );
    }

    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(tokenJson.id_token, this.getJwks(), {
        issuer: GOOGLE_ISSUERS,
        audience: cfg.clientId,
      });
      payload = verified.payload as Record<string, unknown>;
    } catch {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Google ID token verification failed.",
        nextPath,
      );
    }

    if (
      typeof payload.nonce !== "string" ||
      !safeEqual(payload.nonce, expectedNonce)
    ) {
      throw new GoogleOAuthError(
        "google_state_invalid",
        "Google ID token nonce mismatch.",
        nextPath,
      );
    }

    const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
    const rawEmail =
      typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const emailVerified = payload.email_verified === true;
    const rawName =
      typeof payload.name === "string" ? payload.name.trim() : "";

    if (!sub || !rawEmail) {
      throw new GoogleOAuthError(
        "google_auth_failed",
        "Google ID token is missing required identity claims.",
        nextPath,
      );
    }

    const fallbackName = rawEmail.split("@")[0] || "PulseGrid User";
    const name = (rawName || fallbackName).slice(0, 80);

    return {
      sub,
      email: rawEmail,
      emailVerified,
      name,
    };
  }

  private async verifyStateCookie(
    rawCookie: string | undefined,
  ): Promise<GoogleStatePayload | null> {
    if (!rawCookie) {
      return null;
    }
    try {
      const { payload } = await jwtVerify(rawCookie, this.secretKey, {
        algorithms: ["HS256"],
      });
      if (
        payload.purpose !== STATE_JWT_PURPOSE ||
        typeof payload.state !== "string" ||
        typeof payload.nonce !== "string" ||
        typeof payload.codeVerifier !== "string" ||
        typeof payload.nextPath !== "string"
      ) {
        return null;
      }
      return {
        purpose: STATE_JWT_PURPOSE,
        state: payload.state,
        nonce: payload.nonce,
        codeVerifier: payload.codeVerifier,
        nextPath: sanitizeNextPath(payload.nextPath),
      };
    } catch {
      return null;
    }
  }
}
