"use strict";

const env = process.env;
if (!env.NODE_ENV || env.NODE_ENV === "development") {
  require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
}
const production = env.NODE_ENV === "production";
const PORT = Number(env.PORT ?? 3001);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error("Invalid PORT");

function brokerUrl(value, production) {
  if (!value && !production) return "amqp://localhost?frameMax=8192";
  try {
    const url = new URL(value);
    if (!["amqp:", "amqps:"].includes(url.protocol) || !url.hostname || url.hash ||
        (production && (!url.username || !url.password))) throw new Error();
    const frames = url.searchParams.getAll("frameMax");
    if (!frames.length) url.searchParams.set("frameMax", "8192");
    else if (frames.length !== 1 || !/^\d+$/.test(frames[0]) || Number(frames[0]) < 8192 ||
             Number(frames[0]) > 4294967295) throw new Error();
    return url.href;
  } catch {
    // URL parser errors may include the original credentials.
    throw new Error("Invalid or missing AMQP_URL");
  }
}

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
  const keys = ["GATEWAY_BOOKING_SECRET","BOOKING_FLIGHT_SECRET"];
  for (const key of keys) {
    if ((env[key]?.trim().length || 0) < 32) throw new Error("Invalid or missing " + key);
  }
  if (new Set(keys.map(key => env[key])).size !== keys.length) throw new Error("Signing secrets must differ");
}

module.exports = {
  PORT,
  GATEWAY_BOOKING_SECRET: env.GATEWAY_BOOKING_SECRET,
  BOOKING_FLIGHT_SECRET: env.BOOKING_FLIGHT_SECRET,
  FLIGHT_SERVICE: origin("FLIGHT_SERVICE", "http://localhost:3000"),
  AMQP_URL: brokerUrl(env.AMQP_URL, production),
  RECEPIENT_EMAIL: production ? "demo@example.test" : env.RECEPIENT_EMAIL,
};
