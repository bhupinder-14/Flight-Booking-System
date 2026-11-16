const dotenv = require("dotenv");

dotenv.config({ path: require("path").resolve(__dirname, "../../.env") });

module.exports = {
  PORT: process.env.PORT,
  GATEWAY_FLIGHT_SECRET: process.env.GATEWAY_FLIGHT_SECRET,
  BOOKING_FLIGHT_SECRET: process.env.BOOKING_FLIGHT_SECRET,
  DB_NAME: process.env.DB_NAME,
  DB_USERNAME: process.env.DB_USERNAME,
  DB_PASSWORD: process.env.DB_PASSWORD,
  DB_HOST: process.env.DB_HOST,
  DB_DIALECT: process.env.DB_DIALECT || "mysql",
};
