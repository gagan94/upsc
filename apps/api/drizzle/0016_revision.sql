CREATE SCHEMA "revision";
--> statement-breakpoint
CREATE TABLE "revision"."card_schedule" (
	"card_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"interval_days" real DEFAULT 0 NOT NULL,
	"ease" real DEFAULT 2.5 NOT NULL,
	"reps" integer DEFAULT 0 NOT NULL,
	"lapses" integer DEFAULT 0 NOT NULL,
	"last_reviewed_at" timestamp with time zone,
	"scheduler_version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revision"."cards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"front" text NOT NULL,
	"back" text NOT NULL,
	"source_type" text,
	"source_ref" jsonb,
	"source_key" text,
	"source_snapshot" jsonb,
	"subject_node_id" uuid,
	"topic_node_id" uuid,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_by" text DEFAULT 'user' NOT NULL,
	"state" text DEFAULT 'new' NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "revision"."review_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"card_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"client_seq" integer,
	"rated_at" timestamp with time zone NOT NULL,
	"rating" text NOT NULL,
	"time_ms" integer,
	"prev_state" text NOT NULL,
	"next_state" text NOT NULL,
	"prev_schedule" jsonb NOT NULL,
	"next_due_at" timestamp with time zone NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "review_logs_session_card_seq_uq" UNIQUE("session_id","card_id","client_seq")
);
--> statement-breakpoint
CREATE TABLE "revision"."revision_prefs" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"daily_review_limit" integer DEFAULT 30 NOT NULL,
	"new_limit" integer DEFAULT 10 NOT NULL,
	"reminder_time" time
);
--> statement-breakpoint
CREATE TABLE "revision"."revision_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paused_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "revision"."session_cards" (
	"session_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"answered_at" timestamp with time zone,
	"rating" text,
	CONSTRAINT "session_cards_session_id_card_id_pk" PRIMARY KEY("session_id","card_id")
);
--> statement-breakpoint
ALTER TABLE "revision"."card_schedule" ADD CONSTRAINT "card_schedule_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "revision"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."card_schedule" ADD CONSTRAINT "card_schedule_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."cards" ADD CONSTRAINT "cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."cards" ADD CONSTRAINT "cards_subject_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("subject_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."cards" ADD CONSTRAINT "cards_topic_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("topic_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."review_logs" ADD CONSTRAINT "review_logs_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "revision"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."review_logs" ADD CONSTRAINT "review_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."review_logs" ADD CONSTRAINT "review_logs_session_id_revision_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "revision"."revision_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."revision_prefs" ADD CONSTRAINT "revision_prefs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."revision_sessions" ADD CONSTRAINT "revision_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."session_cards" ADD CONSTRAINT "session_cards_session_id_revision_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "revision"."revision_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision"."session_cards" ADD CONSTRAINT "session_cards_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "revision"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_schedule_user_due_idx" ON "revision"."card_schedule" USING btree ("user_id","due_at");--> statement-breakpoint
CREATE INDEX "cards_user_state_idx" ON "revision"."cards" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "cards_user_subject_idx" ON "revision"."cards" USING btree ("user_id","subject_node_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cards_user_source_key_uq" ON "revision"."cards" USING btree ("user_id","source_key") WHERE "revision"."cards"."source_key" is not null and "revision"."cards"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "review_logs_user_rated_idx" ON "revision"."review_logs" USING btree ("user_id","rated_at");--> statement-breakpoint
CREATE INDEX "review_logs_card_idx" ON "revision"."review_logs" USING btree ("card_id","rated_at");--> statement-breakpoint
CREATE INDEX "revision_sessions_user_idx" ON "revision"."revision_sessions" USING btree ("user_id","status");