CREATE TABLE "favorites" (
	"user_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_user_id_listing_id_pk" PRIMARY KEY("user_id","listing_id")
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "advance_months" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "deposit_months" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "agent_fee_months" integer;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "water" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "power" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "road" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "generator" boolean;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "gated" boolean;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "guard" boolean;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "taxi_minutes" integer;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "favorites_listing_idx" ON "favorites" USING btree ("listing_id");--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_terms_range" CHECK ("listings"."advance_months" between 0 and 24 and "listings"."deposit_months" between 0 and 12 and "listings"."agent_fee_months" between 0 and 3);--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_water_values" CHECK ("listings"."water" in ('running', 'borehole', 'tank'));--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_power_values" CHECK ("listings"."power" in ('own_prepaid', 'own_meter', 'shared'));--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_road_values" CHECK ("listings"."road" in ('paved', 'dirt', 'dirt_rainy'));