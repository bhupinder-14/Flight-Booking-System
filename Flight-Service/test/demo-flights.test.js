const test = require("node:test");
const assert = require("node:assert/strict");
const { options, plan, refresh } = require("../demo-flights");

const now = new Date("2030-01-31T09:00:00Z");
const template = {
  flightNumber: "AI 202", airplaneId: 74, origin: "DEL", destination: "MUM",
  departureTime: new Date("2028-01-01T09:00:00Z"), arrivalTime: new Date("2028-01-01T12:00:00Z"),
  capacity: 180, totalSeats: 0, price: 3500, boardingGate: "7B",
};

test("demo defaults to preview and refuses non-demo targets and unexpected options", () => {
  const env = { NODE_ENV: "demo", DB_HOST: "localhost", DB_NAME: "aero_flight_demo",
    DB_USERNAME: "fixture", DB_PASSWORD: "fixture" };
  assert.equal(options(env, []).write, false);
  assert.equal(options(env, ["--dry-run"]).write, false);
  for (const override of [{ NODE_ENV: "production" }, { DB_HOST: "remote" }, { DB_NAME: "flight" }, { DB_USERNAME: "root" }]) {
    assert.throws(() => options({ ...env, ...override }, []), /Requires/);
  }
  assert.throws(() => options(env, ["--force"]));
});

test("Compose refresh is opt-in and restricted to the demo project, schema and account", () => {
  const env = { NODE_ENV: "demo", DB_HOST: "mysql", FLIGHT_DB_NAME: "flight_service_db",
    DB_USERNAME: "aero_flight", DB_PASSWORD: "fixture", AERO_FRESH_PROJECT: "aero-demo-test" };
  assert.equal(options(env, []).write, false);
  assert.equal(options(env, []).connection.database, env.FLIGHT_DB_NAME);
  for (const override of [{ NODE_ENV: "production" }, { AERO_FRESH_PROJECT: "" },
    { DB_USERNAME: "other" }, { FLIGHT_DB_NAME: "other" }, { DB_HOST: "remote" }]) {
    assert.throws(() => options({ ...env, ...override }, []), /Requires/);
  }
});

test("seven future slots use the resolved aircraft and MUM, with no inventory reset on replay", () => {
  const rows = plan([template], now);
  assert.equal(rows.length, 7);
  assert.equal(rows[0].departureTime.toISOString(), "2030-02-01T09:00:00.000Z");
  assert.equal(rows[6].departureTime.toISOString(), "2030-02-07T09:00:00.000Z");
  assert.equal(rows[0].arrivalTime - rows[0].departureTime, 3 * 3600000);
  assert.equal(rows[0].airplaneId, 74);
  assert.equal(rows[0].arrivalAirportId, "MUM");
  assert.equal(rows[0].totalSeats, 180);
  const booked = rows.map(row => Object.freeze({ ...template, ...row, totalSeats: 0 }));
  assert.deepEqual(plan([template, ...booked], now), []);
  assert.equal(plan([template, ...booked], new Date("2030-02-01T09:00:00Z")).length, 1);
});

test("preview uses only reads and rolls back, including a database identity check", async () => {
  const calls = [];
  const db = {
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith("SELECT DATABASE")) return [[{ name: "aero_flight_demo" }]];
      if (sql.startsWith("SELECT UTC")) return [[{ nowUtc: now }]];
      if (sql === "START TRANSACTION READ ONLY") return [];
      assert.match(sql, /^\s*SELECT .*f.flightNumber/);
      assert.match(sql, /JOIN Airplanes/);
      assert.match(sql, /JOIN Airports/);
      return [[template]];
    },
    async rollback() { calls.push("rollback"); },
  };
  assert.equal((await refresh(db, false)).length, 7);
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1), "rollback");
  await assert.rejects(refresh({ query: async () => [[{ name: "other" }]] }, false), /Unexpected database/);
});
