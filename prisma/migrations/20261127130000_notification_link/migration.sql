-- Notifications can point to the record they are about (opened from the bell / Notifications page).
ALTER TABLE "notifications" ADD COLUMN "link" TEXT;
