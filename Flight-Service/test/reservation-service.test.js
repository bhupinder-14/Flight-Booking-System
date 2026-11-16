const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/models");
const ReservationService = require("../src/services/reservation-service");

function installReservationStore(initialSeats) {
  const state = { seats: initialSeats, reservations: new Map() };
  db.sequelize.transaction = async () => ({
    LOCK: { UPDATE: "UPDATE" },
    finished: null,
    async commit() { this.finished = "commit"; },
    async rollback() { this.finished = "rollback"; },
  });
  db.sequelize.query = async (sql, { replacements }) => {
    assert.match(sql, /WHERE id = :flightId AND totalSeats >= :seats/);
    if (state.seats < replacements.seats) return 0;
    state.seats -= replacements.seats;
    return 1;
  };
  db.Flight.findByPk = async (id) => id === 1 ? { id } : null;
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
