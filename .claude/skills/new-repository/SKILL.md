---
name: new-repository
description: Create a persistence adapter — a repository for a write-side aggregate (User, SavedJourneys) or a query port implementation for read-side data (StationDirectory, LineCatalog, TimetableQuery) — with constructor injection and network-scoped keys
user-invocable: false
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-repository
```

# New Repository / Query Adapter

First decide which side the data is on:

| Side  | When | Port shape | Examples |
|-------|------|------------|----------|
| **Write** | Users change it through commands; invariants to protect | `<Aggregate>Repository`: `find…` + `save(aggregate)` | `UserRepository`, `SavedJourneysRepository` |
| **Read**  | Imported or external data the app only queries | Query port named after what it answers, returns read models or entities, **no save** | `StationDirectory`, `LineCatalog`, `TimetableQuery` |
| **Import**| Replacing a whole network's timetable | one atomic `replace(...)` | `TimetableStore` |

Never add per-entity `save/saveAll/deleteBy…` to a read port: imports go through `TimetableStore`.

## Location
`src/adapters/out/persistence/drizzle/repositories/<PortName>Drizzle.ts`

## Template (read side)

```typescript
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "../schema";
import { stations } from "../schema";
import { StationMapper } from "../mappers/StationMapper";
import type { StationDirectory } from "@/core/domain/station/StationDirectory";
import type { StationId } from "@/core/domain/station/StationId";

export class StationDirectoryDrizzle implements StationDirectory {
  constructor(private readonly db: PostgresJsDatabase<typeof schema>) {}

  async findById(id: StationId): Promise<Station | null> {
    const rows = await this.db
      .select()
      .from(stations)
      .where(and(eq(stations.feedId, id.network.value), eq(stations.id, id.code)));
    return rows[0] ? StationMapper.toDomain(rows[0]) : null;
  }
}
```

## Critical Rules
- Constructor injection: `PostgresJsDatabase<typeof schema>` (the transaction-aware db from the container)
- **Network-scoped keys**: transit tables are keyed by `(feed_id, id)`; `feed_id` holds the network id. Always filter by both, taken from the qualified id (`id.network.value`, `id.code`). Never query by code alone: codes collide across networks.
- Filtering belongs in SQL (e.g. `TimetableQuery.runsBetween` joins origin and destination stops), not in memory after loading
- Service activity in SQL must match `Schedule.isActiveOn` (tested against `SCHEDULE_ACTIVITY_CASES`)
- Use the mapper for all domain <-> persistence translation
- Write-side `save` replaces the aggregate's rows in one transaction
- Write-side repositories used by commands also offer `findForChange(id)`: `SELECT … FOR UPDATE` on the aggregate root's row (a row that always exists, e.g. `users`), then load. It only locks inside `TransactionManager.run`; the repo must get `transactionManager.transactionAwareDb()`. Test that a second transaction for the same id waits and another id does not

## Checklist
- [ ] Right side chosen (write repository vs read query port)
- [ ] Implements the domain port
- [ ] Every transit query filters by network + code
- [ ] Uses mapper for all translations
- [ ] Exposed by `src/adapters/container.ts` typed as the port
- [ ] Integration test against the real test DB (see `new-test`)
