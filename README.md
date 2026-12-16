# valencia-transit

A Telegram bot that tells you the next departures between two stations of Valencia's metro
(Metrovalencia): line, time and minutes left, with real-time arrivals when they are available.

Personal project, built to grow to more transit networks (other operators, modes or cities) and
more interfaces (web).

## What it does

- **Next departures** from an origin to a destination, from the official timetable, upgraded to
  real-time arrivals (📡) when FGV answers. If real time is down, it replies with the timetable and
  keeps retrying in the background.
- **Buttons first**: favourite journeys (one tap), recent journeys, station suggestions when a
  name is ambiguous. Typing `Origin - Destination` also works.
- **Three languages**: Spanish, Valencian and English.
- **Privacy**: stores only what it needs; see [docs/privacy.md](docs/privacy.md).

## Stack

TypeScript (strict) + Bun · PostgreSQL + Drizzle ORM · grammY · hexagonal architecture + DDD ·
deployed with Coolify on a Hetzner VPS. Overview: [docs/architecture.md](docs/architecture.md).

## Requirements

- **Bun**, the exact version in [`.bun-version`](.bun-version) (Renovate keeps it, `.mise.toml`,
  `engines` and the Docker image in step). Check with `bun --version`; to install that version, from
  the repo root:
  - macOS/Linux: `curl -fsSL https://bun.sh/install | bash -s "bun-v$(cat .bun-version)"`
  - Windows (PowerShell): `powershell -c "& {$(irm bun.sh/install.ps1)} -Version $(Get-Content .bun-version)"`
  - With [mise](https://mise.jdx.dev/), `.mise.toml` already pins it (`mise install`).
- **[Docker](https://docs.docker.com/get-docker/)** — runs PostgreSQL locally.

## Getting started

```bash
git clone https://github.com/joelvp/valencia-transit.git
cd valencia-transit

cp .env.example .env           # fill in BOT_TOKEN (create a bot with @BotFather)
docker compose up -d postgres  # app database
bun install
bun run db:migrate
bun run dev
```

The bot starts with an empty timetable. To load real data:

```bash
# 1. Download the Metrovalencia GTFS zip from the NAP (free account):
#    https://nap.transportes.gob.es/Files/Detail/967 — keep it under data/gtfs/ (gitignored)
# 2. Import it into the app database (replaces that network's timetable atomically)
bun run import:gtfs data/gtfs/metrovalencia.zip --network metrovalencia
# 3. Link stations to FGV's real-time ids (without this, no live times)
bun run sync:fgv
```

## Tests

```bash
bun run test:db   # starts the test database (its own container, in memory)
bun test          # migrates it, then runs every test
```

The app and the tests use separate Postgres containers, and the tests refuse to run against
anything that is not a local `*_test` database: see
[docs/database-environments.md](docs/database-environments.md).

## Commands

| Command                | What it does                                       |
| ---------------------- | -------------------------------------------------- |
| `bun run dev`          | Run the bot locally                                |
| `bun run format:check` | Prettier check (`bun run format` to fix)           |
| `bun x tsc --noEmit`   | Type check                                         |
| `bun run lint`         | ESLint, including the hexagonal-architecture rules |
| `bun run test:db`      | Start the test database container                  |
| `bun test`             | All tests (`bun test <file>` for one)              |
| `bun run db:generate`  | Generate a Drizzle migration from the schema       |
| `bun run db:migrate`   | Apply migrations to the app database               |
| `bun run db:studio`    | Browse the app database                            |
| `bun run import:gtfs`  | Import a GTFS zip: `<zip> --network <id>`          |
| `bun run sync:fgv`     | Link stations to FGV real-time ids                 |

## Documentation

| Topic                               | Where                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| Architecture today                  | [docs/architecture.md](docs/architecture.md)                                          |
| Roadmap and phases                  | [PLAN.md](PLAN.md) → [docs/plan/](docs/plan/)                                         |
| Servers, deploys, backups, runbooks | [docs/infrastructure.md](docs/infrastructure.md)                                      |
| Databases per environment           | [docs/database-environments.md](docs/database-environments.md)                        |
| FGV real-time endpoint              | [provider-fgv/NOTES.md](src/adapters/out/live-departures/provider-fgv/NOTES.md)       |
| User data                           | [docs/privacy.md](docs/privacy.md)                                                    |
| Conventions for Claude Code         | [CLAUDE.md](CLAUDE.md), [`.claude/`](.claude/), [docs/agents/](docs/agents/README.md) |

## Data sources

- **Timetables**: the Metrovalencia GTFS feed published by FGV on Spain's National Access Point
  ([NAP](https://nap.transportes.gob.es/Files/Detail/967)). Its use is subject to the licence
  shown on that dataset page. The feed is not included in this repository.
- **Real-time arrivals**: FGV's public website endpoint. It is **undocumented and unofficial**:
  it can change or stop answering at any time, and the bot then falls back to the timetable.

## Disclaimer

This project is not affiliated with, endorsed by or connected to Ferrocarrils de la Generalitat
Valenciana (FGV) or Metrovalencia. Times are informative; check official channels before you
travel.

## License

The code is released under the [MIT License](LICENSE). The licence covers this code only, not
the transit data it reads (see [Data sources](#data-sources)).
