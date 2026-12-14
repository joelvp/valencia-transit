ALTER TABLE "saved_journeys" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "saved_journeys" ADD COLUMN "search_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_journeys" ADD COLUMN "suggested" boolean DEFAULT false NOT NULL;