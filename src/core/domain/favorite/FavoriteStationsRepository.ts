import type { UserId } from "@/core/domain/user/UserId";
import type { FavoriteStations } from "./FavoriteStations";

export interface FavoriteStationsRepository {
  /** Returns an empty aggregate when the user has nothing saved. */
  findByUserId(userId: UserId): Promise<FavoriteStations>;
  /** Same as `findByUserId`, but locks the user until the transaction ends. Call inside `TransactionManager.run`. */
  findForChange(userId: UserId): Promise<FavoriteStations>;
  save(favorites: FavoriteStations): Promise<void>;
}
