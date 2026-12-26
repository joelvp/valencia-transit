import {
  pgTable,
  text,
  real,
  boolean,
  date,
  integer,
  primaryKey,
  foreignKey,
  serial,
  timestamp,
  jsonb,
  uuid,
  index,
} from "drizzle-orm/pg-core";

// Every `feed_id` column below holds the network id (`metrovalencia`): the physical name predates
// networks. `id` columns hold the network's own code; the domain ids are `<feed_id>:<id>`.

// Stations and Bus Stops (generalized as 'stations' to match domain aggregate)
export const stations = pgTable(
  "stations",
  {
    id: text("id").notNull(), // GTFS stop_id
    feedId: text("feed_id").notNull(), // 'metrovalencia', 'emt'
    name: text("name").notNull(), // GTFS stop_name
    latitude: real("latitude").notNull(), // GTFS stop_lat
    longitude: real("longitude").notNull(), // GTFS stop_lon
    transportTypes: text("transport_types").array(), // nullable — populated by post-process after import
  },
  (t) => ({
    pk: primaryKey({ columns: [t.id, t.feedId] }),
  }),
);

// Lines (commercial line the traveler sees — keyed by route_short_name)
export const lines = pgTable(
  "lines",
  {
    id: text("id").notNull(), // route_short_name ("4", "1")
    feedId: text("feed_id").notNull(),
    name: text("name").notNull(), // "Línia 4"
    color: text("color"), // hardcoded hex, no #
    transportType: text("transport_type").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.id, t.feedId] }),
  }),
);

// Junction table: which lines stop at which stations (ordered)
export const lineStations = pgTable(
  "line_stations",
  {
    lineId: text("line_id").notNull(),
    stationId: text("station_id").notNull(),
    feedId: text("feed_id").notNull(),
    sequence: integer("sequence").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.lineId, t.stationId, t.feedId] }),
    lineFk: foreignKey({
      columns: [t.lineId, t.feedId],
      foreignColumns: [lines.id, lines.feedId],
    }).onDelete("cascade"),
    stationFk: foreignKey({
      columns: [t.stationId, t.feedId],
      foreignColumns: [stations.id, stations.feedId],
    }).onDelete("cascade"),
  }),
);

// Routes (operational unit — one per GTFS route_id)
export const routes = pgTable(
  "routes",
  {
    id: text("id").notNull(), // GTFS route_id ("V4-114-98")
    feedId: text("feed_id").notNull(),
    transportType: text("transport_type").notNull(),
    lineId: text("line_id"), // route_short_name → FK to lines
  },
  (t) => ({
    pk: primaryKey({ columns: [t.id, t.feedId] }),
    lineFk: foreignKey({
      columns: [t.lineId, t.feedId],
      foreignColumns: [lines.id, lines.feedId],
    }).onDelete("set null"),
  }),
);

// Junction table: which stations belong to which route (unordered)
export const routeStations = pgTable(
  "route_stations",
  {
    routeId: text("route_id").notNull(),
    stationId: text("station_id").notNull(),
    feedId: text("feed_id").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.routeId, t.stationId, t.feedId] }),
    routeFk: foreignKey({
      columns: [t.routeId, t.feedId],
      foreignColumns: [routes.id, routes.feedId],
    }).onDelete("cascade"),
    stationFk: foreignKey({
      columns: [t.stationId, t.feedId],
      foreignColumns: [stations.id, stations.feedId],
    }).onDelete("cascade"),
  }),
);

// Schedules (Services in GTFS calendar.txt)
export const schedules = pgTable(
  "schedules",
  {
    id: text("id").notNull(), // GTFS service_id
    feedId: text("feed_id").notNull(),
    monday: boolean("monday").notNull(),
    tuesday: boolean("tuesday").notNull(),
    wednesday: boolean("wednesday").notNull(),
    thursday: boolean("thursday").notNull(),
    friday: boolean("friday").notNull(),
    saturday: boolean("saturday").notNull(),
    sunday: boolean("sunday").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.id, t.feedId] }),
  }),
);

// Schedule Exceptions (calendar_dates.txt)
export const scheduleExceptions = pgTable(
  "schedule_exceptions",
  {
    scheduleId: text("schedule_id").notNull(),
    feedId: text("feed_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    isActive: boolean("is_active").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.scheduleId, t.date, t.feedId] }),
    scheduleFk: foreignKey({
      columns: [t.scheduleId, t.feedId],
      foreignColumns: [schedules.id, schedules.feedId],
    }).onDelete("cascade"),
  }),
);

