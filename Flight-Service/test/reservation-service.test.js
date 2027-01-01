const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/models");
const ReservationService = require("../src/services/reservation-service");

function installReservationStore(initialSeats) {
  const state = { seats: initialSeats, reservations: new Map(), untilDeparture: 1, updates: 0, commits: 0, rollbacks: 0 };
  db.sequelize.transaction = async () => ({
    LOCK: { UPDATE: "UPDATE" },
    finished: null,
    async commit() { state.commits++; this.finished = "commit"; },
    async rollback() { state.rollbacks++; this.finished = "rollback"; },
  });
  db.sequelize.query = async (sql, { replacements, transaction }) => {
    assert.equal(transaction.finished, null);
    assert.match(sql, /WHERE id = :flightId AND totalSeats >= :seats/);
    assert.match(sql, /AND departureTime > CURRENT_TIMESTAMP/);
    state.updates++;
    if (replacements.flightId !== 1 || state.untilDeparture <= 0) return 0;
    if (state.seats < replacements.seats) return 0;
    state.seats -= replacements.seats;
    return 1;
  };
  db.Flight.findByPk = async (id, { attributes, transaction, raw }) => {
    assert.equal(transaction.finished, null);
    assert.equal(raw, true);
    assert.equal(attributes[1][0].val, "departureTime <= CURRENT_TIMESTAMP");
    assert.equal(attributes[1][1], "departed");
    return id === 1 ? { id, departed: Number(state.untilDeparture <= 0) } : null;
  };
  db.FlightReservation.findOne = async ({ where }) => state.reservations.get(where.bookingId) || null;
  db.FlightReservation.create = async (row) => {
    const reservation = {
      ...row,
      async update(values) { Object.assign(this, values); },
    };
    state.reservations.set(row.bookingId, reservation);
    return reservation;
  };
  return state;
}

test("reservation rejects zero, negative, fractional and unsafe quantities", () => {
  for (const seats of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => ReservationService.validateReservationInput({ bookingId: 1, flightId: 1, seats }));
  }
});

test("conditional reservation permits only one of two concurrent final-seat requests", async () => {
  const state = installReservationStore(1);
  const results = await Promise.allSettled([
    ReservationService.reserveSeats({ bookingId: 10, flightId: 1, seats: 1 }),
    ReservationService.reserveSeats({ bookingId: 11, flightId: 1, seats: 1 }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  const failure = results.find(result => result.status === "rejected").reason;
  assert.equal(failure.statusCode, 409);
  assert.match(failure.message, /Not enough seats/);
  assert.equal(state.rollbacks, 1);
  assert.equal(state.commits, 1);
  assert.equal(state.seats, 0);
  assert.equal(state.reservations.size, 1);
});

const request = { bookingId: 10, flightId: 1, seats: 2 };

test("at or after departure, a new hold conflicts without changing inventory", async () => {
  for (const offset of [0, -1]) {
    const state = installReservationStore(4);
    state.untilDeparture = offset;
    await assert.rejects(ReservationService.reserveSeats(request), { statusCode: 409, message: /already departed/ });
    assert.equal(state.seats, 4);
    assert.equal(state.reservations.size, 0);
    assert.equal(state.rollbacks, 1);
    assert.equal(state.commits, 0);
  }
});

test("unknown flight remains a 404", async () => {
  const state = installReservationStore(4);
  await assert.rejects(ReservationService.reserveSeats({ ...request, flightId: 99 }), { statusCode: 404 });
  assert.equal(state.rollbacks, 1);
  assert.equal(state.seats, 4);
});

test("a valid future flight commits the requested seats", async () => {
  const state = installReservationStore(4);
  assert.deepEqual(await ReservationService.reserveSeats(request), { ...request, status: "reserved", idempotent: false });
  assert.equal(state.seats, 2);
  assert.equal(state.reservations.get(10).seats, 2);
  assert.equal(state.commits, 1);
});

test("replaying a reserved booking after departure skips the inventory update", async () => {
  const state = installReservationStore(2);
  await ReservationService.reserveSeats(request);
  state.untilDeparture = -1;
  assert.deepEqual(await ReservationService.reserveSeats(request), { ...request, status: "reserved", idempotent: true });
  assert.equal(state.updates, 1);
  assert.equal(state.seats, 0);
  assert.equal(state.reservations.size, 1);
});

test("release is idempotent and returns seats only once", async () => {
  const state = installReservationStore(0);
  state.reservations.set(10, {
    bookingId: 10,
    flightId: 1,
    seats: 1,
    status: "reserved",
    async update(values) { Object.assign(this, values); },
  });
  db.sequelize.query = async (sql, { replacements }) => {
    assert.match(sql, /SET totalSeats = totalSeats \+ :seats/);
    state.seats += replacements.seats;
    return 1;
  };
  await ReservationService.releaseSeats(10);
  await ReservationService.releaseSeats(10);
  assert.equal(state.seats, 1);
  assert.equal(state.reservations.get(10).status, "released");
});
