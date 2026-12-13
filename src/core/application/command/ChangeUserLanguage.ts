import type { UserRepository } from "@/core/domain/user/UserRepository";
import type { EventBus } from "@/core/domain/event/EventBus";
import { LanguageChanged } from "@/core/domain/event/LanguageChanged";
import type { UserId } from "@/core/domain/user/UserId";
import type { Language } from "@/core/domain/user/Language";

export type ChangeUserLanguageResult = { status: "changed" } | { status: "user-not-found" };

export class ChangeUserLanguage {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly eventBus: EventBus,
  ) {}

  async execute(
    userId: UserId,
    language: Language,
    traceId?: string,
  ): Promise<ChangeUserLanguageResult> {
    const user = await this.userRepository.findById(userId);
    if (!user) return { status: "user-not-found" };

    user.changeLanguage(language);
    await this.userRepository.save(user);

    void this.eventBus.publish(new LanguageChanged(language.value, userId.value, traceId));
    return { status: "changed" };
  }
}
