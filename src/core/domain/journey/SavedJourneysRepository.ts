import type { SavedJourneys } from "./SavedJourneys.ts";
import type { UserId } from "@/core/domain/user/UserId.ts";

export interface SavedJourneysRepository {
  /** Returns an empty aggregate when the user has nothing saved. */
  findByUserId(userId: UserId): Promise<SavedJourneys>;
  /** Same as `findByUserId`, but locks the user's saved journeys until the transaction ends. Call inside `TransactionManager.run`. */
  findForChange(userId: UserId): Promise<SavedJourneys>;
  save(saved: SavedJourneys): Promise<void>;
}
