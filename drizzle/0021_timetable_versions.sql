CREATE TABLE "timetable_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"feed_id" text NOT NULL,
	"checksum" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date NOT NULL,
	"stations" integer NOT NULL,
	"routes" integer NOT NULL,
	"trips" integer NOT NULL,
	"imported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
DROP TABLE "dataset_versions" CASCADE;--> statement-breakpoint
CREATE INDEX "idx_timetable_versions_feed_imported" ON "timetable_versions" USING btree ("feed_id","imported_at");