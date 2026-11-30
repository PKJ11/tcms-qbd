-- Training Calendar becomes department + unit wise: every calendar row
-- belongs to one department and unit, and a topic may appear once per
-- department + unit (instead of once organisation-wide).

ALTER TABLE "training_calendar_rows" ADD COLUMN "departmentId" TEXT,
ADD COLUMN "unitId" TEXT;

ALTER TABLE "training_calendar_rows" ADD CONSTRAINT "training_calendar_rows_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "training_calendar_rows" ADD CONSTRAINT "training_calendar_rows_unitId_fkey"
  FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing organisation-wide rows move to the department/unit of the person
-- who created the row; failing that, of the person who made its latest tick.
UPDATE "training_calendar_rows" r
SET "departmentId" = p."departmentId", "unitId" = p."unitId"
FROM "persons" p
WHERE r."createdById" = p."id" AND r."departmentId" IS NULL;

UPDATE "training_calendar_rows" r
SET "departmentId" = p."departmentId", "unitId" = p."unitId"
FROM (
  SELECT DISTINCT ON (m."rowId") m."rowId", m."markedById"
  FROM "training_calendar_marks" m
  ORDER BY m."rowId", m."createdAt" DESC
) last_mark
JOIN "persons" p ON p."id" = last_mark."markedById"
WHERE r."id" = last_mark."rowId" AND r."departmentId" IS NULL;

DROP INDEX "training_calendar_rows_topicId_key";
CREATE UNIQUE INDEX "training_calendar_rows_departmentId_unitId_topicId_key"
  ON "training_calendar_rows"("departmentId", "unitId", "topicId");
CREATE INDEX "training_calendar_rows_departmentId_unitId_idx"
  ON "training_calendar_rows"("departmentId", "unitId");
