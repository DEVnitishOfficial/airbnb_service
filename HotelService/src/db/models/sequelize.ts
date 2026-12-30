import { Sequelize } from "sequelize";
import { dbConfig } from "../../config";
import { dbTlsOptions } from "../../config/dbTls";

const sequelize = new Sequelize({
  dialect: "mysql",
  host: dbConfig.DB_HOST,
  username: dbConfig.DB_USER,
  password: dbConfig.DB_PASSWORD,
  database: dbConfig.DB_NAME,
  dialectOptions: dbTlsOptions(process.env.DB_TLS),
  logging: true, // Enable logging for debugging purposes
});

export default sequelize;
