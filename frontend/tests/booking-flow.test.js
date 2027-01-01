import test from "node:test";
import assert from "node:assert/strict";

import { ApiError } from "../src/api/client.js";
import {
  buildPaymentRequest,
  buildReservationRequest,
  classifyCreationFailure,
  classifyPaymentFailure,
  createRequestGate,
  findMatchingBookings,
  getPaymentKeyForBooking,
  paymentOutcomeForBooking,
} from "../src/checkout/booking-flow.js";

test("a two-person reservation trims both names and omits userId", () => {
  const request = buildReservationRequest(17, [
    { fullName: "  Asha Rao  " },
    { fullName: " Vikram Shah " },
  ]);

  assert.deepEqual(request, {
    payload: {
      flightId: 17,
      noofSeats: 2,
      passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }],
    },
  });
  assert.equal("userId" in request.payload, false);
});

test("missing, whitespace-only, and overlong names are rejected", () => {
  const missing = buildReservationRequest(17, [{ fullName: "Asha Rao" }, {}]);
  assert.match(missing.error, /traveller 2/i);

  const whitespace = buildReservationRequest(17, [{ fullName: "   " }]);
  assert.match(whitespace.error, /traveller 1/i);

  const overlong = buildReservationRequest(17, [{ fullName: "A".repeat(151) }]);
  assert.match(overlong.error, /150 characters or fewer/i);

  const maximum = buildReservationRequest(17, [{ fullName: "A".repeat(150) }]);
  assert.equal(maximum.payload.passengers[0].fullName.length, 150);
});

test("payment bodies use only the saved booking id and amount", () => {
  const request = buildPaymentRequest({ id: 42, totalCost: 8400, userId: 999 });

  assert.deepEqual(request, { payload: { bookingId: 42, totalCost: 8400 } });
  assert.equal("userId" in request.payload, false);
});

test("the request gate ignores a duplicate click until the first request settles", async () => {
  const gate = createRequestGate();
  let calls = 0;
  let release;
  const first = gate.run(() => {
    calls += 1;
    return new Promise((resolve) => { release = resolve; });
  });

  assert.equal(gate.active, true);
  assert.deepEqual(await gate.run(() => { calls += 1; return "duplicate"; }), { started: false });
  assert.equal(calls, 1);

  release("created");
  assert.deepEqual(await first, { started: true, value: "created" });
  assert.equal(gate.active, false);
});

test("duplicate payment clicks reuse one idempotency key", () => {
  const keys = new Map();
  let generated = 0;
  const createKey = () => `key-${++generated}`;

  const first = getPaymentKeyForBooking(keys, 42, createKey);
  const second = getPaymentKeyForBooking(keys, 42, createKey);
  const anotherBooking = getPaymentKeyForBooking(keys, 43, createKey);

  assert.equal(first, "key-1");
  assert.equal(second, first);
  assert.equal(anotherBooking, "key-2");
  assert.equal(generated, 2);
});

test("a lost payment response requires a status read instead of a blind retry", () => {
  const lost = new ApiError("Unable to reach the server.", { status: 0 });
  assert.equal(classifyPaymentFailure(lost).action, "reconcile");

  const paidElsewhere = paymentOutcomeForBooking({ id: 42, status: "booked" });
  assert.equal(paidElsewhere.kind, "paid");

  const stillUnpaid = paymentOutcomeForBooking({ id: 42, status: "initiated" });
  assert.equal(stillUnpaid.kind, "retry");
});

test("an expired reservation blocks payment retry", () => {
  const expired = new ApiError("Booking has expired and was cancelled", { status: 409 });
  assert.equal(classifyPaymentFailure(expired).action, "blocked");
  assert.equal(paymentOutcomeForBooking({ id: 42, status: "cancelled" }).kind, "blocked");
});

test("a lost creation response requires a history check", () => {
  assert.equal(classifyCreationFailure(new ApiError("Unable to reach the server.", { status: 0 })).action, "check-history");
  assert.equal(classifyCreationFailure(new ApiError("Seats unavailable", { status: 409 })).action, "show-error");
});

test("history matching requires the same flight, seat count, and passenger list", () => {
  const attempted = {
    flightId: 17,
    passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }],
  };
  const bookings = [
    { id: 1, flightId: 17, noofSeats: 2, passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }] },
    { id: 2, flightId: 17, noofSeats: 2, passengers: [{ fullName: "Asha Rao" }, { fullName: "Someone Else" }] },
    { id: 3, flightId: 18, noofSeats: 2, passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }] },
  ];

  assert.deepEqual(findMatchingBookings(bookings, attempted).map((booking) => booking.id), [1]);
});

test("throttled and conflicting payments require reconciliation before retry", () => {
  for (const status of [429, 409]) {
    assert.equal(classifyPaymentFailure(new ApiError("Please retry", { status })).action, "reconcile");
  }
});
