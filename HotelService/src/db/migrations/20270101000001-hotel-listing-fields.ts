import { QueryInterface } from "sequelize";

// What a listing page needs beyond name, address and location. All nullable:
// existing hotels have none of it until an admin fills it in.
export default {
  async up(queryInterface: QueryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE hotels
      ADD COLUMN owner_id INT NULL COMMENT 'gateway user id of the admin who created it',
      ADD COLUMN description TEXT NULL,
      ADD COLUMN city VARCHAR(100) NULL,
      ADD COLUMN country VARCHAR(100) NULL,
      ADD COLUMN latitude DECIMAL(9, 6) NULL,
      ADD COLUMN longitude DECIMAL(9, 6) NULL,
      ADD COLUMN check_in_time TIME NULL,
      ADD COLUMN check_out_time TIME NULL,
      ADD COLUMN amenities JSON NULL,
      ADD COLUMN image_urls JSON NULL,
      ADD INDEX hotels_city (city)
    `);
  },

  async down(queryInterface: QueryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE hotels
      DROP INDEX hotels_city,
      DROP COLUMN owner_id,
      DROP COLUMN description,
      DROP COLUMN city,
      DROP COLUMN country,
      DROP COLUMN latitude,
      DROP COLUMN longitude,
      DROP COLUMN check_in_time,
      DROP COLUMN check_out_time,
      DROP COLUMN amenities,
      DROP COLUMN image_urls
    `);
  },
};