// Trips (trips.txt) — reference route_id, not line_id
export const trips = pgTable(
  "trips",
  {
    id: text("id").notNull(), // GTFS trip_id
    feedId: text("feed_id").notNull(),
    routeId: text("route_id").notNull(),
    scheduleId: text("schedule_id").notNull(),
    headsign: text("headsign"), // GTFS trip_headsign
  },
  (t) => ({
    pk: primaryKey({ columns: [t.id, t.feedId] }),
    routeFk: foreignKey({
      columns: [t.routeId, t.feedId],
      foreignColumns: [routes.id, routes.feedId],
    }).onDelete("cascade"),
    scheduleFk: foreignKey({
      columns: [t.scheduleId, t.feedId],
      foreignColumns: [schedules.id, schedules.feedId],
    }).onDelete("cascade"),
    scheduleIdIdx: index("idx_trips_schedule_id").on(t.scheduleId),
  }),
);

// Passing Times (stop_times.txt)
export const passingTimes = pgTable(
  "passing_times",
  {
    tripId: text("trip_id").notNull(),
    stationId: text("station_id").notNull(),
    feedId: text("feed_id").notNull(),
    arrivalTime: text("arrival_time").notNull(), // GTFS arrival_time (HH:MM:SS, hours can exceed 23)
    departureTime: text("departure_time").notNull(), // GTFS departure_time (HH:MM:SS, hours can exceed 23)
    sequence: integer("sequence").notNull(), // GTFS stop_sequence
  },
  (t) => ({
    pk: primaryKey({ columns: [t.tripId, t.stationId, t.sequence, t.feedId] }),
    tripFk: foreignKey({
      columns: [t.tripId, t.feedId],
      foreignColumns: [trips.id, trips.feedId],
    }).onDelete("cascade"),
    stationFk: foreignKey({
      columns: [t.stationId, t.feedId],
      foreignColumns: [stations.id, stations.feedId],
    }).onDelete("cascade"),
    stationDepartureIdx: index("idx_passing_times_station_departure").on(t.stationId, t.departureTime),
    tripIdIdx: index("idx_passing_times_trip_id").on(t.tripId),
  }),
);

// Maps our station_id -> FGV's own estacion_id. Scoped to FGV only, not a shared `provider` column.
// No FK to stations on purpose: GTFS re-imports delete stations, a cascade would wipe this mapping.
export const fgvStationIds = pgTable(
  "fgv_station_ids",
  {
    stationId: text("station_id").notNull(),
    feedId: text("feed_id").notNull(),
    fgvStationId: integer("fgv_station_id").notNull(), // FGV's estacion_id_FGV
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.stationId, t.feedId] }),
  }),
);

// Imported timetable versions: the automatic update compares the published file against the latest
export const timetableVersions = pgTable(
  "timetable_versions",
  {
    id: serial("id").primaryKey(),
    feedId: text("feed_id").notNull(),
    checksum: text("checksum").notNull(), // SHA-256 of the source file
    validFrom: date("valid_from", { mode: "string" }).notNull(),
    validTo: date("valid_to", { mode: "string" }).notNull(),
    stations: integer("stations").notNull(),
    routes: integer("routes").notNull(),
    trips: integer("trips").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    feedImportedIdx: index("idx_timetable_versions_feed_imported").on(t.feedId, t.importedAt),
  }),
);

// Users: provider-agnostic user records
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  language: text("language").default("es"),
  firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
});

// User identities: maps external provider IDs to internal user UUIDs
export const userIdentities = pgTable(
  "user_identities",
  {
    id: uuid("id").notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // 'telegram', 'web'
    providerId: text("provider_id").notNull(), // chatId as string for telegram
  },
  (t) => ({
    providerUnique: primaryKey({ columns: [t.provider, t.providerId] }),
  }),
);

// Append-only log of application (system) events
export const systemEvents = pgTable("system_events", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(),
  occurredOn: timestamp("occurred_on").notNull(),
  body: jsonb("body").notNull(),
  subjectId: text("subject_id"),
  subjectType: text("subject_type"),
  traceId: text("trace_id"),
});

export const analyticsEvents = pgTable("analytics_events", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(),
  occurredOn: timestamp("occurred_on").notNull(),
  body: jsonb("body").notNull(),
  userId: text("user_id"),
  traceId: text("trace_id"),
});

// Favourite and recent journeys per user. No FK to stations: the GTFS import truncates them.
export const savedJourneys = pgTable(
  "saved_journeys",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // 'favorite', 'recent'
    originStationId: text("origin_station_id").notNull(),
    destinationStationId: text("destination_station_id").notNull(),
    position: integer("position").notNull(),
    name: text("name"),
    searchCount: integer("search_count").notNull().default(0),
    suggested: boolean("suggested").notNull().default(false),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.userId, t.kind, t.originStationId, t.destinationStationId],
    }),
  }),
);

export const favoriteStations = pgTable(
  "favorite_stations",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stationId: text("station_id").notNull(),
    position: integer("position").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.stationId] }) }),
);
