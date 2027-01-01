// Pipe into "node - <phase> <service>" in a one-off service container.
// Only these reviewed migrations are linked into the fresh schema plan.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const mysql = require("mysql2/promise");
const [phase, service] = process.argv.slice(2);
const plans = {
  gateway: ["api_gateway_db", "aero_gateway", [
    "20250321021412-create-user.js",
    "20250322063604-create-role.js",
    "20250322065922-create-user-role.js",
  ]],
  flight: ["flight_service_db", "aero_flight", [
    "20250226125350-create-airplane.js",
    "20250302080712-create-city.js",
    "20250309133608-create-airport.js",
    "20250309180721-update-city-airport-association.js",
    "20250312123718-create-flight.js",
    "20250317123025-create-seat.js",
    // The table already references Airports.code. Exclude the destructive retrofit.
    "202611130001-create-flight-reservation.js",
    "202611130003-add-airport-coordinates.js",
  ]],
  booking: ["booking_service_db", "aero_booking", [
    "20250320035148-create-booking.js",
    "202611130001-add-reservation-pending-status.js",
    "202611130002-add-reservation-managed-flag.js",
    "202611130003-create-passengers.js",
    "202611130004-add-payment-idempotency.js",
    "202611130005-create-notification-outbox.js",
  ]],
  notification: ["notification_service_db", "aero_notification", [
    "20250322140801-create-ticket.js",
    "202611130001-create-notification-events.js",
  ]],
};
const seeds = {
  gateway: ["20250322064701-add-roles.js"],
  flight: ["20250802162046-add-airplanes.js", "20250804135133-add-cities.js",
    "20250804135138-add-airports.js", "20250804135143-add-flights.js"],
};

function check(ok, reason) {
  if (!ok) throw Object.assign(new Error(), { reason });
}

async function main() {
  check(["status", "migrate", "seed"].includes(phase) && Object.hasOwn(plans, service), "Unknown demo action");
  const [schema, user, files] = plans[service];
  const config = require("./src/config/config").production;
  check(config.host === "mysql" && config.database === schema && config.username === user &&
    process.env.NODE_ENV === "production" && /^aero-demo-[a-z0-9-]+$/.test(process.env.AERO_FRESH_PROJECT || ""),
    "Wrong demo target");
  const db = await mysql.createConnection({ host: config.host, port: config.port, user, database: schema, password: config.password });
  try {
    const [[target]] = await db.query("SELECT DATABASE() AS name, CURRENT_USER() AS account");
    check(target.name === schema && target.account === user + "@%", "Unexpected MySQL identity");
    const [[lock]] = await db.query("SELECT GET_LOCK(?,0) AS ok", ["bootstrap." + schema]);
    check(lock.ok === 1, "Bootstrap already running");
    const [tables] = await db.query("SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()");
    const meta = tables.some(t => t.name === "SequelizeMeta");
    console.log(service, schema, tables.length, "tables, metadata", meta ? "present" : "absent");
    check(meta || (phase === "status" && !tables.length), "Missing migration metadata. Stop for review.");
    const cli = (command, ...args) => execFileSync("./node_modules/.bin/sequelize", [
      command, "--env", "production", "--config", "src/config/config.js", ...args,
    ], { stdio: ["ignore", "inherit", "inherit"] });
    if (phase === "status") {
      // Explicitly requested first status may create empty SequelizeMeta.
      cli("db:migrate:status", "--migrations-path", "src/migrations");
      return;
    }
    const [history] = await db.query("SELECT name FROM SequelizeMeta");
    if (phase === "migrate") {
      check(tables.length === 1 && history.length === 0, "Migration requires an empty reviewed schema");
      const dir = fs.mkdtempSync("/tmp/aero-plan-");
      for (const file of files) fs.symlinkSync("/app/src/migrations/" + file, dir + "/" + file);
      cli("db:migrate", "--migrations-path", dir);
      return;
    }
    check(seeds[service] && history.length === files.length && files.every(f => history.some(h => h.name === f)),
      "Unexpected migration history or seed target");
    for (const { name } of tables) {
      if (name === "SequelizeMeta") continue;
      const [rows] = await db.query("SELECT 1 FROM ?? LIMIT 1", [name]);
      check(!rows.length, "Refusing to seed a non-empty demo");
    }
    for (const file of seeds[service]) cli("db:seed", "--seeders-path", "src/seeders", "--seed", file);
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error(error.reason || error.code || "Demo action failed. Stop and inspect status.");
  process.exitCode = 1;
});
