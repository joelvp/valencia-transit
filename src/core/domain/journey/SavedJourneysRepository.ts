import type { SavedJourneys } from "./SavedJourneys.ts";
import type { UserId } from "@/core/domain/user/UserId.ts";

export interface SavedJourneysRepository {
  /** Returns an empty aggregate when the user has nothing saved. */
  findByUserId(userId: UserId): Promise<SavedJourneys>;
  save(saved: SavedJourneys): Promise<void>;
}
