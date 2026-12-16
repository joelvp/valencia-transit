---
name: new-test
description: Create a test file for an existing source file, auto-detecting the correct test type and patterns
user-invocable: true
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-test
```

# New Test

Create a test file for an existing source file. The source file path is provided via `$ARGUMENTS` (e.g., `/new-test src/core/domain/station/Station.ts`).

## Auto-Detection Rules

Determine test type based on the source file location:

### `core/domain/**` → Unit Test
- **Mock nothing** — pure logic, no dependencies
- Test entity behavior, VO validation, domain rules
- Test creation via factory methods
- Test equality semantics (by ID for entities, by value for VOs)

### `core/application/**` → Unit Test
- **Mock ALL ports** (repos, event bus, etc.)
- Test orchestration: correct calls, correct order, correct results
- Use real domain entities, only mock infrastructure ports

### `adapters/out/**` (repositories, persistence) → Integration Test
- **Mock nothing** — use real database/filesystem
- Test SQL queries, mappers, data integrity
- Set up database cleanup in `beforeEach`/`afterEach`

### `adapters/in/**` (handlers, controllers) → Unit Test
- **Mock use cases** (the application layer)
- Test input parsing, response formatting, error handling
- **Not all files in `adapters/in/` need tests** — only handlers with real logic. Infrastructure wiring files (entry point class, command registration, i18n setup, in-memory stores) have no testable behavior and are correctly excluded.

### `tests/component/` → Component Test
- **Use case + real adapters + real DB**, no entry point
- Test the use case with all its real dependencies wired together
- Happy path + unhappy paths (not found, validation errors, domain violations)
- **Seed data via the store/repository directly** — transit data through `timetableStore.replace(timetable, lines)` (see `tests/helpers/`), write-side aggregates through `repository.save(aggregate)`, in `beforeEach`. Build ids with `StationId.of(network, code)`. Never use another use case (e.g. `ImportTransitData` + ZIP) to seed data unless the use case under test is specifically about importing. Using a use case to seed data creates a hidden dependency: if the importer breaks, the unrelated test breaks too.
- Use `clearDatabase(container.db)` (not `clearTables`) — component tests touch multiple aggregates
- Clean in **both** `beforeEach` (clean slate before each test) **and** `afterAll` (avoid leaving dirty DB after the last test)

### `tests/e2e/` → E2E Test
- **Full flow from entry point to response** — nothing mocked
- Entry point (Telegram/HTTP/CLI) → handler → use case → DB → response
- Use `clearDatabase(container.db)` (not `clearTables`) — e2e tests touch multiple aggregates
- Clean in **both** `beforeEach` (clean slate before each test) **and** `afterAll` (avoid leaving dirty DB after the last test)

## File Creation

Create `<FileName>.test.ts` co-located next to the source file.

```typescript
import { describe, it, expect } from "bun:test";

describe("<ClassName>", () => {
  it("should <expected behavior>", () => {
    // Arrange
    // Act
    // Assert
  });
});
```

## Rules

- **Runner**: `bun test`
- **Naming**: `describe("ClassName")` -> `it("should <behavior>")`
- **Test behavior**, not implementation — assert outputs and side effects
- **No shared mutable fixtures** — create test data inside each test
- **Co-located**: test file lives next to the source file
- Read the source file first to understand what behaviors to test
- **Unused mock/callback parameter needed only to satisfy a fixed signature** (a port method, a library callback like grammY middleware): prefix it with `_` (e.g. `_stationId`, `_prev`). `noUnusedLocals`/`noUnusedParameters` are enabled in `tsconfig.json` and fail the build on an unused parameter unless prefixed.
- **Dates through `ServiceCalendar`**: build with `serviceInstant(dateStr, timeStr)` from `tests/helpers/serviceTime`, never a hand-computed UTC offset or `new Date().toISOString()` for "today" — both break silently across a DST change.

## Database Cleanup (Integration Tests)

DB tests always run against the dedicated test container (`postgres-test`, `:5433/metrovalencia_test`, started with `bun run test:db`), never the app DB. Within it, in order of preference:

1. **Transaction rollback** — wrap each test in a transaction, roll back after. Fastest.
2. **Truncate in `beforeEach`** — if transactions aren't feasible.

**Never use `expect(promise).resolves.toBeUndefined()` for `Promise<void>` operations.** Use `await` directly — if the promise rejects, `await` throws and the test fails anyway. To verify the operation worked, assert on side effects: query the DB after saving and check the data is there, or for empty-array calls check that pre-existing rows are untouched.

### Integration Test DB Connection Pattern

**Critical**: Never export a module-level DB singleton shared across test files. When one file's `afterAll` calls `sql.end()`, it terminates the shared connection and all subsequent test files fail with `CONNECTION_ENDED`.

**Correct pattern** — `createContainer()` factory, one connection per test file:

```typescript
import { createContainer, type Container } from "@/adapters/container";
import { clearTables } from "tests/helpers/db";

describe("StationDirectoryDrizzle", () => {
  let container: Container;

  beforeAll(() => {
    container = createContainer();
  });

  beforeEach(async () => {
    await clearTables(container.db, "stations"); // only tables owned by this repo
  });

  afterAll(async () => {
    await container.dispose();
  });

  it("should save and retrieve a station", async () => {
    const directory = new StationDirectoryDrizzle(container.db);
    // Arrange + Act + Assert inside the test
  });
});
```

## Mocking Patterns

### Application layer — mock all ports

```typescript
import { describe, it, expect, mock } from "bun:test";

const mockDirectory: StationDirectory = {
  findById: mock(() => Promise.resolve(null)),
  findByName: mock(() => Promise.resolve([])),
  searchByName: mock(() => Promise.resolve([])),
  findAll: mock(() => Promise.resolve([])),
  findByNetwork: mock(() => Promise.resolve([])),
};

const useCase = new GetNextDepartures(
  mockDirectory, mockLineCatalog, mockTimetableQuery, networkCatalog, mockEventBus, mockLiveProvider,
);
```

### Driving adapters — mock use cases

```typescript
const mockUseCase = {
  execute: mock(() => Promise.resolve(expectedResult)),
};

// Pass to handler/controller
```

## VO Testing Strategy

Not all VOs need their own test file. Test a VO only if it has meaningful logic beyond validation + equality:

| VO Category | Needs Test? | Examples |
|-------------|-------------|---------|
| `StringValueObject` base class | Yes (once) | Covers all ID/name VOs |
| VOs with computation/comparison logic | Yes | `isAfter()`, `contains()`, `isActiveOnDay()` |
| VOs with boundary validation beyond non-empty | Yes | Lat/lon ranges, numeric constraints |
| Simple string VOs (extend `StringValueObject`) | No | Covered by base class test |
| Enums | No | No logic to test |
| Pure composite VOs (just group other VOs) | No | Only hold data |
| VOs with trivial boolean getters | No | Test via entity that uses them |
