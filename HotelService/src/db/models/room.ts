import { CreationOptional, InferAttributes, InferCreationAttributes, Model } from "sequelize";
import sequelize from "./sequelize";
import Hotel from "./hotel";
import RoomCategory from "./roomCategory";

// One category's inventory on one date: totalCount rooms, availableCount still free.
// Which bookings hold them is in room_bookings.
class Room extends Model<InferAttributes<Room>, InferCreationAttributes<Room>> {
  declare id: CreationOptional<number>;
  declare hotelId: number;
  declare roomCategoryId: number;
  declare dateOfAvailability: Date;
  declare price: number;
  declare totalCount: number;
  declare availableCount: number;
  declare roomNo: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
  declare deletedAt: CreationOptional<Date> | null;
}

Room.init(
  {
    id: {
      type: "INTEGER",
      autoIncrement: true,
      primaryKey: true,
    },
    hotelId: {
      type: "INTEGER",
      allowNull: false,
      references: {
        model: Hotel,
        key: "id",
      },
    },
    roomCategoryId: {
      type: "INTEGER",
      allowNull: false,
      references: {
        model: RoomCategory,
        key: "id",
      },
    },
    dateOfAvailability: {
      type: "DATE",
      allowNull: false,
    },
    price: {
      type: "INTEGER",
      allowNull: false,
    },
    totalCount: {
      type: "INTEGER",
      allowNull: false,
    },
    availableCount: {
      type: "INTEGER",
      allowNull: false,
    },
    roomNo: {
      type: "INTEGER",
      allowNull: false,
    },
    createdAt: {
      type: "DATE",
      defaultValue: new Date(),
    },
    updatedAt: {
      type: "DATE",
      defaultValue: new Date(),
    },
    deletedAt: {
      type: "DATE",
      defaultValue: null,
    },
  },
  {
    tableName: "rooms",
    sequelize: sequelize,
    underscored: true,
    timestamps: true,
  },
);

export default Room;
