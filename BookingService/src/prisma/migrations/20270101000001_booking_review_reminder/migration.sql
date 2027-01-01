-- When the review reminder was claimed for a confirmed booking after checkout.
-- Null until then; set once, so a guest is reminded at most once.
ALTER TABLE `bookings` ADD COLUMN `reviewReminderAt` DATETIME(3) NULL;
