ALTER TYPE "public"."audience" ADD VALUE 'all';--> statement-breakpoint
ALTER TYPE "public"."product_kind" ADD VALUE 'listing_publish';--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "publish_paid_at" timestamp with time zone;--> statement-breakpoint
UPDATE "listings" SET "publish_paid_at" = coalesce("published_at", now()) WHERE "published_at" IS NOT NULL;
