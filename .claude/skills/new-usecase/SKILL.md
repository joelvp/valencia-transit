---
name: new-usecase
description: Create a new application use case with constructor-injected ports and co-located test. Use when adding a new operation like getting departures, resolving a station or saving a favourite.
user-invocable: true
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-usecase
```

# New Use Case

Create a new use case with its co-located test. The use case name is provided via `$ARGUMENTS` (e.g., `/new-usecase GetNextDepartures`).

## Files to Create

Given use case name `<UseCaseName>` (PascalCase, verb phrase):

### 1. Use case: `src/core/application/<context>/<UseCaseName>.ts`

```typescript
export type <UseCaseName>Result =
  | { type: "found"; station: StationView }
  | { type: "not_found"; stationId: string };

export class <UseCaseName> {
  constructor(
    private readonly someRepo: SomeRepository,
    // ... other ports via constructor injection
  ) {}

  async execute(stationId: string, ...): Promise<<UseCaseName>Result> {
    // 1. Load through ports  2. Let the domain decide  3. Map to views
  }
}
```

Rules:
- Single `execute()` method; all dependencies injected via constructor (ports only)
- Can only import from `core/domain/` (+ `@/config/logger`)
- **Inputs are ids, not display names.** Turning user text into an entity is its own use case
  (`ResolveStation`); every interface (Telegram, web) resolves first, then calls by id.
- **Result is a discriminated union on `type`.** Every expected outcome (not found, no service,
  limit reached…) is a variant. Never throw for them; exceptions are for bugs and broken invariants.
- **Return plain views, never entities.** Views are serialisable data (`StationView`,
  `DepartureView` in `application/query/`), with a `toXView()` mapper next to them, so a web
  adapter can return them as JSON as is.
- **Lean orchestration.** Load, call the domain, map. Rules, calculations and decisions belong in
  an entity or a pure domain service (e.g. `DepartureBoard`). A private method with business
  logic in a use case is a smell: move it to the domain.
- Side effects (analytics, notifications): inject `EventBus` and publish an event; publish domain
  events pulled from the aggregate after saving it.
- Interface-agnostic: no Telegram/HTTP types, texts or formatting. Analytics context comes in as
  `UsageContext` (`channel`, `userId`, `traceId`).

### 2. Test: `src/core/application/<context>/<UseCaseName>.test.ts`

```typescript
describe("<UseCaseName>", () => {
  it("should <expected behavior>", async () => {
    // Arrange: create mocked ports
    const mockRepo: SomeRepository = {
      findById: mock(() => Promise.resolve(/* ... */)),
      save: mock(() => Promise.resolve()),
    };

    const useCase = new <UseCaseName>(mockRepo);

    // Act
    const result = await useCase.execute(/* params */);

    // Assert: verify outputs and side effects
    expect(result).toEqual(/* expected */);
    expect(mockRepo.save).toHaveBeenCalledWith(/* expected */);
  });
});
```

Rules:
- Mock ALL ports (repos, event bus, etc.)
- Test orchestration only: which variant comes back, what is saved, which events are published.
  The domain rules are tested in the domain service's own pure test, not again here
- Never mock domain entities — use real ones
- Naming: `describe("ClassName")` -> `it("should <behavior>")`
- Commands that change a user aggregate take a `TransactionManager` and go through the locking
  finder (`findForChange`) inside `run` (for `SavedJourneys`: `changeSavedJourneys`); do lookups
  and validation before the transaction, publish events after it. Test with a `run` that calls
  `work()` inline, and that a failing save publishes nothing

## Next Step

Use cases are not in the container: build it in the entry point (`src/main.ts`, scripts) and
pass it to the primary adapter. `/new-handler <handlerName>` covers the Telegram side.

## Context Folder

Place the use case in the most relevant context folder under `src/core/application/`:
- If the folder exists, use it
- If not, create a new one named after the business capability
- Existing folders: `command/` (changes state), `query/` (reads), `import/`, `analytics/`, `event/`
