# Design Principles

1. Domain models business, not data formats — GTFS, FGV and any future source are adapters
2. Rich domain, lean orchestration — entities and pure domain services own the rules; use cases load, call, map
3. Value Objects where they earn it — ids, times, validated inputs; not one per string
4. Events for side effects — analytics, notifications via domain events
5. Dependency inversion — domain defines ports, adapters implement
6. Co-located tests — tests live next to the code they test
7. Idempotent imports — replace a whole network atomically
8. Fail-safe — if something fails, notify admin, bot keeps running
9. No over-engineering — start simple, evolve when needed
10. Scalable by design — a new network (operator, mode or city) = config + source adapters, no change in core
11. Read side vs write side — query ports for imported/external data, aggregates only for state users change
12. Interface-agnostic core — use cases take ids, return plain views and typed results; Telegram and web are peers
