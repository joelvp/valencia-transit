CREATE TABLE "saved_journeys" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"origin_station_id" text NOT NULL,
	"destination_station_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "saved_journeys_user_id_kind_origin_station_id_destination_station_id_pk" PRIMARY KEY("user_id","kind","origin_station_id","destination_station_id")
);
--> statement-breakpoint
ALTER TABLE "saved_journeys" ADD CONSTRAINT "saved_journeys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;