import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../common/auth/principals.js";
import { DeviceKeysService } from "./device-keys.service.js";

@Injectable()
export class DeviceApiKeyGuard implements CanActivate {
  constructor(
    @Inject(DeviceKeysService)
    private readonly deviceKeysService: DeviceKeysService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Device Bearer API key required");
    }

    const rawToken = authHeader.slice("Bearer ".length).trim();
    if (!rawToken) {
      throw new UnauthorizedException("Device Bearer API key required");
    }

    const principal =
      await this.deviceKeysService.authenticateBearerToken(rawToken);
    if (!principal) {
      throw new UnauthorizedException("Invalid or revoked device API key");
    }

    request.device = principal;
    return true;
  }
}
