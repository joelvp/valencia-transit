# Code Conventions

## TypeScript

- **Strict mode** always (`strict: true` in tsconfig).
- **ESModules** (`import/export`), never CommonJS.
- **One class per file**. File name matches class name: `Station.ts`, `StationDirectory.ts`.
- **Path aliases**: Use `@/` alias for `src/` to avoid deep relative imports: `import { Station } from "@/core/domain/station/Station"`.

## Formatting (Prettier)

```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 100,
  "tabWidth": 2
}
```

## Linting (ESLint)

- `@typescript-eslint/recommended` + strict rules
- `eslint-plugin-hexagonal-architecture` — enforces that domain never imports from infrastructure
- `eslint-config-prettier` — disables formatting rules that conflict with Prettier

## Naming Conventions

| Concept            | Convention                     | Example                                           |
| ------------------ | ------------------------------ | ------------------------------------------------- |
| Entities           | PascalCase, noun               | `Station`, `Line`, `Schedule`                     |
| Value Objects      | PascalCase, noun               | `StationId`, `TimeOfDay`, `LineStop`              |
| Ports (interfaces) | PascalCase, noun               | `StationDirectory`, `TimetableQuery`, `EventBus`  |
| Use cases          | PascalCase, verb phrase        | `GetNextDepartures`, `ImportTransitData`          |
| Adapters           | PascalCase, noun + tech suffix | `StationDirectoryDrizzle`, `InMemoryEventBus`     |
| Events             | PascalCase, past tense         | `UserRegistered`, `TransitDataImported`, `DepartureSearched` |
| Domain errors      | PascalCase, noun + "Error"     | `InvalidJourneyError`, `InvalidArgumentError`     |
| Handlers           | camelCase, noun + "Handler"    | `departureHandler`, `helpHandler`                 |
| Test files         | Same name + `.test.ts`         | `Station.test.ts`, `GetNextDepartures.test.ts`    |
| Mapper files       | PascalCase + "Mapper"          | `StationMapper.ts`, `TripMapper.ts`               |

## Readability & Comments

- **Code explains itself** (KISS): clear names, small single-purpose functions, independent units. If it needs a comment to be understood, simplify it first.
- **Comment only what isn't obvious**: complex functions, non-trivial project logic, or transit-domain rules (GTFS quirks, FGV behaviour, service-day edge cases).
- **Short**: one line, a few at most. No restating the code, no history, no measurements.
- **Rationale lives in markdown**: decisions, trade-offs and measurements go in `docs/` or a co-located `NOTES.md`; the comment may just link to it.

## Domain Conventions

- **No anemic entities**. Entities have methods, not just data.
- **Value Objects are immutable**. Use `readonly` properties. Validate in constructor. Create one when it validates, computes or prevents a mix-up — not one per string field by reflex.
- **Read side vs write side**. Repositories (`find` + `save`) only for aggregates users change (`User`, `SavedJourneys`, `FavoriteStations`); one per aggregate root. Imported or external data is read through query ports (`StationDirectory`, `LineCatalog`, `TimetableQuery`) and written only by the import (`TimetableStore`).
- **Network-qualified ids**. Transit ids are `{ network, code }` (`StationId.of`, `StationId.parse`, `.value` = `"metrovalencia:123"`). Never look up by code alone.
- **No source formats in core**. GTFS, FGV and other sources live in their adapter; core sees `NetworkTimetable`, `TimetableRun`, `LiveArrival`.
- **Errors are typed**. Extend a base `DomainError` class. Never throw generic `Error`.
- **Ports are interfaces**. Defined in domain, implemented in adapters.

## Application Conventions

- **One class per use case** with a single `execute()` method.
- **Constructor injection** for all dependencies (ports).
- **Return typed results**, never throw for expected business outcomes: a discriminated union on `type`.
- **Ids in, views out**: inputs are ids (name lookup is its own use case, `ResolveStation`); outputs are plain serialisable views (`StationView`, `DepartureView`), never entities.
- **Lean orchestration**: business rules go in entities or pure domain services, not in private use-case methods.
- **Interface-agnostic**: no Telegram/HTTP types or formatting in `core/`.
- **No direct I/O**. Always through ports.

## Adapter Conventions

- **Tech suffix** in class names: `StationDirectoryDrizzle`, `TelegramAdminNotifier`.
- **Mappers** handle domain <-> persistence translation. One mapper per aggregate.
- **One file per adapter class**.

## Container & Composition

The container (`src/adapters/container.ts`) is a **manual factory function** that only exposes **infrastructure**:

- Ports: network catalog, read ports, timetable store, user repositories, event bus, transaction manager, secrets, `dispose()`
- Other secondary adapters behind a domain port (e.g. `liveStationCatalog: LiveStationCatalog`)
- **No use cases**. No primary adapters (bot, CLI).

**Entry points** (`main.ts`, scripts) are the composition root for application logic:

1. Call `createContainer()` to get infrastructure
2. Instantiate use cases by injecting repos from the container
3. Create primary adapters (bot, CLI) passing the use cases
4. Start the adapter

```ts
// main.ts
const container = createContainer();
const getNextDepartures = new GetNextDepartures(container.stationDirectory, container.timetableQuery, ...);
const bot = new TelegramBot({ token, useCases: { getNextDepartures, resolveStation, ... }, ... });
await bot.start();

// scripts/import-gtfs.ts
const container = createContainer();
const importData = new ImportTransitData(container.timetableStore, container.networkCatalog, container.eventBus);
await importData.execute(timetable);
```

## Testing Conventions

- **Runner**: `bun test` — use `import { describe, it, expect } from "bun:test";`
- **Naming**: `describe("ClassName")` → `it("should <behavior>")`
- **Test behavior**, not implementation. Assert outputs and side effects.

### Test Types

| Type | Location | What it tests | Mocking |
|------|----------|---------------|---------|
| **Unit** | Co-located (`*.test.ts`) | Domain logic, use case orchestration, mappers | Ports (for use cases), nothing (for domain) |
| **Integration** | Co-located (`*.test.ts`) | One adapter against its real infra | Nothing — real DB/filesystem |
| **Component** | `tests/component/` | Use case + real adapters + real DB, no entry point | Nothing — real everything except entry point |
| **E2E** | `tests/e2e/` | Full flow from entry point to response | Nothing — real everything |

- **Domain tests**: Pure logic, no mocks.
- **Application tests**: Mock all ports (repos, event bus).
- **Integration tests**: Real infra, clean up in `beforeEach`/`afterEach`.
- **Component tests**: Use case with all real adapters wired together.
- **E2E tests**: Full user flow from entry point to response.
