import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../common/auth/principals.js";
import { AuthService } from "./auth.service.js";
import { ACCESS_COOKIE_NAME } from "./cookie.service.js";

@Injectable()
export class AuthCookieGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const accessToken = request.cookies?.[ACCESS_COOKIE_NAME];

    if (!accessToken) {
      throw new UnauthorizedException("Authentication required");
    }

    const principal =
      await this.authService.authenticateAccessToken(accessToken);
    if (!principal) {
      throw new UnauthorizedException("Invalid or expired session");
    }

    request.user = principal;
    return true;
  }
}
