"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { registerHealth } = require("../src/config/health");

// Each node:test file runs in an isolated process. Use no local configuration.
const fixture = {
  NODE_ENV: "production", DB_HOST: "mysql", DB_PORT: "3307", DB_DIALECT: "mysql",
  DB_USERNAME: "fixture", DB_PASSWORD: "test-only",
  GATEWAY_DB_NAME: "auth_demo", FLIGHT_DB_NAME: "inventory_demo",
  BOOKING_DB_NAME: "orders_demo", NOTIFICATION_DB_NAME: "mail_demo",
  GATEWAY_BOOKING_SECRET: "a".repeat(32),
  BOOKING_FLIGHT_SECRET: "b".repeat(32),
  FLIGHT_SERVICE: "http://flight:3000",
  AMQP_URL: "amqp://test:fixture@rabbitmq:5672/%2F?heartbeat=15",
};

function configure(changes = {}) {
  for (const key of ["DB_NAME", "DB_NAME_PROD", "PORT"]) delete process.env[key];
  Object.assign(process.env, fixture, changes);
  delete require.cache[require.resolve("../src/config/server-config")];
  return require("../src/config/server-config");
}

test("production CLI and runtime resolve the same explicit database without connecting", async () => {
  const server = configure();
  assert.equal(server.PORT, 3001);
  const cli = require("../src/config/config").production;
  const { sequelize } = require("../src/models");
  try {
    assert.equal(cli.database, fixture.BOOKING_DB_NAME);
    assert.equal(sequelize.getDatabaseName(), cli.database);
    assert.equal(sequelize.config.host, cli.host);
    assert.equal(sequelize.config.port, 3307);
    assert.equal(sequelize.config.username, cli.username);
    assert.equal(sequelize.options.logging, false);
  } finally {
    await sequelize.close();
  }
});

test("production rejects missing, reused and conflicting databases and privileged accounts", () => {
  const config = require("../src/config/config");
  for (const invalid of [
    { BOOKING_DB_NAME: "" }, { GATEWAY_DB_NAME: "INVENTORY_DEMO" },
    { DB_NAME_PROD: "different" }, { DB_NAME: "different" },
    { DB_USERNAME: " Root " }, { DB_PASSWORD: "" }, { DB_HOST: "" },
    { DB_DIALECT: "sqlite" }, { DB_PORT: "65536" },
  ]) {
    configure(invalid);
    assert.throws(() => config.production);
  }
  configure();
  assert.throws(() => config.development, /NODE_ENV/);
});

test("service configuration fails closed on invalid settings", () => {
  assert.throws(() => configure({ PORT: "0" }), /PORT/);
  assert.throws(() => configure({ GATEWAY_BOOKING_SECRET: "" }), /GATEWAY_BOOKING_SECRET/);
  assert.throws(() => configure({ BOOKING_FLIGHT_SECRET: "" }), /BOOKING_FLIGHT_SECRET/);
  assert.throws(() => configure({ FLIGHT_SERVICE: "" }), /FLIGHT_SERVICE/);
  configure();
});

test("broker URL preserves vhost, parameters and frame compatibility without leaking parser input", () => {
  assert.equal(configure({ NODE_ENV: "test", AMQP_URL: "" }).AMQP_URL, "amqp://localhost?frameMax=8192");
  assert.throws(() => configure({ AMQP_URL: "" }), /AMQP_URL/);
  assert.throws(() => configure({ AMQP_URL: "bad:private-value" }), { message: "Invalid or missing AMQP_URL" });
  const url = new URL(configure().AMQP_URL);
  assert.equal(url.pathname, "/%2F");
  assert.equal(url.searchParams.get("heartbeat"), "15");
  assert.equal(url.searchParams.get("frameMax"), "8192");
  const custom = configure({ AMQP_URL: fixture.AMQP_URL + "&frameMax=131072" });
  assert.equal(new URL(custom.AMQP_URL).searchParams.get("frameMax"), "131072");
  configure();
});

test("liveness is independent, readiness follows dependencies and redacts failures", async () => {
  const routes = {};
  const app = { get(path, handler) { routes[path] = handler; } };
  let available = false;
  let checks = 0;
  const db = { async authenticate() { checks++; if (!available) throw new Error("private"); } };
  let broker = true;
  registerHealth(app, db, () => broker, 20);
  const response = { status(code) { this.code = code; return this; }, json(body) { return body; } };
  const check = () => routes["/health/ready"]({}, response);
  assert.deepEqual(routes["/health/live"]({}, response), { live: true });
  assert.equal(checks, 0);
  assert.deepEqual(await check(), { ready: false });
  assert.equal(response.code, 503);
  available = true;
  assert.deepEqual(await check(), { ready: true });
  assert.equal(response.code, 200);
  broker = false;
  assert.deepEqual(await check(), { ready: false });
  assert.equal(response.code, 503);
  db.authenticate = () => new Promise(() => {});
  assert.deepEqual(await check(), { ready: false });
  assert.equal(response.code, 503);
});

test("publisher is ready only after durable declaration and loses readiness on close", async t => {
  const EventEmitter = require("node:events");
  const broker = require("amqplib");
  const config = configure();
  const publisher = require("../src/config/queue-config");
  const connection = new EventEmitter();
  const channel = new EventEmitter();
  let confirmed = false;
  connection.close = async () => {};
  connection.createConfirmChannel = async () => channel;
  channel.assertQueue = async (name, opts) => {
    assert.equal(publisher.isReady(), false);
    assert.equal(name, "noti-queue");
    assert.equal(opts.durable, true);
  };
  channel.sendToQueue = (name, _body, opts) => {
    assert.equal(name, "noti-queue");
    assert.equal(opts.persistent, true);
    assert.equal(opts.messageId, "fixture-event");
  };
  channel.waitForConfirms = async () => { confirmed = true; };
  t.mock.method(broker, "connect", async url => {
    assert.equal(url, config.AMQP_URL);
    return connection;
  });
  assert.equal(publisher.isReady(), false);
  assert.equal(await publisher.connectQueue(), true);
  assert.equal(publisher.isReady(), true);
  await publisher.sendData({}, "fixture-event");
  assert.equal(confirmed, true);
  connection.emit("close");
  assert.equal(publisher.isReady(), false);
});
