"use strict";

const env = process.env;
if (!env.NODE_ENV || env.NODE_ENV === "development") {
  require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
}
const production = env.NODE_ENV === "production";
const PORT = Number(env.PORT ?? 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error("Invalid PORT");

if (production) {
  const keys = ["GATEWAY_FLIGHT_SECRET","BOOKING_FLIGHT_SECRET"];
  for (const key of keys) {
    if ((env[key]?.trim().length || 0) < 32) throw new Error("Invalid or missing " + key);
  }
  if (new Set(keys.map(key => env[key])).size !== keys.length) throw new Error("Signing secrets must differ");
}

module.exports = {
  PORT,
  GATEWAY_FLIGHT_SECRET: env.GATEWAY_FLIGHT_SECRET,
  BOOKING_FLIGHT_SECRET: env.BOOKING_FLIGHT_SECRET,
};
