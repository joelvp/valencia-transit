DELETE FROM "domain_events" WHERE "aggregate_type" = 'user';--> statement-breakpoint
UPDATE "domain_events" SET "type" = 'transit_data.imported' WHERE "type" = 'dataset.imported';--> statement-breakpoint
ALTER TABLE "domain_events" RENAME TO "system_events";--> statement-breakpoint
ALTER TABLE "system_events" RENAME COLUMN "aggregate_id" TO "subject_id";--> statement-breakpoint
ALTER TABLE "system_events" RENAME COLUMN "aggregate_type" TO "subject_type";