import type { AnalyticsEventRepository } from "./AnalyticsEventRepository.ts";
import type { EventSubscriber } from "@/core/application/event/EventSubscriber.ts";
import type { PublishableEvent } from "@/core/application/event/EventBus.ts";
import { AnalyticsEvent } from "./AnalyticsEvent.ts";

export class PersistAnalyticsEventsSubscriber implements EventSubscriber {
  constructor(private readonly repository: AnalyticsEventRepository) {}

  async handle(event: PublishableEvent): Promise<void> {
    if (!(event instanceof AnalyticsEvent)) return;
    await this.repository.save(event);
  }
}
