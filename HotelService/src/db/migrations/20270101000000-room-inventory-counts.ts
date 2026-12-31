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

    // Existing data: every row gets its category's room count, minus the one
    // booking it may already hold, which becomes that booking's hold.
    await q(`
      UPDATE rooms r
      JOIN room_categories c ON c.id = r.room_category_id
      SET r.total_count = GREATEST(c.room_count, 1),
          r.available_count = GREATEST(c.room_count, 1) - (r.booking_id IS NOT NULL)`);
    await q(`
      INSERT INTO room_bookings (room_id, booking_id)
      SELECT id, booking_id FROM rooms WHERE booking_id IS NOT NULL`);

    await q(`ALTER TABLE rooms DROP COLUMN booking_id`);
    await q(`
      ALTER TABLE rooms
        ADD CONSTRAINT rooms_available_within_total
        CHECK (available_count >= 0 AND available_count <= total_count)`);
  },

  async down(queryInterface: QueryInterface) {
    const q = (sql: string) => queryInterface.sequelize.query(sql);

    await q(`ALTER TABLE rooms DROP CHECK rooms_available_within_total`);
    await q(`ALTER TABLE rooms ADD COLUMN booking_id INT NULL`);
    // One booking per row is all the old shape can hold
    await q(`
      UPDATE rooms r
      JOIN (SELECT room_id, MIN(booking_id) AS booking_id FROM room_bookings GROUP BY room_id) h
        ON h.room_id = r.id
      SET r.booking_id = h.booking_id`);
    await q(`DROP TABLE room_bookings`);
    await q(`ALTER TABLE rooms DROP COLUMN available_count, DROP COLUMN total_count`);
  },
};
