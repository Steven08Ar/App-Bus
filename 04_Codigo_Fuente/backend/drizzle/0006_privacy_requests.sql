CREATE TABLE "privacy_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"subject_ref_hash" varchar(64) NOT NULL,
	"request_type" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'COMPLETADA' NOT NULL,
	"reason" varchar(300),
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"summary" text,
	CONSTRAINT "privacy_requests_type_chk" CHECK ("privacy_requests"."request_type" IN ('EXPORT', 'DELETE')),
	CONSTRAINT "privacy_requests_status_chk" CHECK ("privacy_requests"."status" IN ('PENDIENTE', 'COMPLETADA', 'RECHAZADA')),
	CONSTRAINT "privacy_requests_reason_redacted_chk" CHECK ("privacy_requests"."status" <> 'COMPLETADA' OR "privacy_requests"."reason" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "privacy_requests_completed_at_idx" ON "privacy_requests" USING btree ("completed_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_user_idx" ON "privacy_requests" USING btree ("user_id");