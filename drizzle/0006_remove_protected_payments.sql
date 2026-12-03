DROP TABLE "disputes" CASCADE;--> statement-breakpoint
DROP TABLE "ledger_entries" CASCADE;--> statement-breakpoint
DROP TABLE "payouts" CASCADE;--> statement-breakpoint
DROP TABLE "protected_payments" CASCADE;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "payout_phone";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "payout_name";--> statement-breakpoint
DROP TYPE "public"."dispute_reason";--> statement-breakpoint
DROP TYPE "public"."ledger_account";--> statement-breakpoint
DROP TYPE "public"."payout_kind";--> statement-breakpoint
DROP TYPE "public"."payout_status";--> statement-breakpoint
DROP TYPE "public"."protected_resolution";--> statement-breakpoint
DROP TYPE "public"."protected_status";--> statement-breakpoint
DROP TYPE "public"."release_trigger";--> statement-breakpoint
DROP FUNCTION IF EXISTS ledger_append_only();
