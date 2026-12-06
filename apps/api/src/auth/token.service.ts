import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import {
  DEVICE_API_KEY_PREFIX,
  MCP_ACCESS_TOKEN_PREFIX,
} from "@pulsegrid/shared";
import { APP_CONFIG_TOKEN, type AppConfig } from "../config/env.js";

export interface AccessTokenClaims {
  sub: string;
  sid: string;
}

export interface GeneratedDeviceApiKey {
  plaintextKey: string;
  keyPrefix: string;
  keyHash: string;
}

export interface GeneratedMcpAccessToken {
  plaintextToken: string;
  tokenPrefix: string;
  tokenHash: string;
}

@Injectable()
export class TokenService {
  private readonly secretKey: Uint8Array;

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
  ) {
    this.secretKey = new TextEncoder().encode(config.jwtSecret);
  }

  async signAccessToken(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({ sid: claims.sid })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(`${this.config.accessTokenTtlSeconds}s`)
      .sign(this.secretKey);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.secretKey, {
        algorithms: ["HS256"],
      });
      if (
        typeof payload.sub !== "string" ||
        typeof payload.sid !== "string" ||
        !payload.sub ||
        !payload.sid
      ) {
        return null;
      }
      return { sub: payload.sub, sid: payload.sid };
    } catch {
      return null;
    }
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString("base64url");
  }

  generateTokenFamilyId(): string {
    return randomBytes(16).toString("hex");
  }

  hashToken(rawToken: string): string {
    return createHash("sha256").update(rawToken).digest("hex");
  }

  generateDeviceApiKey(): GeneratedDeviceApiKey {
    const secretPart = randomBytes(24).toString("base64url");
    const plaintextKey = `${DEVICE_API_KEY_PREFIX}${secretPart}`;
    const keyPrefix = `${DEVICE_API_KEY_PREFIX}${secretPart.slice(0, 8)}`;
    const keyHash = this.hashToken(plaintextKey);
    return { plaintextKey, keyPrefix, keyHash };
  }

  generateMcpAccessToken(): GeneratedMcpAccessToken {
    const secretPart = randomBytes(24).toString("base64url");
    const plaintextToken = `${MCP_ACCESS_TOKEN_PREFIX}${secretPart}`;
    const tokenPrefix = `${MCP_ACCESS_TOKEN_PREFIX}${secretPart.slice(0, 8)}`;
    const tokenHash = this.hashToken(plaintextToken);
    return { plaintextToken, tokenPrefix, tokenHash };
  }
}
