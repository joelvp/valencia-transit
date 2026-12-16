import postgres from "postgres";

export function createSqlConnection(databaseUrl: string): postgres.Sql {
  // Postgres NOTICEs (e.g. "truncate cascades to table") are informational only.
  return postgres(databaseUrl, { onnotice: () => {} });
}
