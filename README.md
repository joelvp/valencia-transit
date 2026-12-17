# valencia-transit

**When is my next metro?** A Telegram bot for Valencia's metro that answers in one tap: line,
time and minutes left, with real-time arrivals when they are available.

[![CI](https://github.com/joelvp/valencia-transit/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/joelvp/valencia-transit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Bun](https://img.shields.io/badge/runtime-Bun-000?logo=bun&logoColor=white)
![Languages](https://img.shields.io/badge/bot-es%20%C2%B7%20val%20%C2%B7%20en-informational)

<p align="center">
  <img src="docs/media/demo.gif" width="280" alt="Tapping a saved journey shows the next metros with live times, then the return journey">
</p>

Most people ride the same two or three journeys every day. Opening an app, picking stations and
scrolling a timetable is too much for "do I run or not?". Here a saved journey is one tap, and the
answer is what you need on the platform: the next trains for your direction, already counted down.

## Features

- **Next departures between two stations**, only for trains that actually take you there, with
  the line and the minutes left.
- **Real time first, timetable as backup**. Live arrivals (📡) come from FGV. If they don't answer
  in time, the bot replies with the official timetable straight away and keeps retrying in the
  background, then edits the message when live data arrives.
- **Buttons, not commands**: favourite journeys (one tap), the last journeys you searched, and
  suggestions when a station name is ambiguous. Typing `Origin - Destination` also works.
- **Lines and stations**: browse every line and its stops.
- **Spanish, Valencian and English**.
- **Respects your data**: it stores only what it needs, and you can ask for all of it to be
  deleted ([what is stored](docs/privacy.md)).

<p align="center">
  <img src="docs/media/search.png" width="260" alt="Search: saved and recent journeys as one-tap buttons">
  <img src="docs/media/departures.png" width="260" alt="Next departures with live (📡) and planned times">
  <img src="docs/media/lines.png" width="260" alt="Every metro line with its colour">
</p>

## What it is honest about

- A time with 📡 is FGV's live prediction; without it, it is the **planned** timetable.
- The real-time source is FGV's public website, not an official API. When it fails, the bot says
  so instead of showing stale data, and the admin gets an alert.
- Night services past midnight, holidays and timetable changes come from the official GTFS feed,
  so they are only as right as that feed.

## How it works

```
Official timetable (GTFS, NAP) ──import──▶ PostgreSQL ──┐
                                                         ├──▶ next departures ──▶ Telegram
FGV real-time arrivals ──────────── on each search ─────┘
```

1. The official Metrovalencia timetable is imported into Postgres, replacing the network's data
   in one transaction so the bot never sees half an import.
2. On each search the bot reads the scheduled trains for that origin → destination and asks FGV
   for live arrivals at the same time, with a short timeout and a hedged second request.
3. A pure domain service merges both: live where it matches, timetable otherwise, handling trains
   after midnight and the service day.
4. FGV's health is watched all the time: a periodic probe, an alert to the admin when it goes down
   or recovers, and a proxy route if the server's IP is ever blocked.

## Built to grow

Valencia's metro is the first **network**, not the only one. Every station and line id is
qualified by its network (`metrovalencia:123`), timetables and live providers are adapters, and
the use cases know nothing about Telegram. Adding buses, trams, another city or a web interface is
config and adapters, with no change to the core (step by step in the
[`new-network` skill](.claude/skills/new-network/SKILL.md)).

- **Hexagonal architecture + DDD**, with the dependency rule enforced by ESLint.
- **TypeScript (strict) + Bun**, PostgreSQL + Drizzle ORM, grammY.
- **Tests at every level**: domain and use-case unit tests, adapters against a real Postgres,
  component and end-to-end tests of the bot; coverage gated in CI.
- **CI/CD**: GitHub Actions builds one image, deploys it to `dev`, and promotes the same image to
  `prod`, on a Hetzner VPS with Coolify.

More: [architecture](docs/architecture.md) · [roadmap](PLAN.md) ·
[infrastructure](docs/infrastructure.md) ·
[FGV real-time notes](src/adapters/out/live-departures/provider-fgv/NOTES.md)

## Roadmap

- First production release.
- Automatic download of new timetables when FGV publishes them.
- Nearest station from your location; pick a line, then a station.
- More networks (EMT buses, Metrobús, Cercanías) and a web interface.

## Run it yourself

<details>
<summary>Local setup, tests and commands</summary>

### Requirements

- **Bun**, the exact version in [`.bun-version`](.bun-version) (Renovate keeps it, `.mise.toml`,
  `engines` and the Docker image in step). Check with `bun --version`; to install that version,
  from the repo root:
  - macOS/Linux: `curl -fsSL https://bun.sh/install | bash -s "bun-v$(cat .bun-version)"`
  - Windows (PowerShell): `powershell -c "& {$(irm bun.sh/install.ps1)} -Version $(Get-Content .bun-version)"`
  - With [mise](https://mise.jdx.dev/), `.mise.toml` already pins it (`mise install`).
- **[Docker](https://docs.docker.com/get-docker/)** for PostgreSQL.

### Start the bot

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
# Downloads Metrovalencia's published GTFS, imports it (atomically, after sanity checks)
# and links stations to FGV's real-time ids
bun run update:gtfs
```

In `dev` and `prod` the bot does this by itself after starting and every night. To import a
specific zip instead: `bun run import:gtfs <zip> --network metrovalencia`, then `bun run sync:fgv`.

### Tests

```bash
bun run test:db   # starts the test database (its own container, in memory)
bun test          # migrates it, then runs every test
```

The tests refuse to run against anything that is not a local `*_test` database: see
[docs/database-environments.md](docs/database-environments.md).

### Commands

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

Working with Claude Code: [CLAUDE.md](CLAUDE.md) and [docs/agents/](docs/agents/README.md).

</details>

## Acknowledgements

- [FGV / Metrovalencia](https://www.metrovalencia.es/) for publishing the timetable as open data.
- [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-1054) for cataloguing it.
- [grammY](https://grammy.dev/), [Drizzle ORM](https://orm.drizzle.team/) and [Bun](https://bun.sh/).

## Data, disclaimer and license

- **Timetables**: the Metrovalencia GTFS feed published by FGV at
  `www.metrovalencia.es/google_transit_feed/google_transit.zip` (also listed on Spain's
  [National Access Point](https://nap.transportes.gob.es/Files/Detail/967), subject to the licence
  shown there). It is not included in this repository.
- **Real-time arrivals**: FGV's public website endpoint, undocumented and unofficial. It can change
  or stop answering at any time.
- This project is not affiliated with, endorsed by or connected to Ferrocarrils de la Generalitat
  Valenciana (FGV) or Metrovalencia. Times are informative; check official channels before you
  travel.
- The code is released under the [MIT License](LICENSE). It covers this code only, not the transit
  data it reads or any operator's names and brands.
