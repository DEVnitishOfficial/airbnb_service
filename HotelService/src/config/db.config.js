const dotenv = require("dotenv");
const { dbTlsOptions } = require("./dbTls");
dotenv.config();

const config = {
  development: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    dialect: "mysql",
    dialectOptions: dbTlsOptions(process.env.DB_TLS),
  },
};

module.exports = config;
