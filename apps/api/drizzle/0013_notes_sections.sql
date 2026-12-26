CREATE TABLE "notes"."note_sections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"note_id" uuid NOT NULL,
	"title" text DEFAULT 'Section 1' NOT NULL,
	"position" integer NOT NULL,
	"body_doc" jsonb NOT NULL,
	"body_text" text DEFAULT '' NOT NULL,
	"syllabus_node_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "notes"."note_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"note_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"anchor" jsonb NOT NULL,
	"quote" text NOT NULL,
	"quote_hash" text NOT NULL,
	"source_text_hash" text NOT NULL,
	"lesson_title" text NOT NULL,
	"module_id" uuid,
	"module_title" text,
	"subject_node_id" uuid,
	"subject_title" text,
	"topic_node_id" uuid,
	"topic_title" text,
	"lesson_section_index" integer,
	"lesson_section_heading" text,
	"status" text DEFAULT 'ok' NOT NULL,
	"previous" jsonb,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone,
	CONSTRAINT "note_sources_section_quote_uq" UNIQUE("section_id","source_id","quote_hash")
);
--> statement-breakpoint
CREATE TABLE "notes"."search_units" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"note_id" uuid NOT NULL,
	"section_id" uuid,
	"source_id" uuid,
	"unit_kind" text NOT NULL,
	"text" text NOT NULL,
	"subject_node_id" uuid,
	"topic_node_id" uuid,
	"lesson_activity_id" uuid,
	"lesson_section_heading" text,
	"lesson_section_index" integer,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notes"."notes" ALTER COLUMN "body_doc" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notes"."notes" ADD COLUMN "section_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "notes"."notes" ADD COLUMN "source_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notes"."notes" ADD COLUMN "preview" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "notes"."note_sections" ADD CONSTRAINT "note_sections_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "notes"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sections" ADD CONSTRAINT "note_sections_syllabus_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("syllabus_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "notes"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_section_id_note_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "notes"."note_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_subject_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("subject_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."note_sources" ADD CONSTRAINT "note_sources_topic_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("topic_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "notes"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_section_id_note_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "notes"."note_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_source_id_note_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "notes"."note_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_subject_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("subject_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes"."search_units" ADD CONSTRAINT "search_units_topic_node_id_syllabus_nodes_id_fk" FOREIGN KEY ("topic_node_id") REFERENCES "catalog"."syllabus_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_sections_note_pos_idx" ON "notes"."note_sections" USING btree ("note_id","position");--> statement-breakpoint
CREATE INDEX "note_sections_deleted_idx" ON "notes"."note_sections" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "note_sources_note_idx" ON "notes"."note_sources" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "note_sources_section_idx" ON "notes"."note_sources" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "search_units_user_note_idx" ON "notes"."search_units" USING btree ("user_id","note_id");--> statement-breakpoint
CREATE INDEX "search_units_section_idx" ON "notes"."search_units" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "search_units_simple_idx" ON "notes"."search_units" USING gin (to_tsvector('simple', "text"));--> statement-breakpoint
CREATE INDEX "search_units_english_idx" ON "notes"."search_units" USING gin (to_tsvector('english', "text"));