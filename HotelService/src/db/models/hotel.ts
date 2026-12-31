// This file defines a Hotel model using Sequelize ORM for a MySQL database.
// It includes the model's attributes, their types, and some configurations like table name and timestamps.

// Here model is generic class and it can be of different type(like InferAttribute, InferCreationAttribute,UserAttributes, UserCreationAttributes),it's depending on the code we are calling on that time we decide the type of model.

// What is declare keyword ???
// when we are using class then generally we define property inside the constructor but here we are extending the sequelize Model and make our own Hotel class and added extra properties(id,name,address,location,rating...) and we have not use like(this.id=id, this.name=name....)etc. so here using the declare keyword we are saying to the ts-compiler that the given properties(id,name,location,rating....etc) exist and will be provided by the sequelize but i am not assigning it here.

// What is inferAttributes and InferCreationAttributes ???
//InferAttributes<Hotel> automatically infers all attributes (columns) of the Hotel model as they exist in the database.

//InferCreationAttributes<Hotel> infers only the attributes needed when creating a new Hotel instance, respecting CreationOptional.

// ***declare keyword is used to declare variables, properties, or functions without providing an implementation.***

import { CreationOptional, InferAttributes, InferCreationAttributes, Model } from "sequelize";

import sequelize from "./sequelize";

class Hotel extends Model<InferAttributes<Hotel>, InferCreationAttributes<Hotel>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare address: string;
  declare location: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
  declare deletedAt: CreationOptional<Date | null>;
  declare rating?: number;
  declare ratingCount?: number;
  declare ownerId: CreationOptional<number | null>;
  declare description: CreationOptional<string | null>;
  declare city: CreationOptional<string | null>;
  declare country: CreationOptional<string | null>;
  declare latitude: CreationOptional<number | null>;
  declare longitude: CreationOptional<number | null>;
  declare checkInTime: CreationOptional<string | null>; // "HH:MM:SS"
  declare checkOutTime: CreationOptional<string | null>;
  declare amenities: CreationOptional<string[] | null>;
  declare imageUrls: CreationOptional<string[] | null>;
}

Hotel.init(
  {
    // Define the attributes of the Hotel model which will be mapped to the database table columns for confirmation see you mysql database table and their columns.
    id: {
      type: "integer",
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: "string",
      allowNull: false,
    },
    address: {
      type: "string",
      allowNull: false,
    },
    location: {
      type: "string",
      allowNull: false,
    },
    createdAt: {
      type: "date",
    },
    updatedAt: {
      type: "date",
    },
    deletedAt: {
      type: "date",
      defaultValue: null,
    },
    rating: {
      type: "decimal",
      defaultValue: null,
    },
    ratingCount: {
      type: "number",
      defaultValue: null,
    },
    ownerId: { type: "integer", allowNull: true },
    description: { type: "text", allowNull: true },
    city: { type: "string", allowNull: true },
    country: { type: "string", allowNull: true },
    latitude: { type: "decimal(9,6)", allowNull: true },
    longitude: { type: "decimal(9,6)", allowNull: true },
    checkInTime: { type: "time", allowNull: true },
    checkOutTime: { type: "time", allowNull: true },
    amenities: { type: "json", allowNull: true },
    imageUrls: { type: "json", allowNull: true },
  },
  {
    tableName: "hotels", // Specify the table name in the database from which the model will be mapped to. In this case, it is "hotels".
    sequelize: sequelize, // pass the database credentials to the sequelize instance
    underscored: true, // Use snake_case for column names in the database like created_at, updated_at here we have in Hotel model used "createdAt" and "updatedAt" which will be automatically converted into "created_at" and "updated_at" in the database.
    timestamps: true, // Enable timestamps for createdAt and updatedAt fields
    // destroy() sets deleted_at instead of removing the row, and every find skips
    // deleted hotels; bookings and reviews still point at the row.
    paranoid: true,
  },
);

export default Hotel;
