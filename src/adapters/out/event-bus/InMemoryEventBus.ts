import type { EventBus, PublishableEvent } from "@/core/application/event/EventBus";
import type { EventSubscriber } from "@/core/application/event/EventSubscriber";
import { logger } from "@/config/logger";

export class InMemoryEventBus implements EventBus {
  constructor(private readonly subscribers: EventSubscriber[]) {}

  async publish(event: PublishableEvent): Promise<void> {
    for (const subscriber of this.subscribers) {
      await subscriber
        .handle(event)
        .catch((err: unknown) =>
          logger.error({ event: event.eventName, err }, "Event subscriber failed"),
        );
    }
  }
}
