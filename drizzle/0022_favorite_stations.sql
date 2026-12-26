CREATE TABLE "favorite_stations" (
	"user_id" uuid NOT NULL,
	"station_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "favorite_stations_user_id_station_id_pk" PRIMARY KEY("user_id","station_id")
);
--> statement-breakpoint
ALTER TABLE "favorite_stations" ADD CONSTRAINT "favorite_stations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;