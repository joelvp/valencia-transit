import type { StationView } from "@/core/application/query/StationView";

export type ConversationState =
  | { step: "awaiting_origin" }
  | { step: "awaiting_station" }
  // Both names were ambiguous: the destination candidates wait until the origin is picked.
  | { step: "choosing_origin"; destinationCandidates: StationView[] }
  | { step: "awaiting_destination"; originId: string }
  | { step: "awaiting_favorite_name"; originId: string; destinationId: string };
