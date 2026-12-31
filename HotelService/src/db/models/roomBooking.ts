import { CreationOptional, InferAttributes, InferCreationAttributes, Model } from "sequelize";
import sequelize from "./sequelize";

// One night a booking holds: one unit of the rooms row's availableCount.
class RoomBooking extends Model<
  InferAttributes<RoomBooking>,
  InferCreationAttributes<RoomBooking>
> {
  declare id: CreationOptional<number>;
  declare roomId: number;
  declare bookingId: number;
  declare createdAt: CreationOptional<Date>;
}

RoomBooking.init(
  {
    id: { type: "INTEGER", autoIncrement: true, primaryKey: true },
    roomId: { type: "INTEGER", allowNull: false },
    bookingId: { type: "INTEGER", allowNull: false },
    createdAt: { type: "DATE" },
  },
  {
    tableName: "room_bookings",
    sequelize,
    underscored: true,
    timestamps: true,
    updatedAt: false,
  },
);

export default RoomBooking;
