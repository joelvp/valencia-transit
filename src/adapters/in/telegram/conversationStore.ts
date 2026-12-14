import type { StationView } from "@/core/application/query/StationView";

type ConversationState =
  | { step: "awaiting_origin" }
  // Both names were ambiguous: the destination candidates wait until the origin is picked.
  | { step: "choosing_origin"; destinationCandidates: StationView[] }
  | { step: "awaiting_destination"; originId: string }
  | { step: "awaiting_favorite_name"; originId: string; destinationId: string };

const store = new Map<number, ConversationState>();

export function getConversationState(chatId: number): ConversationState | undefined {
  return store.get(chatId);
}

export function setConversationState(chatId: number, state: ConversationState): void {
  store.set(chatId, state);
}

export function clearConversationState(chatId: number): void {
  store.delete(chatId);
}
