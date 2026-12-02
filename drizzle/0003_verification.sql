CREATE TYPE "public"."verification_status" AS ENUM('requested', 'assigned', 'submitted', 'approved', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "verification_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"passed" boolean NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "verification_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_photos_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "verification_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"assigned_verifier_id" uuid,
	"assigned_by" uuid,
	"status" "verification_status" DEFAULT 'requested' NOT NULL,
	"visited_at" timestamp with time zone,
	"visit_lat" text,
	"visit_lng" text,
	"visit_accuracy_m" integer,
	"notes" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"rejection_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "verification_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "verified_lat" text;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "verified_lng" text;--> statement-breakpoint
ALTER TABLE "verification_checks" ADD CONSTRAINT "verification_checks_task_id_verification_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."verification_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_photos" ADD CONSTRAINT "verification_photos_task_id_verification_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."verification_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_tasks" ADD CONSTRAINT "verification_tasks_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_tasks" ADD CONSTRAINT "verification_tasks_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_tasks" ADD CONSTRAINT "verification_tasks_assigned_verifier_id_users_id_fk" FOREIGN KEY ("assigned_verifier_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_tasks" ADD CONSTRAINT "verification_tasks_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_tasks" ADD CONSTRAINT "verification_tasks_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "verification_checks_task_item_uq" ON "verification_checks" USING btree ("task_id","item_key");--> statement-breakpoint
CREATE INDEX "verification_photos_task_idx" ON "verification_photos" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "verification_tasks_status_idx" ON "verification_tasks" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "verification_tasks_verifier_idx" ON "verification_tasks" USING btree ("assigned_verifier_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "verification_tasks_one_open_uq" ON "verification_tasks" USING btree ("listing_id") WHERE status in ('requested', 'assigned', 'submitted');