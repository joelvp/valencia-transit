import type { PublishableEvent } from "./EventBus.ts";

export interface EventSubscriber {
  handle(event: PublishableEvent): Promise<void>;
}
