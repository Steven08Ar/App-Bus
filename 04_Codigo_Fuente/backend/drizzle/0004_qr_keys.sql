CREATE TABLE "qr_signing_keys" (
	"kid" varchar(32) PRIMARY KEY NOT NULL,
	"algorithm" varchar(16) DEFAULT 'Ed25519' NOT NULL,
	"public_key_pem" text NOT NULL,
	"public_key_raw_b64url" varchar(64) NOT NULL,
	"private_key_encrypted" text,
	"status" varchar(16) DEFAULT 'ACTIVE' NOT NULL,
	"activated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verify_until" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qr_signing_keys_algorithm_chk" CHECK ("qr_signing_keys"."algorithm" = 'Ed25519'),
	CONSTRAINT "qr_signing_keys_status_chk" CHECK ("qr_signing_keys"."status" IN ('ACTIVE', 'VERIFY_ONLY', 'REVOKED')),
	CONSTRAINT "qr_signing_keys_private_only_active_chk" CHECK (("qr_signing_keys"."status" = 'ACTIVE' AND "qr_signing_keys"."private_key_encrypted" IS NOT NULL) OR ("qr_signing_keys"."status" IN ('VERIFY_ONLY', 'REVOKED') AND "qr_signing_keys"."private_key_encrypted" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "qr_signing_keys_single_active_uidx" ON "qr_signing_keys" USING btree ((1)) WHERE "qr_signing_keys"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "qr_signing_keys_status_idx" ON "qr_signing_keys" USING btree ("status");