-- Data step for notes v2: give every existing note one section ("Notes") holding its old body, then index it.
-- Idempotent: it only touches notes that have no section yet, and rebuilds units only for notes it just converted.
-- The old notes.body_doc / body_text / kind columns are left in place (dropped by a later cleanup migration).
INSERT INTO "notes"."note_sections" ("id", "note_id", "title", "position", "body_doc", "body_text", "syllabus_node_id", "version", "created_at", "updated_at")
SELECT gen_random_uuid(), n."id", 'Notes', 0, n."body_doc", n."body_text", n."syllabus_node_id", 1, n."created_at", n."updated_at"
FROM "notes"."notes" n
WHERE n."body_doc" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "notes"."note_sections" s WHERE s."note_id" = n."id");
--> statement-breakpoint
UPDATE "notes"."notes" n
SET "section_count" = 1,
    "source_count" = 0,
    "preview" = left(regexp_replace(n."body_text", E'\\s+', ' ', 'g'), 140)
WHERE EXISTS (SELECT 1 FROM "notes"."note_sections" s WHERE s."note_id" = n."id")
  AND NOT EXISTS (SELECT 1 FROM "notes"."search_units" u WHERE u."note_id" = n."id");
--> statement-breakpoint
INSERT INTO "notes"."search_units" ("id", "user_id", "note_id", "section_id", "unit_kind", "text", "subject_node_id", "topic_node_id", "position")
SELECT gen_random_uuid(), n."user_id", n."id", NULL, 'note_title', n."title",
       (SELECT s."syllabus_node_id" FROM "catalog"."subjects" s JOIN "catalog"."syllabus_nodes" sn ON sn."id" = s."syllabus_node_id"
         WHERE t."path" = sn."path" OR t."path" LIKE sn."path" || '/%' ORDER BY length(sn."path") DESC LIMIT 1),
       n."syllabus_node_id", 0
FROM "notes"."notes" n
LEFT JOIN "catalog"."syllabus_nodes" t ON t."id" = n."syllabus_node_id"
WHERE EXISTS (SELECT 1 FROM "notes"."note_sections" s WHERE s."note_id" = n."id")
  AND NOT EXISTS (SELECT 1 FROM "notes"."search_units" u WHERE u."note_id" = n."id");
--> statement-breakpoint
INSERT INTO "notes"."search_units" ("id", "user_id", "note_id", "section_id", "unit_kind", "text", "subject_node_id", "topic_node_id", "position")
SELECT gen_random_uuid(), n."user_id", n."id", s."id", 'section_text', btrim(l."line"),
       (SELECT sb."syllabus_node_id" FROM "catalog"."subjects" sb JOIN "catalog"."syllabus_nodes" sn ON sn."id" = sb."syllabus_node_id"
         WHERE t."path" = sn."path" OR t."path" LIKE sn."path" || '/%' ORDER BY length(sn."path") DESC LIMIT 1),
       s."syllabus_node_id", l."ord"::int
FROM "notes"."note_sections" s
JOIN "notes"."notes" n ON n."id" = s."note_id"
LEFT JOIN "catalog"."syllabus_nodes" t ON t."id" = s."syllabus_node_id"
CROSS JOIN LATERAL regexp_split_to_table(s."body_text", E'\n') WITH ORDINALITY AS l("line", "ord")
WHERE length(btrim(l."line")) > 0
  AND s."title" = 'Notes'
  AND NOT EXISTS (SELECT 1 FROM "notes"."search_units" u WHERE u."section_id" = s."id");
