import type { ConversationState } from "./ConversationState";

/** Where each chat is in a multi-message flow. A chat concern, so it lives in the adapter. */
export interface ConversationStore {
  get(chatId: number): ConversationState | undefined;
  set(chatId: number, state: ConversationState): void;
  clear(chatId: number): void;
}
