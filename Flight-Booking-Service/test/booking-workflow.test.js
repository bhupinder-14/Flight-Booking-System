const test = require("node:test");
const assert = require("node:assert/strict");

process.env.GATEWAY_BOOKING_SECRET = "gateway-booking-test-secret-with-32-bytes";
process.env.BOOKING_FLIGHT_SECRET = "booking-flight-test-secret-with-32-bytes";
const db = require("../src/models");
const axios = require("axios");
const { Queue } = require("../src/config");
const BookingService = require("../src/services/booking-service");
const { validateBookingRequest } = require("../src/utils/booking-validation");
const Booking = db.Booking;
const Outbox = db.NotificationOutbox;

const original = {
  transaction: db.sequelize.transaction,
  bookingCreate: Booking.create,
  bookingFindOne: Booking.findOne,
  bookingFindAndCountAll: Booking.findAndCountAll,
  bookingFindByPk: Booking.findByPk,
  bookingUpdate: Booking.update,
  outboxCreate: Outbox.create,
  outboxFindOne: Outbox.findOne,
  outboxFindAll: Outbox.findAll,
  axiosGet: axios.get,
  axiosPost: axios.post,
  connectQueue: Queue.connectQueue,
  sendData: Queue.sendData,
};

let state;

function setup({ expired = false } = {}) {
  state = {
    booking: {
      id: 23,
      userId: 8,
      flightId: 3,
      status: "initiated",
      noofSeats: 1,
      totalCost: 2400,
      createdAt: new Date(Date.now() - (expired ? 6 : 1) * 60_000),
      updatedAt: new Date(),
      passengers: [{ id: 1, fullName: "Demo Passenger" }],
      reservationManaged: true,
      paymentIdempotencyKey: null,
      paidAt: null,
    },
    outbox: [],
    published: [],
    releaseCalls: 0,
    transactionTail: Promise.resolve(),
  };

  db.sequelize.transaction = async () => {
    let unlock;
    const transaction = {
      LOCK: { UPDATE: "UPDATE" },
      finished: null,
      async acquire() {
        const previous = state.transactionTail;
        state.transactionTail = new Promise((resolve) => { unlock = resolve; });
        await previous;
      },
      async commit() { this.finished = "commit"; unlock?.(); },
      async rollback() { this.finished = "rollback"; unlock?.(); },
    };
    return transaction;
  };
  Booking.findOne = async ({ where }) => where.id === state.booking.id && where.userId === state.booking.userId ? state.booking : null;
  Booking.findAndCountAll = async (options) => ({
    rows: options.where.userId === state.booking.userId ? [state.booking] : [],
    count: options.where.userId === state.booking.userId ? 1 : 0,
  });
  Booking.findByPk = async (_id, options = {}) => {
    if (options.lock) await options.transaction.acquire();
    return state.booking;
  };
  Booking.update = async (values) => {
    Object.assign(state.booking, values);
    return [1];
  };
  Booking.create = async () => { throw new Error("booking write injected failure"); };
  Outbox.create = async (values) => {
    if (state.outbox.some((row) => row.bookingId === values.bookingId)) {
      const error = new Error("unique outbox booking constraint");
      error.name = "SequelizeUniqueConstraintError";
      throw error;
    }
    const row = { ...values, async update(next) { Object.assign(this, next); } };
    state.outbox.push(row);
    return row;
  };
  Outbox.findOne = async ({ where }) => state.outbox.find((row) => row.bookingId === where.bookingId) || null;
  Outbox.findAll = async ({ where }) => state.outbox.filter((row) => row.status === where.status);
  axios.get = async (url) => ({ data: { data: url.includes("/flights/") ? {
    id: 3,
    flightNumber: "DEMO 3",
    departureAirportId: "AAA",
    arrivalAirportId: "BBB",
    departureTime: new Date(Date.now() + 3_600_000),
    arrivalTime: new Date(Date.now() + 7_200_000),
    price: 2400,
    airplaneId: 2,
  } : {} } });
  axios.post = async () => { state.releaseCalls += 1; return { data: { success: true } }; };
  Queue.connectQueue = async () => true;
  Queue.sendData = async (payload, eventId) => { state.published.push({ payload, eventId }); };
}

test.beforeEach(() => setup());
test.afterEach(() => {
  db.sequelize.transaction = original.transaction;
  Booking.create = original.bookingCreate;
  Booking.findOne = original.bookingFindOne;
  Booking.findAndCountAll = original.bookingFindAndCountAll;
  Booking.findByPk = original.bookingFindByPk;
  Booking.update = original.bookingUpdate;
  Outbox.create = original.outboxCreate;
  Outbox.findOne = original.outboxFindOne;
  Outbox.findAll = original.outboxFindAll;
  axios.get = original.axiosGet;
  axios.post = original.axiosPost;
  Queue.connectQueue = original.connectQueue;
  Queue.sendData = original.sendData;
});

