import type { DomainEventType } from "./DomainEventType.ts";

export abstract class DomainEvent {
  readonly occurredOn: Date;
  abstract readonly eventName: DomainEventType;
  readonly aggregateId: string;
  readonly aggregateType: string;
  private _traceId?: string;

  constructor(aggregateId: string, aggregateType: string) {
    this.occurredOn = new Date();
    this.aggregateId = aggregateId;
    this.aggregateType = aggregateType;
  }

  get traceId(): string | undefined {
    return this._traceId;
  }

  // The aggregate does not know the request; the use case tags the event before publishing.
  correlateWith(traceId?: string): void {
    this._traceId = traceId;
  }
}
