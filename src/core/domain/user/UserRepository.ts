import type { User } from "./User.ts";
import type { UserId } from "./UserId.ts";
import type { UserIdentity } from "./UserIdentity.ts";

export interface UserRepository {
  findByIdentity(identity: UserIdentity): Promise<User | null>;
  findById(id: UserId): Promise<User | null>;
  /** Same as `findById`, but locks the user until the transaction ends. Call inside `TransactionManager.run`. */
  findForChange(id: UserId): Promise<User | null>;
  // On a concurrent registration of the same identity, returns the user that won.
  save(user: User): Promise<User>;
}
