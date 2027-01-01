"use strict";

// Runtime models and sequelize-cli both select this module by NODE_ENV.
const env = process.env;
if (!env.NODE_ENV || env.NODE_ENV === "development") {
  require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
}

function database(mode) {
  if (mode !== (env.NODE_ENV || "development")) {
    throw new Error("Sequelize environment must match NODE_ENV");
  }
  const production = mode === "production";
  let name = mode === "test" ? env.DB_NAME_TEST : env.DB_NAME;
  if (production) {
    // Only the schema names are shared. Each container gets its own account.
    const names = ["GATEWAY_DB_NAME", "FLIGHT_DB_NAME", "BOOKING_DB_NAME", "NOTIFICATION_DB_NAME"];
    const schemas = names.map(key => {
      if (!/^[a-zA-Z0-9_]{1,64}$/.test(env[key] || "")) throw new Error("Invalid or missing " + key);
      return env[key].toLowerCase();
    });
    if (new Set(schemas).size !== names.length) throw new Error("Database names must be distinct");
    name = env.NOTIFICATION_DB_NAME;
    if ([env.DB_NAME, env.DB_NAME_PROD].some(value => value !== undefined && value !== name)) {
      throw new Error("Conflicting database name configuration");
    }
    if (!env.DB_HOST?.trim() || !env.DB_PASSWORD?.trim() || !env.DB_USERNAME?.trim() ||
        env.DB_USERNAME.trim().toLowerCase() === "root") {
      throw new Error("Require DB_HOST, non-root DB_USERNAME and DB_PASSWORD");
    }
    if (env.DB_DIALECT && env.DB_DIALECT !== "mysql") throw new Error("DB_DIALECT must be mysql");
  }
  const port = Number(env.DB_PORT ?? 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid DB_PORT");
  return {
    database: name || "flights",
    host: env.DB_HOST || "mysql",
    port,
    username: env.DB_USERNAME || "root",
    password: env.DB_PASSWORD || "",
    dialect: env.DB_DIALECT || "mysql",
    logging: false,
  };
}

module.exports = {
  get development() { return database("development"); },
  get test() { return database("test"); },
  get production() { return database("production"); },
};
