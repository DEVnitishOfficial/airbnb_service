import { CreationOptional, InferAttributes, InferCreationAttributes, Model } from "sequelize";
import sequelize from "./sequelize";
import Hotel from "./hotel";

export enum RoomType {
  SINGLE = "SINGLE",
  DOUBLE = "DOUBLE",
  FAMILY = "FAMILY",
  DELUXE = "DELUXE",
  SUITE = "SUITE",
}

class RoomCategory extends Model<
  InferAttributes<RoomCategory>,
  InferCreationAttributes<RoomCategory>
> {
  declare id: CreationOptional<number>;
  declare hotelId: number;
  declare price: number;
  declare roomType: RoomType;
  declare roomCount: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
  declare deletedAt: CreationOptional<Date> | null;
}

RoomCategory.init(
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
    price: {
      type: "INTEGER",
      allowNull: false,
    },
    roomType: {
      type: "ENUM",
      values: [...Object.values(RoomType)],
    },
    roomCount: {
      type: "INTEGER",
      allowNull: false,
    },
    createdAt: {
      type: "DATE",
    },
    updatedAt: {
      type: "DATE",
    },
    deletedAt: {
      type: "DATE",
      defaultValue: null,
    },
  },
  {
    tableName: "room_categories",
    sequelize: sequelize,
    underscored: true,
    timestamps: true,
    // Deleted categories (and those of deleted hotels) are skipped by every find,
    // so no rooms are generated or offered for them
    paranoid: true,
  },
);

export default RoomCategory;
