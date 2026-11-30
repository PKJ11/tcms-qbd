-- Two qualification types: ANALYST (existing, technique-based) and REVIEWER
-- (Analytical Data Review, QA department, no technique).
CREATE TYPE "QualificationType" AS ENUM ('ANALYST', 'REVIEWER');

ALTER TABLE "qualification_records"
  ADD COLUMN "type" "QualificationType" NOT NULL DEFAULT 'ANALYST';

ALTER TABLE "qualification_records"
  ALTER COLUMN "techniqueId" DROP NOT NULL;

CREATE INDEX "qualification_records_type_idx" ON "qualification_records"("type");
