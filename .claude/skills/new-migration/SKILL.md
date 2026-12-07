---
name: new-migration
description: Guide through schema changes and Drizzle migration workflow
user-invocable: true
---

**MANDATORY FIRST STEP — run this before anything else:**
```bash
bun ./.claude/hooks/echo_skill_start.ts new-migration
```

# New Migration

Guide through making schema changes and generating a Drizzle migration.

## Workflow

### 1. Modify schema

Edit `src/adapters/out/persistence/drizzle/schema.ts` with the desired changes.

### 2. Generate migration

```bash
bun run db:generate
```

This compares `schema.ts` with the last snapshot and generates SQL migration files in `drizzle/`.

### 3. Review generated SQL

Check the generated files in `drizzle/` directory.

> ⚠️ **NEVER create migration SQL files manually.** Always use `bun run db:generate`.
> Manual SQL files won't have a snapshot in `drizzle/meta/` and won't be tracked in `_journal.json`, causing `bun run db:migrate` to silently skip them even though the file exists on disk.

**Is it destructive?** Look for `DROP TABLE`, `DROP COLUMN`, `ALTER COLUMN ... TYPE`, `SET NOT NULL` on existing rows, `TRUNCATE`, or `DELETE`/`UPDATE` of data. The deployed app applies migrations on startup (`main.ts`), so a merge to `dev`/`main` runs it against real data. If it is destructive:

- Tell the user before merging, and say which tables lose or change data.
- Ask them to take a manual backup of that environment's Postgres first: Coolify → the database → **Backups** → **Backup Now**, and check it reached R2 (restore steps in `docs/infrastructure.md` → Backups).
- GTFS tables can be re-imported; `users`, `user_identities`, `analytics_events` and `domain_events` cannot.

### 4. Apply migration

```bash
bun run db:migrate
```

### 5. Verify

```bash
bun run db:studio
```

Open Drizzle Studio to visually verify the schema changes.

### 6. Update mapper

If the table structure changed, update the corresponding mapper in `src/adapters/out/persistence/drizzle/mappers/`.

## Type Mapping Reference

| Drizzle                      | Postgres    | TS Runtime | Notes                                            |
| ---------------------------- | ----------- | ---------- | ------------------------------------------------ |
| `varchar()`                  | `VARCHAR`   | `string`   |                                                  |
| `integer()`                  | `INTEGER`   | `number`   |                                                  |
| `real()`                     | `REAL`      | `number`   | For coordinates                                  |
| `boolean()`                  | `BOOLEAN`   | `boolean`  |                                                  |
| `date({ mode: "string" })`   | `DATE`      | `string`   | **Critical**: returns `"2026-02-24"`, not `Date` |
| `time()`                     | `TIME`      | `string`   | Returns `"14:23:00"`                             |
| `timestamp()`                | `TIMESTAMP` | `Date`     | JS Date object                                   |
| `serial()`                   | `SERIAL`    | `number`   | Auto-increment                                   |

## Schema Design Rules

- Schema serves the **domain model**, not GTFS file structure
- Each aggregate root gets a table
- Child VO collections get junction/child tables
- Application concerns (analytics, versioning) get their own tables
- Generated migration files in `drizzle/` **are committed** to the repo