test("booking requires one valid passenger name per reserved seat", () => {
  assert.throws(() => validateBookingRequest({ flightId: 3, userId: 8, noofSeats: 0, passengers: [] }));
  assert.throws(() => validateBookingRequest({ flightId: 3, userId: 8, noofSeats: 2, passengers: [{ fullName: "One" }] }));
  assert.throws(() => validateBookingRequest({ flightId: 3, userId: 8, noofSeats: 1, passengers: [{ fullName: " " }] }));
  assert.equal(validateBookingRequest({ flightId: 3, userId: 8, noofSeats: 1, passengers: [{ fullName: " One " }] }).passengers[0].fullName, "One");
});

test("unknown flight lookup retains the downstream 404 before reservation", async () => {
  axios.get = async () => {
    throw Object.assign(new Error("Request failed"), {
      response: { status: 404, data: { error: { message: "Flight not found" } } },
    });
  };
  await assert.rejects(BookingService.createBooking({
    flightId: 3, userId: 8, noofSeats: 1, passengers: [{ fullName: "Passenger" }],
  }), { statusCode: 404, explanation: "Flight not found" });
});

test("departed flight retains the reservation conflict after compensation", async (t) => {
  state.booking.status = "reservation_pending";
  Booking.create = async () => state.booking;
  t.mock.method(db.Passenger, "bulkCreate", async () => []);
  axios.post = async (url) => {
    if (url.endsWith("/release")) {
      state.releaseCalls++;
      return { data: { success: true } };
    }
    throw Object.assign(new Error("Request failed"), {
      response: { status: 409, data: { error: { message: "Flight has already departed" } } },
    });
  };
  await assert.rejects(BookingService.createBooking({
    flightId: 3, userId: 8, noofSeats: 1, passengers: [{ fullName: "Passenger" }],
  }), { statusCode: 409, explanation: "Flight has already departed" });
  assert.equal(state.releaseCalls, 1);
  assert.equal(state.booking.status, "cancelled");
});

test("failed Booking DB persistence never calls the Flight reservation endpoint", async () => {
  let reserveCalls = 0;
  axios.post = async () => { reserveCalls += 1; };
  await assert.rejects(BookingService.createBooking({
    flightId: 3,
    userId: 8,
    noofSeats: 1,
    passengers: [{ fullName: "Passenger" }],
  }), /booking write injected failure/);
  assert.equal(reserveCalls, 0);
});

test("payment checks owner and persisted amount before changing state", async () => {
  await assert.rejects(BookingService.makePayment({ bookingId: 23, userId: 99, totalCost: 2400, idempotencyKey: "request-1" }), { statusCode: 404 });
  await assert.rejects(BookingService.makePayment({ bookingId: 23, userId: 8, totalCost: 1, idempotencyKey: "request-2" }), { statusCode: 400 });
  assert.equal(state.booking.status, "initiated");
  assert.equal(state.outbox.length, 0);
});

test("idempotent replay of a paid booking still validates the persisted amount", async () => {
  state.booking.status = "booked";
  state.booking.paymentIdempotencyKey = "payment-key-23";
  await assert.rejects(BookingService.makePayment({
    bookingId: 23,
    userId: 8,
    totalCost: 1,
    idempotencyKey: "payment-key-23",
  }), { statusCode: 400 });
  assert.equal(state.outbox.length, 0);
  assert.equal(state.published.length, 0);
});

test("booking history and detail reads are scoped to the authenticated owner", async () => {
  await assert.rejects(BookingService.getBookingById(23, 99), { statusCode: 404 });
  const result = await BookingService.getBookingsByUser(8, 1, 500);
  assert.equal(result.items.length, 1);
  assert.equal(result.pagination.limit, 50);
  const otherUser = await BookingService.getBookingsByUser(99, 1, 20);
  assert.equal(otherUser.items.length, 0);
});

test("concurrent identical successful payments transition once and publish one notification", async () => {
  setup();
  const input = { bookingId: 23, userId: 8, totalCost: 2400, idempotencyKey: "payment-key-23" };
  const results = await Promise.all([
    BookingService.makePayment(input),
    BookingService.makePayment(input),
  ]);
  assert.equal(state.booking.status, "booked");
  assert.equal(state.booking.paymentIdempotencyKey, input.idempotencyKey);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.published.length, 1);
  assert.equal(results.filter((result) => result.idempotent).length, 1);
  assert.equal(results.find((result) => !result.idempotent).booking.status, "booked");
});

test("expired payment cancels and releases inventory without creating a success notification", async () => {
  setup({ expired: true });
  await assert.rejects(BookingService.makePayment({
    bookingId: 23,
    userId: 8,
    totalCost: 2400,
    idempotencyKey: "payment-key-expired",
  }), { statusCode: 409 });
  assert.equal(state.booking.status, "cancelled");
  assert.equal(state.releaseCalls, 1);
  assert.equal(state.outbox.length, 0);
  assert.equal(state.published.length, 0);
});
