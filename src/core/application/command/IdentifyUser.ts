import type { EventBus } from "@/core/application/event/EventBus";
import type { UserRepository } from "@/core/domain/user/UserRepository";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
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
    private readonly transactionManager: TransactionManager,
    private readonly eventBus: EventBus,
    private readonly generateId: () => string = () => crypto.randomUUID(),
  ) {}

  async execute(identity: UserIdentity, options: IdentifyUserOptions = {}): Promise<User> {
    const now = options.now ?? new Date();
    return (await this.markSeen(identity, now)) ?? this.register(identity, now, options);
  }

  // Locked so saving lastSeenAt can't overwrite a language changed concurrently.
  private markSeen(identity: UserIdentity, now: Date): Promise<User | null> {
    return this.transactionManager.run(async () => {
      const found = await this.userRepository.findByIdentity(identity);
      const user = found && (await this.userRepository.findForChange(found.id));
      if (!user) return null;
      user.markSeen(now);
      await this.userRepository.save(user);
      return user;
    });
  }

  private async register(
    identity: UserIdentity,
    now: Date,
    options: IdentifyUserOptions,
  ): Promise<User> {
    const user = User.register(
      new UserId(this.generateId()),
      identity,
      now,
      Language.fromLocale(options.locale),
    );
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
