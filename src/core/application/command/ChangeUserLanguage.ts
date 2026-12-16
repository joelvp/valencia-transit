import type { UserRepository } from "@/core/domain/user/UserRepository";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";
import type { Language } from "@/core/domain/user/Language";

export type ChangeUserLanguageResult = { status: "changed" } | { status: "user-not-found" };

export class ChangeUserLanguage {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly transactionManager: TransactionManager,
    private readonly eventBus: EventBus,
  ) {}

  async execute(
    userId: UserId,
    language: Language,
    traceId?: string,
  ): Promise<ChangeUserLanguageResult> {
    const events = await this.transactionManager.run(async () => {
      const user = await this.userRepository.findForChange(userId);
      if (!user) return null;
      user.changeLanguage(language);
      await this.userRepository.save(user);
      return user.pullEvents();
    });
    if (!events) return { status: "user-not-found" };

    for (const event of events) {
      event.correlateWith(traceId);
      void this.eventBus.publish(event);
    }
    return { status: "changed" };
  }
}
