import { Global, Module } from "@nestjs/common";
import { DemoModule } from "../demo/demo.module.js";
import { AuthCookieGuard } from "./auth-cookie.guard.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { CookieService } from "./cookie.service.js";
import { GoogleOAuthService } from "./google-oauth.service.js";
import { PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";

@Global()
@Module({
  imports: [DemoModule],
  controllers: [AuthController],
  providers: [
    PasswordService,
    TokenService,
    CookieService,
    GoogleOAuthService,
    AuthService,
    AuthCookieGuard,
  ],
  exports: [
    PasswordService,
    TokenService,
    CookieService,
    GoogleOAuthService,
    AuthService,
    AuthCookieGuard,
  ],
})
export class AuthModule {}
