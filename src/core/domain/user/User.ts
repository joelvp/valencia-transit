import type { UserId } from "./UserId.ts";
import type { UserIdentity } from "./UserIdentity.ts";
import { Language } from "./Language.ts";

export class User {
  constructor(
    readonly id: UserId,
    private _language: Language,
    readonly firstSeenAt: Date,
    private _lastSeenAt: Date,
    readonly identities: readonly UserIdentity[],
  ) {}

  static register(
    id: UserId,
    identity: UserIdentity,
    now: Date,
    language: Language = Language.default(),
  ): User {
    return new User(id, language, now, now, [identity]);
  }

  get language(): Language {
    return this._language;
  }

  get lastSeenAt(): Date {
    return this._lastSeenAt;
  }

  markSeen(now: Date): void {
    if (now > this._lastSeenAt) this._lastSeenAt = now;
  }

  changeLanguage(language: Language): void {
    this._language = language;
  }

  hasIdentity(identity: UserIdentity): boolean {
    return this.identities.some((i) => i.equals(identity));
  }

  equals(other: User): boolean {
    return this.id.equals(other.id);
  }
}
