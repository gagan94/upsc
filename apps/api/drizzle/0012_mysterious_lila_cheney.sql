CREATE SCHEMA "affairs";
--> statement-breakpoint
CREATE TABLE "notes"."note_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"note_id" uuid NOT NULL,
	"source_type" text DEFAULT 'article' NOT NULL,
	"source_id" uuid NOT NULL,
	"anchor" jsonb,
	"anchor_hash" text NOT NULL,
	"quote" text,
	"snapshot" jsonb NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	CONSTRAINT "note_sources_uq" UNIQUE("note_id","source_id","anchor_hash")
);
--> statement-breakpoint
CREATE TABLE "affairs"."article_analysis" (
	"article_id" uuid PRIMARY KEY NOT NULL,
	"prelims_points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"mains_angles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"overview" text DEFAULT '' NOT NULL,
	"origin" text DEFAULT 'producer' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "affairs"."article_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "affairs"."article_syllabus_map" (
	"article_id" uuid NOT NULL,
	"syllabus_node_id" uuid NOT NULL,
	"exam_use" text NOT NULL,
	"confidence" real NOT NULL,
	"origin" text NOT NULL,
	CONSTRAINT "article_syllabus_map_article_id_syllabus_node_id_pk" PRIMARY KEY("article_id","syllabus_node_id")
);
--> statement-breakpoint
CREATE TABLE "affairs"."articles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_article_id" text NOT NULL,
	"url" text,
	"title" text NOT NULL,
	"author" text,
	"published_at" timestamp with time zone NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"body_blocks" jsonb,
	"body_text" text,
	"summary" text DEFAULT '' NOT NULL,
	"brief" text DEFAULT '' NOT NULL,
	"gs_papers" text[] DEFAULT '{}'::text[] NOT NULL,
	"subject_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"exam_use" text[] DEFAULT '{}'::text[] NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"read_minutes" integer DEFAULT 1 NOT NULL,
	"redistribution_allowed" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"retract_reason" text,
	"retracted_at" timestamp with time zone,
	"verification_status" text DEFAULT 'pending' NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "articles_source_uq" UNIQUE("source","source_article_id")
);
--> statement-breakpoint
CREATE TABLE "affairs"."digest_items" (
	"digest_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"group_key" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "digest_items_digest_id_article_id_pk" PRIMARY KEY("digest_id","article_id")
);
--> statement-breakpoint
CREATE TABLE "affairs"."digests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'weekly' NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"published_at" timestamp with time zone,
	"editor_id" uuid,
	CONSTRAINT "digests_kind_period_uq" UNIQUE("kind","period_start")
);
--> statement-breakpoint
CREATE TABLE "affairs"."ingest_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload_hash" text NOT NULL,
	"result" text NOT NULL,
	"article_id" uuid,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "affairs"."user_article_state" (
	"user_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"read_at" timestamp with time zone,
	"bookmarked_at" timestamp with time zone,
	"last_position" real,
	"highlights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_article_state_user_id_article_id_pk" PRIMARY KEY("user_id","article_id")
);
--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "notes"."notes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."article_analysis" ADD CONSTRAINT "article_analysis_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "affairs"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."article_reports" ADD CONSTRAINT "article_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."article_reports" ADD CONSTRAINT "article_reports_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "affairs"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."article_syllabus_map" ADD CONSTRAINT "article_syllabus_map_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "affairs"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."article_syllabus_map" ADD CONSTRAINT "article_syllabus_map_syllabus_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("syllabus_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."digest_items" ADD CONSTRAINT "digest_items_digest_id_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "affairs"."digests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."digest_items" ADD CONSTRAINT "digest_items_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "affairs"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."digests" ADD CONSTRAINT "digests_editor_id_users_id_fk" FOREIGN KEY ("editor_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."user_article_state" ADD CONSTRAINT "user_article_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affairs"."user_article_state" ADD CONSTRAINT "user_article_state_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "affairs"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_sources_source_idx" ON "notes"."note_sources" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "articles_published_idx" ON "affairs"."articles" USING btree ("published_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "articles_gs_idx" ON "affairs"."articles" USING gin ("gs_papers");--> statement-breakpoint
CREATE INDEX "articles_subjects_idx" ON "affairs"."articles" USING gin ("subject_ids");--> statement-breakpoint
CREATE INDEX "articles_fts_idx" ON "affairs"."articles" USING gin (to_tsvector('english', "title" || ' ' || "summary" || ' ' || coalesce("body_text", '')));--> statement-breakpoint
CREATE INDEX "ingest_log_received_idx" ON "affairs"."ingest_log" USING btree ("received_at" DESC NULLS LAST);