"use strict";

const env = process.env;
if (!env.NODE_ENV || env.NODE_ENV === "development") {
  require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
}
const production = env.NODE_ENV === "production";
const PORT = Number(env.PORT ?? 3002);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error("Invalid PORT");

function origin(key, fallback) {
  if (!production && !env[key]) return fallback;
  try {
    const url = new URL(env[key]);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) throw new Error();
    return url.origin;
  } catch {
    throw new Error("Invalid or missing " + key);
  }
}

if (production) {
  const keys = ["JWT_SECRET","GATEWAY_FLIGHT_SECRET","GATEWAY_BOOKING_SECRET"];
  for (const key of keys) {
    if ((env[key]?.trim().length || 0) < 32) throw new Error("Invalid or missing " + key);
  }
  if (new Set(keys.map(key => env[key])).size !== keys.length) throw new Error("Signing secrets must differ");
  if (!/^[1-9]\d*[smhd]$/.test(env.JWT_EXPIRY || "")) throw new Error("Invalid JWT_EXPIRY");
  if (!/^(10|11|12|13|14)$/.test(env.SALT_ROUNDS || "")) throw new Error("Invalid SALT_ROUNDS");
}

module.exports = {
  PORT,
  JWT_SECRET: env.JWT_SECRET,
  GATEWAY_FLIGHT_SECRET: env.GATEWAY_FLIGHT_SECRET,
  GATEWAY_BOOKING_SECRET: env.GATEWAY_BOOKING_SECRET,
  FLIGHT_SERVICE: origin("FLIGHT_SERVICE", "http://localhost:3000"),
  BOOKING_SERVICE: origin("BOOKING_SERVICE", "http://localhost:3001"),
  JWT_EXPIRY: env.JWT_EXPIRY,
  SALT_ROUNDS: env.SALT_ROUNDS,
};
