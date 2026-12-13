import type { SystemEventRepository } from "./SystemEventRepository.ts";
import type { EventSubscriber } from "./EventSubscriber.ts";
import type { PublishableEvent } from "./EventBus.ts";
import { ApplicationEvent } from "./ApplicationEvent.ts";

export class PersistSystemEventsSubscriber implements EventSubscriber {
  constructor(private readonly repository: SystemEventRepository) {}

  async handle(event: PublishableEvent): Promise<void> {
    if (!(event instanceof ApplicationEvent)) return;
    await this.repository.save(event);
  }
}
