---
name: new-mapper
description: Create a domain-to-persistence mapper following the project pattern
user-invocable: false
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-mapper
```

# New Mapper

Create a domain-to-persistence mapper for an aggregate. Used by the persistence agent when setting up data mapping.

## File Location

`src/adapters/out/persistence/drizzle/mappers/<Aggregate>Mapper.ts`

## Template

```typescript
import { <Aggregate> } from "@/core/domain/<aggregate>/<Aggregate>";
import { <Aggregate>Id } from "@/core/domain/<aggregate>/<Aggregate>Id";
// ... other VO imports

type <Aggregate>Row = {
  id: string; // code inside the network
  feedId: string; // network id
  // ... columns returned by SELECT
};

type <Aggregate>Insert = {
  id: string;
  feedId: string;
  // ... all columns needed for INSERT
};

export const <Aggregate>Mapper = {
  toDomain(row: <Aggregate>Row): <Aggregate> {
    return new <Aggregate>(
      <Aggregate>Id.of(new NetworkId(row.feedId), row.id),
      // ... map other columns to VOs
    );
  },

  toPersistence(entity: <Aggregate>): <Aggregate>Insert {
    return {
      id: entity.id.code,
      feedId: entity.id.network.value,
      // ... map VOs to plain values
    };
  },
};
```

## Rules

- **NEVER** use `InferSelectModel`, `InferInsertModel`, `$inferSelect`, or `$inferInsert` — define explicit `Row` and `Insert` types manually
- **Object literal**, not a class — `export const Mapper = { toDomain, toPersistence }`
- `toDomain` constructs domain entities with proper VOs from flat DB rows
- **Network-qualified ids**: transit ids (`StationId`, `LineId`) are `{ network, code }`. The DB stores them as two columns, `feed_id` (network) + `id` (code): `toDomain` builds the id with `Id.of(new NetworkId(row.feedId), row.id)`, `toPersistence` writes `id.network.value` and `id.code`
- Columns that reference a transit id from a non-transit table (e.g. `saved_journeys.origin_station_id`) store the serialised form `id.value` (`"metrovalencia:123"`) and read it back with `StationId.parse`
- Plain import-local ids (`RouteId`, `ScheduleId`, `TripId`) stay single strings; the network comes from the timetable being stored
- One mapper per aggregate
