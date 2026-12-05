import {
  Controller,
  Header,
  Inject,
  Query,
  Sse,
  UseGuards,
  type MessageEvent,
} from "@nestjs/common";
import {
  concat,
  interval,
  map,
  merge,
  of,
  type Observable,
} from "rxjs";
import {
  StreamQuerySchema,
  type StreamQueryInput,
  type WorkspaceStreamEvent,
} from "@pulsegrid/shared";
import { AuthCookieGuard } from "../auth/auth-cookie.guard.js";
import {
  CurrentUser,
  type UserPrincipal,
} from "../common/auth/principals.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { WorkspacesService } from "../workspaces/workspaces.service.js";
import { WorkspaceEventBus } from "./workspace-event-bus.service.js";

const SSE_HEARTBEAT_INTERVAL_MS = 20_000;

@Controller("stream")
@UseGuards(AuthCookieGuard)
export class StreamController {
  constructor(
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
    @Inject(WorkspaceEventBus)
    private readonly eventBus: WorkspaceEventBus,
  ) {}

  @Sse()
  @Header("Cache-Control", "no-cache, no-transform")
  @Header("X-Accel-Buffering", "no")
  async streamWorkspace(
    @CurrentUser() user: UserPrincipal,
    @Query(new ZodValidationPipe(StreamQuerySchema)) query: StreamQueryInput,
  ): Promise<Observable<MessageEvent>> {
    await this.workspacesService.assertMembership(
      user.id,
      query.workspaceId,
      "VIEWER",
    );

    const connectedEvent: WorkspaceStreamEvent = {
      type: "connected",
      workspaceId: query.workspaceId,
      timestamp: new Date().toISOString(),
    };

    const liveEvents$ = this.eventBus.subscribeWorkspace(query.workspaceId);

    const heartbeats$ = interval(SSE_HEARTBEAT_INTERVAL_MS).pipe(
      map(
        (): WorkspaceStreamEvent => ({
          type: "heartbeat",
          workspaceId: query.workspaceId,
          timestamp: new Date().toISOString(),
        }),
      ),
    );

    return concat(of(connectedEvent), merge(liveEvents$, heartbeats$)).pipe(
      map((event): MessageEvent => ({ data: event })),
    );
  }
}
