# Telegram — favourite journeys and a buttons-first UX

> Next step after PR #56 (refresh button). Agreed with the owner on 2026-12-14.

## Why

Slash commands are odd for a casual user: they have to know `/salida`, type station names twice
and start over every time. Most people repeat the same two or three journeys. Goal: everything is a
button, and the usual journey is **one tap**.

## Decisions

| Topic               | Decision                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------- |
| What is a favourite | A **journey** (origin → destination), not a single station. One tap shows departures.         |
| Fallback            | The **last 5 journeys searched**, stored with the user (never read from `analytics_events`).  |
| Main menu           | **Persistent reply keyboard** under the text field, in the user's language.                  |
| Existing commands   | Kept as **hidden aliases**: they still work, but the Telegram command menu only shows `/start` (plus `/fgv` in the admin chat). |
| Picking stations    | Favourites/recents as one-tap buttons; otherwise type the origin, then the destination (suggestions when ambiguous). Typing `Origen - Destino` still works. No line → station picker for now. |
| Privacy             | Favourites and recents are personal data: deleted with the user (cascade). Privacy notice (es/val/en) and `docs/privacy.md` updated. |

## Domain

"Route" and "trip" are already GTFS concepts, so the origin → destination pair is a **journey**.

- `Journey` VO: `originId`, `destinationId` (`StationId`s), origin ≠ destination, `equals`.
- `SavedJourneys` aggregate, one per user (`userId`), with its own repository so the `User`
  aggregate (saved on every message) stays lean:
  - `favorites`: ordered, max `MAX_FAVORITES` (6). `addFavorite` / `removeFavorite`, idempotent;
    adding when full returns a typed "limit reached" outcome instead of throwing.
  - `recents`: most recent first, deduplicated, max 5. `remember(journey)` moves it to the top.
  - Domain events (first ones outside `User`): `FavoriteJourneyAdded`, `FavoriteJourneyRemoved`,
    recorded only when state really changes. Not stored (see `event-design` skill); they are the
    hook for later subscribers. `remember` records nothing (it happens on every search).
- Port `SavedJourneysRepository`: `findByUserId` (empty aggregate when none), `save`.

### Use cases

| Use case                 | Kind    | Notes                                                                            |
| ------------------------ | ------- | -------------------------------------------------------------------------------- |
| `AddFavoriteJourney`     | command | Result: `added` / `already_saved` / `limit_reached` / `station_not_found`. Publishes events after save. |
| `RemoveFavoriteJourney`  | command | Result: `removed` / `not_saved`.                                                 |
| `RememberJourney`        | command | Called after a successful user search (not `refresh` / `auto_refresh`). Fire and forget: a failure is logged, never shown. |
| `ListSavedJourneys`      | query   | Favourites and recents (recents minus favourites) with station names; journeys whose stations no longer exist are skipped. |

## Persistence

New table `saved_journeys` (migration via the `new-migration` skill):

| Column                   | Type        | Notes                                                    |
| ------------------------ | ----------- | -------------------------------------------------------- |
| `user_id`                | uuid        | FK → `users.id`, `ON DELETE CASCADE`                      |
| `kind`                   | text        | `favorite` \| `recent`                                    |
| `origin_station_id`      | text        | **No FK**: GTFS imports truncate `stations`; a cascade would wipe favourites |
| `destination_station_id` | text        | Same                                                      |
| `position`               | integer     | Order within the kind                                     |

PK `(user_id, kind, origin_station_id, destination_station_id)`. `save` rewrites the user's rows in
one transaction (at most 11 rows).

## Telegram UX

### Main keyboard (reply keyboard, `is_persistent`, `resize_keyboard`)

```
[ 🔎 Buscar     ] [ ⭐ Favoritos ]
[ 🚇 Líneas     ] [ ⚙️ Ajustes   ]
```

- Labels per language (es / val / en). The text handler matches the labels of **all three**
  languages before trying to parse stations, so a stale keyboard still works.
- Sent with `/start`, after a language change (labels change), after cancelling, and with the
  "didn't understand" reply, so existing users get it without doing anything special.
- Pressing a menu button in the middle of a search cancels that search.

### Screens

- **🔎 Buscar**: favourites and recents as one-tap buttons (`go|<originId>|<destId>`), then
  "Write the origin station" with an inline ✖️ Cancelar button. Typed flow unchanged afterwards.
  With no favourites or recents it goes straight to "write the origin".
- **⭐ Favoritos**: one row per favourite: `[ Benimaclet → Xàtiva ] [ ✖️ ]` (`go|…` / `fv|r|…`).
  Empty: short hint ("tap ⭐ under a result to save it") plus the recents as buttons.
- **🚇 Líneas**: what `/lineas` shows today.
- **⚙️ Ajustes**: inline buttons 🌐 Idioma · 🔒 Privacidad · ❓ Ayuda.
- **Result**: buttons `[ 🔄 Actualizar ] [ ⭐ Guardar ]`, or `[ ✅ Guardado ]` (tap removes) when it
  is already a favourite. Callback data `fv|s|<originId>|<destId>` / `fv|r|…`; the result message is
  edited in place to flip the button. `limit_reached` → alert "Max 6 favourites, remove one first".
