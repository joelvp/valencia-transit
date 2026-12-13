import type { UserId } from "./UserId.ts";
import type { UserIdentity } from "./UserIdentity.ts";
import { Language } from "./Language.ts";
import type { DomainEvent } from "@/core/domain/shared/DomainEvent.ts";
import { UserRegistered } from "./UserRegistered.ts";
import { UserLanguageChanged } from "./UserLanguageChanged.ts";

export class User {
  private events: DomainEvent[] = [];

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
    const user = new User(id, language, now, now, [identity]);
    user.events.push(new UserRegistered(id.value, language.value));
    return user;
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
    if (this._language.equals(language)) return;
    this._language = language;
    this.events.push(new UserLanguageChanged(language.value, this.id.value));
  }

  pullEvents(): DomainEvent[] {
    const pulled = this.events;
    this.events = [];
    return pulled;
  }

  hasIdentity(identity: UserIdentity): boolean {
    return this.identities.some((i) => i.equals(identity));
  }

  equals(other: User): boolean {
    return this.id.equals(other.id);
  }
}
