-- The email the booking's status mails go to: the signed-in user's, from the
-- gateway. Null for bookings made before it was recorded (they get no mails).
ALTER TABLE `bookings` ADD COLUMN `contactEmail` VARCHAR(254) NULL;
