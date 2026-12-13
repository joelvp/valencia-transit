import type { ApplicationEventType } from "./ApplicationEventType.ts";

export class StoredSystemEvent {
  constructor(
    readonly id: number,
    readonly type: ApplicationEventType,
    readonly occurredOn: Date,
    readonly body: Record<string, unknown>,
    readonly subjectId: string | null,
    readonly subjectType: string | null,
    readonly traceId: string | null,
  ) {}
}
