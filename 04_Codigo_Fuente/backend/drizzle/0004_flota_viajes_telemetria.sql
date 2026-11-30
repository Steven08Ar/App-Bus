CREATE TABLE "buses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"plate" varchar(20) NOT NULL,
	"capacity" integer DEFAULT 40 NOT NULL,
	"assigned_operator_user_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buses_capacity_check" CHECK ("buses"."capacity" > 0 AND "buses"."capacity" <= 200)
);
--> statement-breakpoint
CREATE TABLE "route_stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"route_id" uuid NOT NULL,
	"stop_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"line_fraction" double precision NOT NULL,
	"distance_from_start_m" double precision NOT NULL,
	"estimated_offset_sec" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_stops_sequence_check" CHECK ("route_stops"."sequence" >= 1),
	CONSTRAINT "route_stops_fraction_check" CHECK ("route_stops"."line_fraction" BETWEEN 0 AND 1),
	CONSTRAINT "route_stops_offset_check" CHECK ("route_stops"."estimated_offset_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"color_hex" varchar(7) DEFAULT '#0F766E' NOT NULL,
	"path_geom" geometry(LineString, 4326) NOT NULL,
	"length_meters" double precision NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_geometry_check" CHECK (ST_IsValid("routes"."path_geom") AND ST_NPoints("routes"."path_geom") >= 2 AND "routes"."length_meters" >= 10),
	CONSTRAINT "routes_color_check" CHECK ("routes"."color_hex" ~ '^#[0-9A-Fa-f]{6}$')
);
--> statement-breakpoint
CREATE TABLE "stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(120) NOT NULL,
	"address_hint" varchar(180),
	"location_geom" geometry(point) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bus_positions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"bus_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"client_point_id" uuid,
	"location_geom" geometry(point) NOT NULL,
	"snapped_geom" geometry(point) NOT NULL,
	"route_fraction" double precision NOT NULL,
	"off_route" boolean NOT NULL,
	"speed_mps" double precision,
	"heading_deg" double precision,
	"accuracy_meters" double precision,
	"source" varchar(16) DEFAULT 'PHONE' NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bus_positions_fraction_check" CHECK ("bus_positions"."route_fraction" BETWEEN 0 AND 1),
	CONSTRAINT "bus_positions_speed_check" CHECK ("bus_positions"."speed_mps" BETWEEN 0 AND 40),
	CONSTRAINT "bus_positions_heading_check" CHECK ("bus_positions"."heading_deg" BETWEEN 0 AND 360),
	CONSTRAINT "bus_positions_accuracy_check" CHECK ("bus_positions"."accuracy_meters" >= 0),
	CONSTRAINT "bus_positions_source_check" CHECK ("bus_positions"."source" IN ('PHONE', 'GPS_DEVICE'))
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bus_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"operator_user_id" uuid,
	"status" varchar(16) DEFAULT 'EN_CURSO' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"last_position_geom" geometry(point),
	"last_snapped_geom" geometry(point),
	"last_route_fraction" double precision,
	"last_speed_mps" double precision,
	"last_heading_deg" double precision,
	"last_position_at" timestamp with time zone,
	"last_off_route" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trips_status_check" CHECK ("trips"."status" IN ('EN_CURSO', 'FINALIZADO', 'CANCELADO')),
	CONSTRAINT "trips_end_check" CHECK (("trips"."status" = 'EN_CURSO') = ("trips"."ended_at" IS NULL)),
	CONSTRAINT "trips_fraction_check" CHECK ("trips"."last_route_fraction" BETWEEN 0 AND 1)
);
--> statement-breakpoint
ALTER TABLE "buses" ADD CONSTRAINT "buses_assigned_operator_user_id_users_id_fk" FOREIGN KEY ("assigned_operator_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_positions" ADD CONSTRAINT "bus_positions_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_positions" ADD CONSTRAINT "bus_positions_bus_id_buses_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."buses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_positions" ADD CONSTRAINT "bus_positions_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_bus_id_buses_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."buses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_operator_user_id_users_id_fk" FOREIGN KEY ("operator_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buses_code_uidx" ON "buses" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "buses_plate_uidx" ON "buses" USING btree ("plate");--> statement-breakpoint
CREATE INDEX "buses_operator_idx" ON "buses" USING btree ("assigned_operator_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "route_stops_route_seq_uidx" ON "route_stops" USING btree ("route_id","sequence");--> statement-breakpoint
CREATE INDEX "route_stops_route_stop_seq_idx" ON "route_stops" USING btree ("route_id","stop_id","sequence");--> statement-breakpoint
CREATE INDEX "route_stops_stop_idx" ON "route_stops" USING btree ("stop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_code_uidx" ON "routes" USING btree ("code");--> statement-breakpoint
CREATE INDEX "routes_path_gist_idx" ON "routes" USING gist ("path_geom");--> statement-breakpoint
CREATE INDEX "routes_active_idx" ON "routes" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "stops_code_uidx" ON "stops" USING btree ("code");--> statement-breakpoint
CREATE INDEX "stops_location_gist_idx" ON "stops" USING gist ("location_geom");--> statement-breakpoint
CREATE INDEX "stops_geography_gist_idx" ON "stops" USING gist (("location_geom"::geography));--> statement-breakpoint
CREATE INDEX "stops_active_idx" ON "stops" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "bus_positions_trip_recorded_uidx" ON "bus_positions" USING btree ("trip_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bus_positions_trip_client_point_uidx" ON "bus_positions" USING btree ("trip_id","client_point_id") WHERE "bus_positions"."client_point_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "bus_positions_location_gist_idx" ON "bus_positions" USING gist ("location_geom");--> statement-breakpoint
CREATE INDEX "bus_positions_received_at_idx" ON "bus_positions" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trips_active_bus_uidx" ON "trips" USING btree ("bus_id") WHERE "trips"."status" = 'EN_CURSO';--> statement-breakpoint
CREATE UNIQUE INDEX "trips_active_operator_uidx" ON "trips" USING btree ("operator_user_id") WHERE "trips"."status" = 'EN_CURSO' AND "trips"."operator_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trips_route_status_idx" ON "trips" USING btree ("route_id","status");--> statement-breakpoint
CREATE INDEX "trips_started_at_idx" ON "trips" USING btree ("started_at" DESC NULLS LAST);