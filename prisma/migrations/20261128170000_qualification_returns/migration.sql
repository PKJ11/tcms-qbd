-- Return-for-changes flow: RETURNED status, return history, soft-removal of evidence documents.
-- AlterEnum
ALTER TYPE "QualStatus" ADD VALUE 'RETURNED';

-- AlterTable
ALTER TABLE "scanned_documents" ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "removedById" TEXT,
ADD COLUMN     "removedReason" TEXT;

-- CreateTable
CREATE TABLE "qualification_returns" (
    "id" TEXT NOT NULL,
    "qualificationId" TEXT NOT NULL,
    "stepOrder" INTEGER NOT NULL,
    "returnedById" TEXT NOT NULL,
    "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "justification" TEXT NOT NULL,
    "changesRequired" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resubmitNote" TEXT,

    CONSTRAINT "qualification_returns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "qualification_returns_qualificationId_idx" ON "qualification_returns"("qualificationId");

-- AddForeignKey
ALTER TABLE "scanned_documents" ADD CONSTRAINT "scanned_documents_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualification_returns" ADD CONSTRAINT "qualification_returns_qualificationId_fkey" FOREIGN KEY ("qualificationId") REFERENCES "qualification_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualification_returns" ADD CONSTRAINT "qualification_returns_returnedById_fkey" FOREIGN KEY ("returnedById") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualification_returns" ADD CONSTRAINT "qualification_returns_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
