import { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { DomainEventType } from "@/core/domain/shared/DomainEventType.ts";

export class UserLanguageChanged extends DomainEvent {
  readonly eventName = DomainEventType.USER_LANGUAGE_CHANGED;

  constructor(
    readonly language: string,
    readonly userId: string,
  ) {
    super(userId, "user");
  }
}
