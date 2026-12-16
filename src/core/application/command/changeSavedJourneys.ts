import type { SavedJourneysRepository } from "@/core/domain/journey/SavedJourneysRepository";
import type { SavedJourneys } from "@/core/domain/journey/SavedJourneys";
import type { TransactionManager } from "@/core/domain/shared/TransactionManager";
import type { EventBus } from "@/core/application/event/EventBus";
import type { UserId } from "@/core/domain/user/UserId";

export type SavedJourneysChange<T> = { result: T; changed: boolean };

/** Locks, changes and saves the user's saved journeys atomically; events go out only after commit. */
export async function changeSavedJourneys<T>(
  deps: {
    savedJourneysRepository: SavedJourneysRepository;
    transactionManager: TransactionManager;
    eventBus?: EventBus;
  },
  userId: UserId,
  traceId: string | undefined,
  change: (saved: SavedJourneys) => SavedJourneysChange<T>,
): Promise<T> {
  const { result, events } = await deps.transactionManager.run(async () => {
    const saved = await deps.savedJourneysRepository.findForChange(userId);
    const outcome = change(saved);
    if (!outcome.changed) return { result: outcome.result, events: [] };
    await deps.savedJourneysRepository.save(saved);
    return { result: outcome.result, events: saved.pullEvents() };
  });
  for (const event of events) {
    event.correlateWith(traceId);
    void deps.eventBus?.publish(event);
  }
  return result;
}
