import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  McpOAuthApproveInputSchema,
  type McpOAuthApproveInput,
  type McpOAuthApproveResponse,
  type McpOAuthAuthorizeContextResponse,
} from "@pulsegrid/shared";
import { AuthCookieGuard } from "../auth/auth-cookie.guard.js";
import {
  CurrentUser,
  type UserPrincipal,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { McpOAuthService } from "./mcp-oauth.service.js";

@Controller("mcp/oauth")
export class McpOAuthWorkspaceController {
  constructor(
    @Inject(McpOAuthService) private readonly oauthService: McpOAuthService,
  ) {}

  @Get("authorize-context")
  async getAuthorizeContext(
    @Query("client_id") clientId?: string,
    @Query("redirect_uri") redirectUri?: string,
    @Query("response_type") responseType?: string,
    @Query("code_challenge") codeChallenge?: string,
    @Query("code_challenge_method") codeChallengeMethod?: string,
    @Query("state") state?: string,
    @Query("scope") scope?: string,
    @Query("resource") resource?: string,
  ): Promise<McpOAuthAuthorizeContextResponse> {
    return this.oauthService.getAuthorizeContext({
      clientId,
      redirectUri,
      responseType,
      codeChallenge,
      codeChallengeMethod,
      state,
      scope,
      resource,
    });
  }

  @Post("approve")
  @UseGuards(AuthCookieGuard)
  async approve(
    @CurrentUser() user: UserPrincipal,
    @Body(new ZodValidationPipe(McpOAuthApproveInputSchema))
    body: McpOAuthApproveInput,
  ): Promise<McpOAuthApproveResponse> {
    return this.oauthService.approveAuthorization(user.id, body);
  }
}
