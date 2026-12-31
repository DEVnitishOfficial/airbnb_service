import { QueryInterface } from "sequelize";

/**
 * A rooms row was one category on one date, holding at most one booking in
 * booking_id, so a category with 10 rooms could be booked once per night.
 *
 * Each row is now that date's inventory for the category: total_count rooms,
 * available_count of them still free. A booking's holds move to room_bookings,
 * one row per night it holds, so releasing knows exactly what to give back and
 * a second release finds nothing to do.
 */
module.exports = {
  async up(queryInterface: QueryInterface) {
    const q = (sql: string) => queryInterface.sequelize.query(sql);

    await q(`
      ALTER TABLE rooms
        ADD COLUMN total_count INT NOT NULL DEFAULT 1 AFTER price,
        ADD COLUMN available_count INT NOT NULL DEFAULT 1 AFTER total_count`);

    await q(`
      CREATE TABLE room_bookings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        room_id INT NOT NULL,
        booking_id INT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY room_bookings_booking_room (booking_id, room_id),
        KEY room_bookings_room (room_id),
        CONSTRAINT room_bookings_room_fk FOREIGN KEY (room_id) REFERENCES rooms (id)
      )`);

    // Existing data: every row gets its category's room count; the booking it
    // may already hold becomes that booking's hold (free rooms are set below).
    await q(`
      UPDATE rooms r
      JOIN room_categories c ON c.id = r.room_category_id
      SET r.total_count = GREATEST(c.room_count, 1)`);
    await q(`
      INSERT INTO room_bookings (room_id, booking_id)
      SELECT id, booking_id FROM rooms WHERE booking_id IS NOT NULL`);

    // A night now carries the whole category's count, so a second row for the
    // same category and date would double it. The old schema allowed such rows:
    // keep the lowest id, move the other rows' holds onto it, drop the others.
    const duplicates = `
      SELECT room_category_id, date_of_availability, MIN(id) AS keep_id
      FROM rooms GROUP BY room_category_id, date_of_availability HAVING COUNT(*) > 1`;
    await q(`
      UPDATE room_bookings rb
      JOIN rooms r ON r.id = rb.room_id
      JOIN (${duplicates}) k
        ON k.room_category_id = r.room_category_id
       AND k.date_of_availability = r.date_of_availability
      SET rb.room_id = k.keep_id`);
    await q(`
      DELETE r FROM rooms r
      JOIN (${duplicates}) k
        ON k.room_category_id = r.room_category_id
       AND k.date_of_availability = r.date_of_availability
      WHERE r.id <> k.keep_id`);
    // Free rooms = total minus the holds the row now has
    await q(`
      UPDATE rooms r
      LEFT JOIN (SELECT room_id, COUNT(*) AS held FROM room_bookings GROUP BY room_id) h
        ON h.room_id = r.id
      SET r.available_count = GREATEST(r.total_count - COALESCE(h.held, 0), 0)`);

    await q(`ALTER TABLE rooms DROP COLUMN booking_id`);
    await q(`
      ALTER TABLE rooms
        ADD UNIQUE KEY rooms_category_date (room_category_id, date_of_availability)`);
    await q(`
      ALTER TABLE rooms
        ADD CONSTRAINT rooms_available_within_total
        CHECK (available_count >= 0 AND available_count <= total_count)`);
  },

  async down(queryInterface: QueryInterface) {
    const q = (sql: string) => queryInterface.sequelize.query(sql);

    // The old shape holds one booking per row. With more, rolling back would
    // keep one and silently free rooms that other live bookings hold, so refuse
    // before changing anything.
    const [shared] = await queryInterface.sequelize.query(`
      SELECT room_id FROM room_bookings GROUP BY room_id HAVING COUNT(*) > 1 LIMIT 1`);
    if ((shared as unknown[]).length > 0) {
      throw new Error(
        "Cannot roll back: some nights are held by more than one booking, " +
          "which the old one-booking-per-row schema cannot represent",
      );
    }

    // The room_category_id foreign key uses the unique key as its index, so give
    // it a plain one in the same statement
    await q(`
      ALTER TABLE rooms
        ADD INDEX rooms_room_category_id (room_category_id),
        DROP INDEX rooms_category_date`);
    await q(`ALTER TABLE rooms DROP CHECK rooms_available_within_total`);
    await q(`ALTER TABLE rooms ADD COLUMN booking_id INT NULL`);
    // Checked above: each row has at most one hold
    await q(`
      UPDATE rooms r
      JOIN room_bookings h ON h.room_id = r.id
      SET r.booking_id = h.booking_id`);
    await q(`DROP TABLE room_bookings`);
    await q(`ALTER TABLE rooms DROP COLUMN available_count, DROP COLUMN total_count`);
  },
};
