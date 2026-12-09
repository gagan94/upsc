ALTER TABLE "affairs"."articles" ADD COLUMN "verified_by" uuid;--> statement-breakpoint
ALTER TABLE "affairs"."articles" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "affairs"."articles" ADD CONSTRAINT "articles_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;