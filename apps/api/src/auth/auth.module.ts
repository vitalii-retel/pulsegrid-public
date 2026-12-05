import { Global, Module } from "@nestjs/common";
import { DemoModule } from "../demo/demo.module.js";
import { AuthCookieGuard } from "./auth-cookie.guard.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { CookieService } from "./cookie.service.js";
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
    AuthService,
    AuthCookieGuard,
  ],
  exports: [
    PasswordService,
    TokenService,
    CookieService,
    AuthService,
    AuthCookieGuard,
  ],
})
export class AuthModule {}
