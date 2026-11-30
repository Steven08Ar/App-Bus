CREATE TABLE "boardings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_event_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"bus_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"passenger_user_id" uuid,
	"operator_user_id" uuid,
	"stop_id" uuid,
	"qr_jti" uuid NOT NULL,
	"qr_kid" varchar(32) NOT NULL,
	"was_offline" boolean DEFAULT false NOT NULL,
	"scanned_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_bus_id_buses_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."buses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_passenger_user_id_users_id_fk" FOREIGN KEY ("passenger_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_operator_user_id_users_id_fk" FOREIGN KEY ("operator_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boardings" ADD CONSTRAINT "boardings_qr_kid_qr_signing_keys_kid_fk" FOREIGN KEY ("qr_kid") REFERENCES "public"."qr_signing_keys"("kid") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "boardings_client_event_uidx" ON "boardings" USING btree ("client_event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "boardings_qr_jti_uidx" ON "boardings" USING btree ("qr_jti");--> statement-breakpoint
CREATE UNIQUE INDEX "boardings_trip_passenger_uidx" ON "boardings" USING btree ("trip_id","passenger_user_id") WHERE "boardings"."passenger_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "boardings_passenger_scanned_idx" ON "boardings" USING btree ("passenger_user_id","scanned_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "boardings_trip_scanned_idx" ON "boardings" USING btree ("trip_id","scanned_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "boardings_scanned_at_idx" ON "boardings" USING btree ("scanned_at");