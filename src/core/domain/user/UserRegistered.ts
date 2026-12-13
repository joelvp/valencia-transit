import { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

export class UserRegistered extends DomainEvent {
  readonly eventName = DomainEventType.USER_REGISTERED;

  constructor(
    readonly userId: string,
    readonly language: string,
  ) {
    super(userId, "user");
  }
}
