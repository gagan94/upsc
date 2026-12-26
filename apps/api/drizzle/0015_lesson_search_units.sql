CREATE TABLE "catalog"."lesson_search_units" (
	"id" uuid PRIMARY KEY NOT NULL,
	"activity_id" uuid NOT NULL,
	"section_index" integer,
	"section_heading" text,
	"block_index" integer,
	"text" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog"."lesson_search_units" ADD CONSTRAINT "lesson_search_units_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "catalog"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lesson_units_activity_idx" ON "catalog"."lesson_search_units" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "lesson_units_simple_idx" ON "catalog"."lesson_search_units" USING gin (to_tsvector('simple', "text"));--> statement-breakpoint
CREATE INDEX "lesson_units_english_idx" ON "catalog"."lesson_search_units" USING gin (to_tsvector('english', "text"));