import type { EventBus } from "@/core/application/event/EventBus";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import { Language } from "@/core/domain/user/Language";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import type { UserIdentity } from "@/core/domain/user/UserIdentity";

export interface IdentifyUserOptions {
  now?: Date;
  // Only used to pick the language of a newly registered user.
  locale?: string;
  traceId?: string;
}

export class IdentifyUser {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly eventBus: EventBus,
    private readonly generateId: () => string = () => crypto.randomUUID(),
  ) {}

  async execute(identity: UserIdentity, options: IdentifyUserOptions = {}): Promise<User> {
    const now = options.now ?? new Date();
    const user =
      (await this.userRepository.findByIdentity(identity)) ??
      User.register(
        new UserId(this.generateId()),
        identity,
        now,
        Language.fromLocale(options.locale),
      );
    user.markSeen(now);

    const saved = await this.userRepository.save(user);

    // Losing a registration race returns the winner; its events belong to the winning call.
    if (saved.id.equals(user.id)) {
      for (const event of user.pullEvents()) {
        event.correlateWith(options.traceId);
        void this.eventBus.publish(event);
      }
    }
    return saved;
  }
}
