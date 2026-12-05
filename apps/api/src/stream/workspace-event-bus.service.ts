import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { filter, Subject, type Observable } from "rxjs";
import type { WorkspaceStreamEvent } from "@pulsegrid/shared";

@Injectable()
export class WorkspaceEventBus implements OnModuleDestroy {
  private readonly subject = new Subject<WorkspaceStreamEvent>();

  publish(event: WorkspaceStreamEvent): void {
    this.subject.next(event);
  }

  subscribeWorkspace(workspaceId: string): Observable<WorkspaceStreamEvent> {
    return this.subject
      .asObservable()
      .pipe(filter((event) => event.workspaceId === workspaceId));
  }

  onModuleDestroy(): void {
    this.subject.complete();
  }
}
