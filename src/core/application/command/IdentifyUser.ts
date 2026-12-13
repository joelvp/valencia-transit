import type { UserRepository } from "@/core/domain/user/UserRepository";
import { User } from "@/core/domain/user/User";
import { UserId } from "@/core/domain/user/UserId";
import type { UserIdentity } from "@/core/domain/user/UserIdentity";

export class IdentifyUser {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly generateId: () => string = () => crypto.randomUUID(),
  ) {}

  async execute(identity: UserIdentity, now: Date = new Date()): Promise<UserId> {
    const user =
      (await this.userRepository.findByIdentity(identity)) ??
      User.register(new UserId(this.generateId()), identity, now);
    user.markSeen(now);

    const saved = await this.userRepository.save(user);
    return saved.id;
  }
}
