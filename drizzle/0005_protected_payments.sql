CREATE TYPE "public"."dispute_reason" AS ENUM('not_as_listed', 'no_keys', 'fake_landlord', 'other');--> statement-breakpoint
CREATE TYPE "public"."ledger_account" AS ENUM('provider_clearing', 'escrow_held', 'landlord_payable', 'platform_revenue', 'tenant_refunds');--> statement-breakpoint
CREATE TYPE "public"."payout_kind" AS ENUM('release', 'refund');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('pending', 'processing', 'complete', 'failed');--> statement-breakpoint
CREATE TYPE "public"."protected_resolution" AS ENUM('released', 'refunded', 'partial');--> statement-breakpoint
CREATE TYPE "public"."protected_status" AS ENUM('pending_payment', 'failed', 'held', 'disputed', 'settling', 'settled');--> statement-breakpoint
CREATE TYPE "public"."release_trigger" AS ENUM('move_in', 'auto', 'admin');--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"protected_payment_id" uuid NOT NULL,
	"opened_by" uuid NOT NULL,
	"reason" "dispute_reason" NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"protected_payment_id" uuid NOT NULL,
	"posting_id" uuid NOT NULL,
	"account" "ledger_account" NOT NULL,
	"amount" integer NOT NULL,
	"memo" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"protected_payment_id" uuid NOT NULL,
	"kind" "payout_kind" NOT NULL,
	"reference" uuid DEFAULT gen_random_uuid() NOT NULL,
	"recipient_phone" text NOT NULL,
	"amount" integer NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_reference" text,
	"status" "payout_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payouts_reference_unique" UNIQUE("reference"),
	CONSTRAINT "payouts_amount" CHECK ("payouts"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "protected_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" uuid DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"landlord_id" uuid NOT NULL,
	"covers" text NOT NULL,
	"rent_amount" integer NOT NULL,
	"fee_amount" integer NOT NULL,
	"total_amount" integer NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_reference" text,
	"idempotency_key" text NOT NULL,
	"payer_phone" text NOT NULL,
	"network" "mobile_network" DEFAULT 'unknown' NOT NULL,
	"payout_phone" text NOT NULL,
	"status" "protected_status" DEFAULT 'pending_payment' NOT NULL,
	"failure_reason" text,
	"held_at" timestamp with time zone,
	"release_due_at" timestamp with time zone,
	"release_trigger" "release_trigger",
	"resolution" "protected_resolution",
	"refund_amount" integer,
	"resolved_by" uuid,
	"resolution_note" text,
	"reminder_sent_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "protected_payments_reference_unique" UNIQUE("reference"),
	CONSTRAINT "protected_amounts" CHECK ("protected_payments"."total_amount" = "protected_payments"."rent_amount" + "protected_payments"."fee_amount" and "protected_payments"."rent_amount" > 0 and "protected_payments"."fee_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_name" text;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_protected_payment_id_protected_payments_id_fk" FOREIGN KEY ("protected_payment_id") REFERENCES "public"."protected_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_protected_payment_id_protected_payments_id_fk" FOREIGN KEY ("protected_payment_id") REFERENCES "public"."protected_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_protected_payment_id_protected_payments_id_fk" FOREIGN KEY ("protected_payment_id") REFERENCES "public"."protected_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protected_payments" ADD CONSTRAINT "protected_payments_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protected_payments" ADD CONSTRAINT "protected_payments_tenant_id_users_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protected_payments" ADD CONSTRAINT "protected_payments_landlord_id_users_id_fk" FOREIGN KEY ("landlord_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protected_payments" ADD CONSTRAINT "protected_payments_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "disputes_payment_uq" ON "disputes" USING btree ("protected_payment_id");--> statement-breakpoint
CREATE INDEX "ledger_payment_idx" ON "ledger_entries" USING btree ("protected_payment_id");--> statement-breakpoint
CREATE INDEX "ledger_account_idx" ON "ledger_entries" USING btree ("account");--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_one_per_kind_uq" ON "payouts" USING btree ("protected_payment_id","kind");--> statement-breakpoint
CREATE INDEX "payouts_status_idx" ON "payouts" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "protected_tenant_idem_uq" ON "protected_payments" USING btree ("tenant_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "protected_status_idx" ON "protected_payments" USING btree ("status","release_due_at");--> statement-breakpoint
CREATE INDEX "protected_landlord_idx" ON "protected_payments" USING btree ("landlord_id","created_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION ledger_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE OR DELETE ON "ledger_entries" FOR EACH ROW EXECUTE FUNCTION ledger_append_only();
