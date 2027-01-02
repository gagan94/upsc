CREATE SCHEMA "learn";
--> statement-breakpoint
CREATE TABLE "learn"."lesson_progress" (
	"user_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"sections_seen" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"progress_pct" integer DEFAULT 0 NOT NULL,
	"last_section" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_progress_user_id_activity_id_pk" PRIMARY KEY("user_id","activity_id")
);
--> statement-breakpoint
ALTER TABLE "learn"."lesson_progress" ADD CONSTRAINT "lesson_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn"."lesson_progress" ADD CONSTRAINT "lesson_progress_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "catalog"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lesson_progress_recent_idx" ON "learn"."lesson_progress" USING btree ("user_id","status","updated_at");