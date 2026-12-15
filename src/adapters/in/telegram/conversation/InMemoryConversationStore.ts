import type { ConversationState } from "./ConversationState";
import type { ConversationStore } from "./ConversationStore";

interface Entry {
  state: ConversationState;
  expiresAt: number;
}

/** Entries expire `ttlMs` after being set; an expired entry behaves as absent. */
export class InMemoryConversationStore implements ConversationStore {
  private readonly entries = new Map<number, Entry>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(chatId: number): ConversationState | undefined {
    const entry = this.entries.get(chatId);
    if (!entry) return undefined;
    if (this.isExpired(entry)) {
      this.entries.delete(chatId);
      return undefined;
    }
    return entry.state;
  }

  set(chatId: number, state: ConversationState): void {
    this.sweep();
    this.entries.set(chatId, { state, expiresAt: this.now() + this.ttlMs });
  }

  clear(chatId: number): void {
    this.entries.delete(chatId);
  }

  private sweep(): void {
    for (const [chatId, entry] of this.entries) {
      if (this.isExpired(entry)) this.entries.delete(chatId);
    }
  }

  private isExpired(entry: Entry): boolean {
    return this.now() >= entry.expiresAt;
  }
}