- **Help** text rewritten around the buttons; it still mentions typing `Origen - Destino`.

### Commands

- `setMyCommands` (default and per chat) lists only `/start` ("Main menu"); the admin chat also
  gets `/fgv`. Chat menus set before this change are replaced at the user's next `/start` or
  language change; until then the old commands simply keep working.
- Every existing command (`/salida`, `/s`, `/lineas`, `/idioma`, `/ayuda`, `/privacidad`,
  `/cancelar` and translations) keeps working as a hidden alias. New hidden alias `/favoritos`
  (`/preferits`, `/favorites`).
- BotFather: no change needed (the menu button keeps showing the command list, now just `/start`).

## Delivery

Two PRs to `dev`, the second stacked on the first:

1. **PR B — favourites** (`feature/favorite-journeys`): domain + use cases, migration + repository,
   ⭐ button on results, favourites screen (`/favoritos` alias), recents, privacy notice and
   `docs/privacy.md`.
2. **PR C — buttons-first** (`feature/telegram-main-menu`): reply keyboard, Buscar / Ajustes
   screens, inline cancel, command menu reduced to `/start`, help rewrite.

Agents: `domain-expert` (domain + use cases) → `adapters` (migration, repository, container,
Telegram) → `test-engineer` (component/E2E coverage, `/verify`).

## Favourites v2 (agreed 2026-12-14)

After #60–#62 were tried on the dev bot.

| Topic             | Decision                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------ |
| Edit favourites   | **Submenu per journey**: in ✏️ Editar, tapping a journey opens ✏️ Renombrar · ⬆️ Subir · ✖️ Quitar · ↩️ Volver. Rows stay full width. |
| Names             | Optional free name (1–30 chars, e.g. "Casa → Trabajo"), typed after ✏️ Renombrar; shown instead of the station names in lists and Buscar. Empty name not allowed; renaming again replaces it. |
| Return journey    | **🔁 Vuelta button under every result**: searches destination → origin in a new message (search mode `return`). |
| Suggest saving    | On the **3rd search** of a journey that is not a favourite, one line in the result: "💡 Lo buscas a menudo: pulsa ⭐ Guardar para tenerlo a un toque". **Once per journey**, any user. |
| Lighter lookup    | Result rendering no longer loads every favourite with station names. |

### Domain

- Favourites carry an optional `FavoriteName` VO (trimmed, 1–30 chars). `SavedJourneys.rename(journey, name)`, `moveUp(journey)` (no-op at the top), typed outcomes, no events (not business-relevant yet).
- Recents carry `searchCount` and `suggested`. `remember(journey)` increments the count (it survives while the journey stays in the last 5; dropping out resets it) and returns whether to suggest: count ≥ 3, not a favourite, not suggested before → marks `suggested`.
- `RememberJourney` becomes `RecordJourneySearch`: loads the aggregate once, remembers, saves, returns `{ isFavorite, suggestFavorite }`. Awaited before the result is sent (one read + one write); on failure the result is sent without them.
- New query `IsFavoriteJourney` (repository only, no station lookups) for refresh and live retry.
- `ListSavedJourneys` views gain `name`.

### Persistence

Migration on `saved_journeys`: `name text NULL`, `search_count integer NOT NULL DEFAULT 0`, `suggested boolean NOT NULL DEFAULT false`. Covered by the existing cascade and privacy notice (the notice gets "names you give them").

### Telegram

- Result keyboard: `[🔄 Actualizar] [🔁 Vuelta]` / `[⭐ Guardar]` (or `✅ Guardado`). Callback `rv|<o>|<d>`.
- Edit list: `fvl|e` shows one full-width row per favourite → `fve|<o>|<d>` opens its submenu (header: name + "Origin → Destination"): `fvn|…` rename (asks for the name with inline ✖️ Cancelar; conversation state `awaiting_favorite_name`; a menu button cancels it), `fvu|…` move up (re-renders the edit list), `fvl|r|…` remove, `fvl|e` back.
- Suggestion line appended to the result text only for user searches (not refresh / auto-refresh).

## Favourite stations (2026-12-26)

- `FavoriteStations` aggregate (one per user, ordered, max 6, separate from the 6 journeys), table `favorite_stations`. No custom names, reordering or events.
- Station board: `[🔄 Actualizar]` / `[⭐ Guardar]` (or `✅ Guardado`), callbacks `fs|s|<id>` / `fs|r|<id>`.
- `🔎 Estación` offers them as buttons that open the board in place (`sb|o|<id>`).
- `⭐ Favoritos` lists them after the journeys; `sg|<id>` answers in a new message. In edit mode a tap removes the station (`fs|l|<id>`).

## Later

- Line → station picker.
- Dropped (2026-12-17): nearest station from a shared location. Replaced by the station board: menu `🔎 Estación` (next departures of a station, soonest first, one row per train) and `🔎 Buscar` renamed `🧭 Trayecto`.
