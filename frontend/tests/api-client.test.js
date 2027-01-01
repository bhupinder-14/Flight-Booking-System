import test from "node:test";
import assert from "node:assert/strict";

import { ApiError, api } from "../src/api/client.js";
import { buildPaymentRequest, buildReservationRequest } from "../src/checkout/booking-flow.js";

test("booking creation sends passengers and unwraps only data from the response", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const request = buildReservationRequest(17, [
    { fullName: " Asha Rao " },
    { fullName: "Vikram Shah " },
  ]);
  const booking = {
    id: 42,
    totalCost: 8400,
    status: "initiated",
    passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }],
  };
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ success: true, data: booking }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };

  const result = await api("/bookingService/api/v1/bookings", {
    token: "signed-jwt",
    method: "POST",
    body: request.payload,
  });

  assert.equal(captured.url, "/bookingService/api/v1/bookings");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers["x-access-token"], "signed-jwt");
  assert.equal(captured.options.headers["Content-Type"], "application/json");
  const sent = JSON.parse(captured.options.body);
  assert.deepEqual(sent, {
    flightId: 17,
    noofSeats: 2,
    passengers: [{ fullName: "Asha Rao" }, { fullName: "Vikram Shah" }],
  });
  assert.equal("userId" in sent, false);
  assert.deepEqual(result, booking);
});

test("payment sends the stable key and no userId, and keeps the server payment result", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const request = buildPaymentRequest({ id: 42, totalCost: 8400 });
  const payment = {
    status: "succeeded",
    idempotent: false,
    booking: { id: 42, totalCost: 8400, status: "booked" },
    notificationStatus: "pending",
  };
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ success: true, data: payment }), { status: 200 });
  };

  const result = await api("/bookingService/api/v1/bookings/payments", {
    token: "signed-jwt",
    method: "POST",
    headers: { "x-idempotency-key": "stable-payment-key" },
    body: request.payload,
  });

  assert.equal(captured.options.headers["x-idempotency-key"], "stable-payment-key");
  assert.deepEqual(JSON.parse(captured.options.body), { bookingId: 42, totalCost: 8400 });
  assert.deepEqual(result, payment);
});

test("a dropped payment connection becomes an error with unknown outcome", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => { throw new TypeError("connection dropped after request body"); };

  await assert.rejects(
    api("/bookingService/api/v1/bookings/payments", { token: "signed-jwt", method: "POST", body: { bookingId: 42, totalCost: 8400 } }),
    (error) => error instanceof ApiError && error.status === 0 && error.code === "NETWORK_ERROR"
  );
});

test("an expiry response keeps the server conflict status and message", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: { code: "PAYMENT_FAILED", message: "Booking has expired and was cancelled" },
  }), { status: 409 });

  await assert.rejects(
    api("/bookingService/api/v1/bookings/payments", { token: "signed-jwt", method: "POST", body: { bookingId: 42, totalCost: 8400 } }),
    (error) => error instanceof ApiError
      && error.status === 409
      && error.code === "PAYMENT_FAILED"
      && error.message === "Booking has expired and was cancelled"
  );
});

test("throttling preserves 429 even for a non-JSON Gateway response", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => new Response("Too many requests", { status: 429 });
  await assert.rejects(api("/flights"), error => error.status === 429 && /wait/i.test(error.message));
});
