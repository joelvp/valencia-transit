---
name: event-design
description: Design and wire domain, application and analytics events with subscribers following the project event-driven pattern
user-invocable: false
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts event-design
```

# Event Design

There are three kinds of event. Pick the kind first: it decides the folder, the base class and the table.

| Kind | Base class | Lives in | Stored in | Use when |
|------|-----------|----------|-----------|----------|
| **Domain event** | `DomainEvent` (`core/domain/shared/`) | next to its aggregate, e.g. `core/domain/user/` | not stored by default | An aggregate's state changed in a way the business cares about (`UserRegistered`, `UserLanguageChanged`) |
| **Application event** | `ApplicationEvent` (`core/application/event/`) | `core/application/event/` | `system_events` | The system did something operational (`TransitDataImported`, `LiveStationsSynced`) |
| **Analytics event** | `AnalyticsEvent` (`core/application/analytics/`) | `core/application/analytics/` | `analytics_events` | Someone used the product (`DepartureSearched`, `DepartureSearchFailed`, `PrivacyViewed`) |

If unsure: would a domain expert talk about it without mentioning software? Domain event. Is it about our pipeline or jobs? Application event. Is it about how people use an interface? Analytics.

The `EventBus` and `EventSubscriber` ports live in `core/application/event/` (the domain never imports application code). `publish` accepts `DomainEvent | ApplicationEvent | AnalyticsEvent`.

## Naming

- Class: PascalCase, past tense (`UserRegistered`, `TransitDataImported`, `DepartureSearchFailed`).
- `eventName`: `<subject>.<past_tense>` in snake case, from the kind's enum (`DomainEventType`, `ApplicationEventType`, `AnalyticsEventType`): `user.registered`, `transit_data.imported`, `departure.search_failed`.
- Renaming a stored `eventName` needs a data migration that rewrites old rows (see migration `0017`).

## 1. Domain event — recorded by the aggregate

```typescript
// src/core/domain/<aggregate>/<EventName>.ts
import { DomainEvent } from "@/core/domain/shared/DomainEvent";
import { DomainEventType } from "@/core/domain/shared/DomainEventType";

export class <EventName> extends DomainEvent {
  readonly eventName = DomainEventType.<ENUM_VALUE>;

  constructor(readonly <aggregate>Id: string, readonly relevantField: string) {
    super(<aggregate>Id, "<aggregate>");
  }
}
```

The aggregate records it; the use case saves, then publishes:

```typescript
// Aggregate (see User.ts)
private events: DomainEvent[] = [];
doSomething(): void {
  // ...business rule; record only if state really changed
  this.events.push(new <EventName>(this.id.value, ...));
}
pullEvents(): DomainEvent[] { const e = this.events; this.events = []; return e; }

// Use case
await this.repository.save(aggregate);
for (const event of aggregate.pullEvents()) {
  event.correlateWith(traceId); // the aggregate doesn't know the request
  void this.eventBus.publish(event);
}
```

- Restoring an aggregate from persistence records nothing.
- Publish only after a successful save; if a concurrent write won (e.g. a lost registration race), publish nothing.

## 2. Application event — published by the use case

```typescript
// src/core/application/event/<EventName>.ts
import { ApplicationEvent } from "./ApplicationEvent.ts";
import { ApplicationEventType } from "./ApplicationEventType.ts";

export class <EventName> extends ApplicationEvent {
  readonly eventName = ApplicationEventType.<ENUM_VALUE>;

  constructor(readonly someCount: number, subjectId?: string, traceId?: string) {
    super(subjectId, "<subject>", traceId);
  }
}
```

Publish after the work is committed (`await this.eventBus.publish(...)` in batch jobs such as `ImportTransitData`). These are the hooks for operational subscribers (notify admin, chain the FGV sync after an import).

## 3. Analytics event — usage, with a `UsageContext`

```typescript
// src/core/application/analytics/<EventName>.ts
import { AnalyticsEvent } from "./AnalyticsEvent.ts";
import { AnalyticsEventType } from "./AnalyticsEventType.ts";
import type { UsageContext } from "./UsageContext.ts";

export class <EventName> extends AnalyticsEvent {
  readonly eventName = AnalyticsEventType.<ENUM_VALUE>;

  constructor(readonly stationId: string, context: UsageContext) {
    super(context);
  }
}
```

- `UsageContext = { channel: "telegram" | "web" | "cli"; userId?; traceId? }`. Every analytics event carries the channel; scripts use `"cli"` so they can be filtered out of stats.
- Use cases take the context as input (`ListLines.execute(context)`, `GetNextDepartures.execute(originId, destinationId, now, { ...context, mode })`); Telegram builds it with `usageContext(ctx)` (`src/adapters/in/telegram/usageContext.ts`).
- Publish from the use case when one exists; from the handler only when there is no use case (help, privacy, station location).
- Track failures too, with a typed `reason` (see `DepartureSearchFailed`), not just the happy path.
- Fire and forget: `void this.eventBus.publish(...)` — analytics must never break a user request.
- Never put free text typed by users or personal data in the payload: ids, enums and counts only (see `docs/privacy.md`).

## Rules for all events

- Immutable, `readonly`, serializable fields only (primitives, string unions).
- The mapper persists the whole payload as JSON `body`; ids also go to their own columns (`subject_id`/`subject_type` for system events, `user_id`/`trace_id` for analytics).
- Co-located unit tests: constructor payload + `eventName`; use case tests assert what gets published (and what doesn't).

## Subscribers and wiring

Two subscribers exist, both in the application layer:

- `PersistSystemEventsSubscriber` (`core/application/event/`) → `SystemEventRepository` → `system_events` (application events only).
- `PersistAnalyticsEventsSubscriber` (`core/application/analytics/`) → `AnalyticsEventRepository` → `analytics_events`.

Domain events are published but not stored: persist them only when someone needs the history (a subscriber, or a table owned by the aggregate). Each subscriber ignores the kinds that don't concern it. A new reaction (e.g. notify admin on `TransitDataImported`) is a new `EventSubscriber` in the application layer that checks `instanceof` and does one thing.

Wiring in `src/adapters/container.ts` (infrastructure only; use cases are built in entry points):

```typescript
const systemEventRepository = new SystemEventRepositoryDrizzle(db);
const analyticsEventRepository = new AnalyticsEventRepositoryDrizzle(db);
const eventBus = new InMemoryEventBus([
  new PersistSystemEventsSubscriber(systemEventRepository),
  new PersistAnalyticsEventsSubscriber(analyticsEventRepository),
]);
```

`InMemoryEventBus` has no `.subscribe()`: subscribers are passed in the constructor and run in order; a failing subscriber is logged and never breaks the publisher.
