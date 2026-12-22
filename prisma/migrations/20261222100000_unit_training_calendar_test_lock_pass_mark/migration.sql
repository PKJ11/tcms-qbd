-- Unit-wise Training Calendar with review/approval and versions (replaces the
-- old department + unit calendar sheet; old calendar data is not carried over),
-- test sessions that lock training material while a test is open, and the
-- 100% pass mark.

-- CreateEnum
CREATE TYPE "TrainingCalendarStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'RETURNED', 'APPROVED', 'SUPERSEDED');

-- DropForeignKey
ALTER TABLE "training_calendar_marks" DROP CONSTRAINT "training_calendar_marks_completedById_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_marks" DROP CONSTRAINT "training_calendar_marks_markedById_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_marks" DROP CONSTRAINT "training_calendar_marks_rowId_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_rows" DROP CONSTRAINT "training_calendar_rows_createdById_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_rows" DROP CONSTRAINT "training_calendar_rows_departmentId_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_rows" DROP CONSTRAINT "training_calendar_rows_topicId_fkey";

-- DropForeignKey
ALTER TABLE "training_calendar_rows" DROP CONSTRAINT "training_calendar_rows_unitId_fkey";

-- AlterTable
ALTER TABLE "question_banks" ALTER COLUMN "passingPercentage" SET DEFAULT 100;

-- AlterTable
ALTER TABLE "training_assignments" ADD COLUMN     "calendarSlotId" TEXT;

-- DropTable
DROP TABLE "training_calendar_marks";

-- DropTable
DROP TABLE "training_calendar_rows";

-- CreateTable
CREATE TABLE "training_calendars" (
    "id" TEXT NOT NULL,
    "unitCode" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "status" "TrainingCalendarStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "reviewerId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "returnComment" TEXT,
    "returnedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_calendar_items" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "departmentId" TEXT,
    "months" INTEGER[],
    "orderIndex" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "training_calendar_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_calendar_owners" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "setById" TEXT NOT NULL,
    "setAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_calendar_owners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_calendar_slots" (
    "id" TEXT NOT NULL,
    "unitCode" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "topicId" TEXT NOT NULL,
    "departmentKey" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "lastReminderSlot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_calendar_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_sessions" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,

    CONSTRAINT "assessment_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "training_calendars_unitCode_year_status_idx" ON "training_calendars"("unitCode", "year", "status");

-- CreateIndex
CREATE UNIQUE INDEX "training_calendars_unitCode_year_versionNo_key" ON "training_calendars"("unitCode", "year", "versionNo");

-- CreateIndex
CREATE INDEX "training_calendar_items_calendarId_idx" ON "training_calendar_items"("calendarId");

-- CreateIndex
CREATE UNIQUE INDEX "training_calendar_owners_calendarId_personId_key" ON "training_calendar_owners"("calendarId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "training_calendar_slots_unitCode_year_month_topicId_departm_key" ON "training_calendar_slots"("unitCode", "year", "month", "topicId", "departmentKey");

-- CreateIndex
CREATE INDEX "assessment_sessions_personId_endedAt_idx" ON "assessment_sessions"("personId", "endedAt");

-- CreateIndex
CREATE INDEX "assessment_sessions_assignmentId_endedAt_idx" ON "assessment_sessions"("assignmentId", "endedAt");

-- CreateIndex
CREATE INDEX "training_assignments_calendarSlotId_idx" ON "training_assignments"("calendarSlotId");

-- AddForeignKey
ALTER TABLE "training_calendars" ADD CONSTRAINT "training_calendars_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendars" ADD CONSTRAINT "training_calendars_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_items" ADD CONSTRAINT "training_calendar_items_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "training_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_items" ADD CONSTRAINT "training_calendar_items_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "training_topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_items" ADD CONSTRAINT "training_calendar_items_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_owners" ADD CONSTRAINT "training_calendar_owners_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "training_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_owners" ADD CONSTRAINT "training_calendar_owners_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_owners" ADD CONSTRAINT "training_calendar_owners_setById_fkey" FOREIGN KEY ("setById") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_slots" ADD CONSTRAINT "training_calendar_slots_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "training_topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_calendar_slots" ADD CONSTRAINT "training_calendar_slots_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_calendarSlotId_fkey" FOREIGN KEY ("calendarSlotId") REFERENCES "training_calendar_slots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_sessions" ADD CONSTRAINT "assessment_sessions_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "training_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_sessions" ADD CONSTRAINT "assessment_sessions_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pass mark 80% -> 100% for every question bank (past attempts keep their result)
UPDATE "question_banks" SET "passingPercentage" = 100 WHERE "passingPercentage" <> 100;
