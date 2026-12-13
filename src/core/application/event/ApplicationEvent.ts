import type { ApplicationEventType } from "./ApplicationEventType.ts";

export abstract class ApplicationEvent {
  readonly occurredOn: Date;
  abstract readonly eventName: ApplicationEventType;
  readonly subjectId?: string;
  readonly subjectType?: string;
  readonly traceId?: string;

  constructor(subjectId?: string, subjectType?: string, traceId?: string) {
    this.occurredOn = new Date();
    this.subjectId = subjectId;
    this.subjectType = subjectType;
    this.traceId = traceId;
  }
}
