UPDATE "domain_events" SET "type" = 'transit_data.imported' WHERE "type" = 'dataset.imported';--> statement-breakpoint
UPDATE "domain_events" SET "type" = 'user.language_changed' WHERE "type" = 'language.changed';
