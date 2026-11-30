-- Training Calendar: trainer completion confirmation + reminder de-duplication.

-- AlterTable
ALTER TABLE "training_calendar_marks" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "completedById" TEXT,
ADD COLUMN     "lastReminderSlot" TEXT;

-- AddForeignKey
ALTER TABLE "training_calendar_marks" ADD CONSTRAINT "training_calendar_marks_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
