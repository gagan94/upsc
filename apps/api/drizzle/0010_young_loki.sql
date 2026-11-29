CREATE SCHEMA "mentorship";
--> statement-breakpoint
CREATE TABLE "mentorship"."availability_blocks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mentor_id" uuid NOT NULL,
	"block_date" date NOT NULL,
	CONSTRAINT "availability_blocks_mentor_date_uq" UNIQUE("mentor_id","block_date")
);
--> statement-breakpoint
CREATE TABLE "mentorship"."availability_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mentor_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	CONSTRAINT "availability_rules_weekday_chk" CHECK ("mentorship"."availability_rules"."weekday" >= 0 and "mentorship"."availability_rules"."weekday" <= 6),
	CONSTRAINT "availability_rules_window_chk" CHECK ("mentorship"."availability_rules"."start_minute" >= 0 and "mentorship"."availability_rules"."start_minute" < "mentorship"."availability_rules"."end_minute" and "mentorship"."availability_rules"."end_minute" <= 1440)
);
--> statement-breakpoint
CREATE TABLE "mentorship"."bookings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"mentor_id" uuid NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"goal" text NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_mentor_start_uq" UNIQUE("mentor_id","start_at")
);
--> statement-breakpoint
CREATE TABLE "mentorship"."feedback_task_adds" (
	"booking_id" uuid NOT NULL,
	"suggestion_id" text NOT NULL,
	"task_id" uuid NOT NULL,
	CONSTRAINT "feedback_task_adds_booking_id_suggestion_id_pk" PRIMARY KEY("booking_id","suggestion_id")
);
--> statement-breakpoint
CREATE TABLE "mentorship"."mentor_applications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"review_notes" text,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mentorship"."mentor_feedback" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"went_well" text NOT NULL,
	"improve" text NOT NULL,
	"next_action" text NOT NULL,
	"tasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mentorship"."mentor_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"headline" text NOT NULL,
	"bio" text NOT NULL,
	"expertise_tags" text[] NOT NULL,
	"languages" text[] NOT NULL,
	"session_minutes" integer DEFAULT 30 NOT NULL,
	"meeting_link" text,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"accepts_new" boolean DEFAULT true NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"approved_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mentorship"."mentor_reviews" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"mentor_id" uuid NOT NULL,
	"stars" integer NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"removed_by" uuid,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mentor_reviews_stars_chk" CHECK ("mentorship"."mentor_reviews"."stars" >= 1 and "mentorship"."mentor_reviews"."stars" <= 5)
);
--> statement-breakpoint
ALTER TABLE "mentorship"."availability_blocks" ADD CONSTRAINT "availability_blocks_mentor_id_mentor_profiles_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "mentorship"."mentor_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."availability_rules" ADD CONSTRAINT "availability_rules_mentor_id_mentor_profiles_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "mentorship"."mentor_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."bookings" ADD CONSTRAINT "bookings_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."bookings" ADD CONSTRAINT "bookings_mentor_id_mentor_profiles_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "mentorship"."mentor_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."feedback_task_adds" ADD CONSTRAINT "feedback_task_adds_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "mentorship"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."feedback_task_adds" ADD CONSTRAINT "feedback_task_adds_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "planner"."tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_applications" ADD CONSTRAINT "mentor_applications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_applications" ADD CONSTRAINT "mentor_applications_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_feedback" ADD CONSTRAINT "mentor_feedback_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "mentorship"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_profiles" ADD CONSTRAINT "mentor_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_reviews" ADD CONSTRAINT "mentor_reviews_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "mentorship"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_reviews" ADD CONSTRAINT "mentor_reviews_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_reviews" ADD CONSTRAINT "mentor_reviews_mentor_id_mentor_profiles_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "mentorship"."mentor_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentorship"."mentor_reviews" ADD CONSTRAINT "mentor_reviews_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_rules_mentor_idx" ON "mentorship"."availability_rules" USING btree ("mentor_id");--> statement-breakpoint
CREATE INDEX "bookings_student_start_idx" ON "mentorship"."bookings" USING btree ("student_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mentor_applications_open_user_idx" ON "mentorship"."mentor_applications" USING btree ("user_id") WHERE status in ('draft','submitted');--> statement-breakpoint
CREATE INDEX "mentor_reviews_mentor_idx" ON "mentorship"."mentor_reviews" USING btree ("mentor_id");