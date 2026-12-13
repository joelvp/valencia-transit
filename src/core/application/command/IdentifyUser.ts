import type { UserRepository } from "@/core/domain/user/UserRepository";
import { Language } from "@/core/domain/user/Language";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import type { UserIdentity } from "@/core/domain/user/UserIdentity";

export interface IdentifyUserOptions {
  now?: Date;
  // Only used to pick the language of a newly registered user.
  locale?: string;
}

export class IdentifyUser {
  constructor(
    private readonly userRepository: UserRepository,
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

    return this.userRepository.save(user);
  }
}
