"use strict";

const env = process.env;
if (!env.NODE_ENV || env.NODE_ENV === "development") {
  require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
}
const production = env.NODE_ENV === "production";
const PORT = Number(env.PORT ?? 3003);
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

module.exports = {
  PORT,
  AMQP_URL: brokerUrl(env.AMQP_URL, production),
  GMAIL_EMAIL: production ? undefined : env.GMAIL_EMAIL,
  GMAIL_PASS: production ? undefined : env.GMAIL_PASS,
};
