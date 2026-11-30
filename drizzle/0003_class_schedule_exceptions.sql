-- Migration 0003: Date-specific unused-room reports for recurring class schedules.
-- Approved exceptions release only the selected occurrence; weekly schedules remain unchanged.
CREATE TABLE IF NOT EXISTS "class_schedule_exceptions" (
  "id" serial PRIMARY KEY NOT NULL,
  "class_schedule_id" integer NOT NULL REFERENCES "class_schedules"("id") ON DELETE CASCADE,
  "requested_date" text NOT NULL,
  "reason" text NOT NULL,
  "reporter_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" text DEFAULT 'Pending' NOT NULL,
  "reviewed_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp,
  "review_note" text,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now(),
  CONSTRAINT "chk_class_schedule_exceptions_status" CHECK ("status" IN ('Pending', 'Approved', 'Rejected')),
  CONSTRAINT "chk_class_schedule_exceptions_date" CHECK ("requested_date" ~ '^\d{4}-\d{2}-\d{2}$')
);
CREATE INDEX IF NOT EXISTS "idx_class_schedule_exceptions_date_status"
  ON "class_schedule_exceptions" ("requested_date", "status");
CREATE INDEX IF NOT EXISTS "idx_class_schedule_exceptions_schedule_date"
  ON "class_schedule_exceptions" ("class_schedule_id", "requested_date");
