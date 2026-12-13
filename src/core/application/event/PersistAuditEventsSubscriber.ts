import type { AuditEventRepository } from "./AuditEventRepository.ts";
import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { ApplicationEvent } from "./ApplicationEvent.ts";

export class PersistAuditEventsSubscriber implements EventSubscriber {
  constructor(private readonly repository: AuditEventRepository) {}

  async handle(event: PublishableEvent): Promise<void> {
    if (!(event instanceof DomainEvent || event instanceof ApplicationEvent)) return;
    await this.repository.save(event);
  }
}
