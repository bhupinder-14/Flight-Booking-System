const test = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");
const { createNotificationConsumer } = require("../src/services/notification-consumer");

function setupConsumer({ smtpConfigured, emailService, eventStore, logger }) {
  const state = { acknowledgements: 0, consumer: undefined };
  const channel = new EventEmitter();
  channel.assertQueue = async () => {};
  channel.prefetch = async () => {};
  channel.consume = async (_queue, handler) => {
    state.consumer = handler;
    return { consumerTag: "test-consumer" };
  };
  channel.ack = () => { state.acknowledgements += 1; };
  channel.close = async () => {};
  const connection = new EventEmitter();
  connection.createConfirmChannel = async () => channel;
  connection.close = async () => {};
  const client = { connect: async () => connection };
  const consumer = createNotificationConsumer({
    client,
    smtpConfigured,
    emailService,
    eventStore,
    logger,
  });
  return { consumer, state };
}

const message = () => ({
  content: Buffer.from(JSON.stringify({
    recepientEmail: "demo@example.test",
    subject: "Booking",
    text: "Confirmed",
    bookingDetails: { bookingId: 8, userId: 4, noofSeats: 1, totalCost: 500 },
    flightData: { flightId: 2, flightNumber: "AB 123", departure: "AAA", arrival: "BBB" },
  })),
  properties: { messageId: "booking-payment-8", headers: {} },
});

test("local notification logging is deduplicated by durable message id", async () => {
  const processed = new Set();
  const localLogs = [];
  const eventStore = {
    async hasProcessed(id) { return processed.has(id); },
    async markProcessed(id, outcome) { processed.add(id); assert.equal(outcome, "logged"); },
  };
  const logger = { info() {}, error() {}, warn(value) { localLogs.push(value); } };
  const { consumer, state } = setupConsumer({
    smtpConfigured: false,
    emailService: { async sendEmail() { assert.fail("email should not be attempted"); } },
    eventStore,
    logger,
  });
  await consumer.ready;
  state.consumer(message());
  await new Promise((resolve) => setTimeout(resolve, 5));
  state.consumer(message());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(state.acknowledgements, 2);
  assert.equal(localLogs.length, 1);
  assert.match(localLogs[0], /EMAIL SKIPPED/);
  await consumer.stop();
});

test("successful SMTP delivery for a repeated event id is attempted once", async () => {
  const processed = new Set();
  let sends = 0;
  const eventStore = {
    async hasProcessed(id) { return processed.has(id); },
    async markProcessed(id, outcome) { processed.add(id); assert.equal(outcome, "email_sent"); },
  };
  const { consumer, state } = setupConsumer({
    smtpConfigured: true,
    emailService: { async sendEmail() { sends += 1; } },
    eventStore,
    logger: { info() {}, error() {}, warn() {} },
  });
  await consumer.ready;
  state.consumer(message());
  await new Promise((resolve) => setTimeout(resolve, 5));
  state.consumer(message());
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(sends, 1);
  assert.equal(state.acknowledgements, 2);
  await consumer.stop();
});
