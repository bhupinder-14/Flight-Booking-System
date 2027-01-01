"use strict";

const DATABASE = "aero_flight_demo";
const DAY = 86400000;

function options(env, args) {
  if (args.length > 1 || (args.length && !["--dry-run", "--write"].includes(args[0]))) {
    throw new Error("Expected --dry-run (default) or --write");
  }
  const local = env.DB_NAME === DATABASE && ["localhost", "127.0.0.1"].includes(env.DB_HOST);
  const compose = /^aero-demo-[a-z0-9-]+$/.test(env.AERO_FRESH_PROJECT || "") &&
    env.DB_HOST === "mysql" && env.FLIGHT_DB_NAME === "flight_service_db" &&
    env.DB_USERNAME === "aero_flight" && !env.DB_NAME;
  if (env.NODE_ENV !== "demo" || !(local || compose) ||
      !env.DB_USERNAME || /^root$/i.test(env.DB_USERNAME) || !env.DB_PASSWORD) {
    throw new Error("Requires NODE_ENV=demo and a dedicated local or isolated Compose demo account");
  }
  return {
    write: args[0] === "--write",
    connection: {
      host: compose ? "mysql" : "127.0.0.1",
      database: compose ? env.FLIGHT_DB_NAME : DATABASE, user: env.DB_USERNAME,
      password: env.DB_PASSWORD, timezone: "Z",
    },
  };
}

// The first flight for each directed pair supplies the fare and journey length.
// Never copy remaining inventory from a flight that may have reservations.
function plan(rows, now) {
  const templates = new Map();
  const occupied = new Set();
  const start = Math.floor(now.getTime() / DAY) * DAY;
  for (const row of rows) {
    const pair = row.origin + "-" + row.destination;
    if (!templates.has(pair)) templates.set(pair, row);
    if (row.departureTime > now) {
      occupied.add(pair + ":" + Math.floor(row.departureTime.getTime() / DAY));
    }
  }
  const additions = [];
  for (const [pair, row] of templates) {
    const duration = row.arrivalTime - row.departureTime;
    if (!(duration > 0) || !(row.capacity > 0)) {
      throw new Error("Invalid duration or aircraft capacity for " + pair);
    }
    // Repeat the template's UTC hour on a rolling seven-day horizon.
    let first = start + row.departureTime.getUTCHours() * 3600000;
    if (first <= now.getTime()) first += DAY;
    for (let day = 0; day < 7; day++) {
      const time = first + day * DAY;
      if (occupied.has(pair + ":" + Math.floor(time / DAY))) continue;
      additions.push({
        flightNumber: row.flightNumber, airplaneId: row.airplaneId,
        departureAirportId: row.origin, arrivalAirportId: row.destination,
        departureTime: new Date(time), arrivalTime: new Date(time + duration),
        price: row.price, boardingGate: row.boardingGate, totalSeats: row.capacity,
      });
    }
  }
  return additions;
}

async function refresh(db, write, expectedDatabase = DATABASE) {
  const [[target]] = await db.query("SELECT DATABASE() AS name");
  if (target.name !== expectedDatabase) throw new Error("Unexpected database");
  if (write) {
    // Connection-scoped mutex. Closing the connection also releases it on error.
    const [[lock]] = await db.query("SELECT GET_LOCK('aero_flight_demo.refresh', 0) AS acquired");
    if (lock.acquired !== 1) throw new Error("Another refresh is running");
  }
  await db.query(write ? "START TRANSACTION" : "START TRANSACTION READ ONLY");
  try {
    const [[clock]] = await db.query("SELECT UTC_TIMESTAMP() AS nowUtc");
    const [rows] = await db.query(`
      SELECT f.flightNumber, p.id AS airplaneId, p.capacity,
             src.code AS origin, dst.code AS destination, f.departureTime,
             f.arrivalTime, f.price, f.boardingGate
        FROM Flights f
        JOIN Airplanes p ON p.id = f.airplaneId
        JOIN Airports src ON src.code = f.departureAirportId
        JOIN Airports dst ON dst.code = f.arrivalAirportId
       WHERE src.code <> dst.code
       ORDER BY f.id`);
    if (!rows.length) throw new Error("No existing flight pairs with matching airports and aircraft");
    const additions = plan(rows, clock.nowUtc);
    if (write) {
      for (const flight of additions) {
        await db.query("INSERT INTO Flights SET ?, createdAt = UTC_TIMESTAMP(), updatedAt = UTC_TIMESTAMP()", flight);
      }
      await db.commit();
    } else {
      await db.rollback();
    }
    return additions;
  } catch (error) {
    await db.rollback();
    throw error;
  }
}

async function main() {
  const { connection, write } = options(process.env, process.argv.slice(2));
  const db = await require("mysql2/promise").createConnection(connection);
  try {
    const additions = await refresh(db, write, connection.database);
    for (const flight of additions) {
      console.log(flight.departureAirportId + "-" + flight.arrivalAirportId,
        flight.flightNumber, flight.departureTime.toISOString(), flight.totalSeats, "seats");
    }
    console.log(write ? "Inserted:" : "Preview only. Would insert:", additions.length);
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    // Do not echo database connection options or driver error details.
    console.error(error.code || error.message);
    process.exitCode = 1;
  });
}

module.exports = { options, plan, refresh };
