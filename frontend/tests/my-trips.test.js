import test from "node:test";
import assert from "node:assert/strict";

import { ApiError } from "../src/api/client.js";
import {
  HOLD_EXPIRY_MS,
  formatHoldCountdown,
  createTripsController,
  holdExpiryAt,
  holdRemainingMs,
  isCancellableBooking,
  isPayableBooking,
  toTripSummary,
  TRIPS_PAGE_SIZE,
} from "../src/my-trips/trips-controller.js";

const CREATED_AT = "2027-01-01T10:00:00.000Z";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function trip(id, status, extra = {}) {
  return {
    id,
    flightId: 100 + id,
    status,
    noofSeats: 2,
    totalCost: 8400,
    createdAt: CREATED_AT,
    paidAt: null,
    passengers: [{ id: id * 10, fullName: `Traveller ${id}A` }, { id: id * 10 + 1, fullName: `Traveller ${id}B` }],
    flight: {
      id: 100 + id,
      flightNumber: `AE-${id}`,
      departureAirportId: "DEL",
      arrivalAirportId: "BOM",
      departureTime: "2027-02-01T09:00:00.000Z",
      arrivalTime: "2027-02-01T11:00:00.000Z",
      price: 4200,
      boardingGate: null,
    },
    ...extra,
  };
}

function pageOf(items, page, totalPages) {
  return { items, pagination: { page, limit: TRIPS_PAGE_SIZE, total: totalPages * TRIPS_PAGE_SIZE, totalPages } };
}

function createRequest(handler) {
  const calls = [];
  const request = async (path, options = {}) => {
    calls.push({ path, ...options });
    return handler(path, options, calls);
  };
  return { request, calls };
}

test("account A is cleared on logout and account B never sees A's bookings", async () => {
  let activeToken = "token-a";
  const { request, calls } = createRequest((path, options) => {
    const ownTrip = options.token === "token-a" ? trip(1, "initiated") : trip(9, "booked");
    return Promise.resolve(pageOf([ownTrip], 1, 1));
  });
  const controller = createTripsController({ token: "token-a", request });

  await controller.start();
  assert.deepEqual(controller.getSnapshot().items.map((item) => item.id), [1]);
  assert.match(JSON.stringify(controller.getSnapshot().items), /Traveller 1A/);

  controller.setToken("");
  assert.deepEqual(controller.getSnapshot().items, []);
  assert.equal(controller.getSnapshot().detail, null);
  assert.equal(controller.getSnapshot().selectedId, null);
  assert.equal(controller.getSnapshot().page, 1);
  assert.doesNotMatch(JSON.stringify(controller.getSnapshot()), /Traveller 1A/);

  activeToken = "token-b";
  controller.setToken(activeToken);
  await controller.start();
  assert.deepEqual(controller.getSnapshot().items.map((item) => item.id), [9]);
  assert.doesNotMatch(JSON.stringify(controller.getSnapshot()), /Traveller 1A/);
  assert.deepEqual(calls.map((call) => call.token), ["token-a", "token-b"]);
  assert.ok(calls.every((call) => !/userId/.test(call.path)));
});

test("an older account's in-flight response is ignored after switching accounts", async () => {
  const oldResponse = deferred();
  const newResponse = deferred();
  let callCount = 0;
  const request = () => {
    callCount += 1;
    return callCount === 1 ? oldResponse.promise : newResponse.promise;
  };
  const controller = createTripsController({ token: "token-a", request });

  const firstLoad = controller.start();
  controller.setToken("token-b");
  const secondLoad = controller.start();
  newResponse.resolve(pageOf([trip(9, "booked")], 1, 1));
  await secondLoad;
  oldResponse.resolve(pageOf([trip(1, "initiated")], 1, 1));
  await firstLoad;

  assert.deepEqual(controller.getSnapshot().items.map((item) => item.id), [9]);
  assert.doesNotMatch(JSON.stringify(controller.getSnapshot()), /Traveller 1A/);
});

test("nullable flight data keeps a readable booking summary without passenger names", () => {
  const summary = toTripSummary(trip(3, "initiated", { flight: null }));

  assert.equal(summary.flightAvailable, false);
  assert.equal(summary.flightNumber, "Flight details unavailable");
  assert.equal(summary.from, "—");
  assert.equal(summary.to, "—");
  assert.equal(summary.reference, "#3");
  assert.equal(summary.amount, 8400);
  assert.doesNotMatch(JSON.stringify(summary), /Traveller 3A|Traveller 3B/);
});

test("pagination requests ten records per page and exposes the next page", async () => {
  const { request, calls } = createRequest((path) => {
    return Promise.resolve(path.includes("page=2")
      ? pageOf([trip(12, "initiated")], 2, 2)
      : pageOf([trip(11, "initiated")], 1, 2));
  });
  const controller = createTripsController({ token: "token-a", request });

  await controller.start();
  assert.equal(controller.getSnapshot().pagination.totalPages, 2);
  await controller.goToPage(2);

  assert.equal(controller.getSnapshot().page, 2);
  assert.deepEqual(controller.getSnapshot().items.map((item) => item.id), [12]);
  assert.equal(calls[1].path, "/bookingService/api/v1/bookings?page=2&limit=10");
  assert.ok(calls.every((call) => !/userId/.test(call.path)));
});

test("post-payment refresh loads page one with a distinct refreshing state", async () => {
  const response = deferred();
  const { request, calls } = createRequest(() => response.promise);
  const controller = createTripsController({ token: "token-a", request });

  const loading = controller.start({ reason: "payment" });
  assert.equal(controller.getSnapshot().listStatus, "refreshing");
  assert.equal(controller.getSnapshot().refreshReason, "payment");
  response.resolve(pageOf([trip(1, "booked", { paidAt: "2027-01-01T10:02:00.000Z" })], 1, 1));
  await loading;

  assert.equal(controller.getSnapshot().listStatus, "ready");
  assert.equal(controller.getSnapshot().items[0].status, "booked");
  assert.equal(calls[0].path, "/bookingService/api/v1/bookings?page=1&limit=10");
});

test("unpaid cancellation is confirmation-gated and applies the server result", async () => {
  const { request, calls } = createRequest((path, options) => {
    if (path.endsWith("/cancel")) {
      assert.equal(options.method, "POST");
      return Promise.resolve({ ...trip(42, "cancelled"), passengers: trip(42, "cancelled").passengers });
    }
    return Promise.resolve(path.includes("?") ? pageOf([trip(42, "initiated")], 1, 1) : trip(42, "initiated"));
  });
  const controller = createTripsController({ token: "token-a", request });

  await controller.start();
  await controller.openDetail(42);
  assert.equal(isCancellableBooking(controller.getSnapshot().detail), true);
  controller.beginCancel();
  assert.equal(controller.getSnapshot().cancelStatus, "confirming");
  assert.equal(calls.filter((call) => call.path.endsWith("/cancel")).length, 0);

  await controller.confirmCancel();
  assert.equal(controller.getSnapshot().cancelStatus, "idle");
  assert.equal(controller.getSnapshot().detail.status, "cancelled");
  assert.equal(controller.getSnapshot().items[0].status, "cancelled");
  assert.match(controller.getSnapshot().actionNotice, /cancelled/i);
  assert.equal(calls.filter((call) => call.path.endsWith("/cancel")).length, 1);
});

test("a paid booking never exposes cancellation, even when handlers are replayed", async () => {
  const { request, calls } = createRequest((path) => {
    return Promise.resolve(path.includes("?") ? pageOf([trip(7, "booked")], 1, 1) : trip(7, "booked"));
  });
  const controller = createTripsController({ token: "token-a", request });

  await controller.start();
  await controller.openDetail(7);
  controller.beginCancel();
  await controller.confirmCancel();
  controller.beginCancel();
  await controller.confirmCancel();

  assert.equal(isCancellableBooking(controller.getSnapshot().detail), false);
  assert.equal(controller.getSnapshot().cancelStatus, "idle");
  assert.equal(calls.filter((call) => call.path.endsWith("/cancel")).length, 0);
});

test("a cancellation conflict rechecks the saved booking status without logging out", async () => {
  let detailReads = 0;
  const authExpired = [];
  const { request, calls } = createRequest((path) => {
    if (path.endsWith("/cancel")) return Promise.reject(new ApiError("Booking is not cancellable", { status: 409 }));
    if (path.includes("?")) return Promise.resolve(pageOf([trip(5, "initiated")], 1, 1));
    detailReads += 1;
    return Promise.resolve(trip(5, detailReads === 1 ? "initiated" : "booked"));
  });
  const controller = createTripsController({
    token: "token-a",
    request,
    onAuthExpired: () => authExpired.push(true),
  });

  await controller.start();
  await controller.openDetail(5);
  controller.beginCancel();
  await controller.confirmCancel();

  assert.equal(calls.filter((call) => call.path.endsWith("/cancel")).length, 1);
  assert.equal(detailReads, 2);
  assert.equal(controller.getSnapshot().detail.status, "booked");
  assert.equal(controller.getSnapshot().items[0].status, "booked");
  assert.equal(authExpired.length, 0);
});

test("401 expires the session while a 400 validation error stays local", async () => {
  const authExpired = [];
  const validation = createTripsController({
    token: "token-a",
    request: () => Promise.reject(new ApiError("limit must be a positive integer", { status: 400 })),
    onAuthExpired: () => authExpired.push("unexpected"),
  });
  await validation.start();
  assert.equal(validation.getSnapshot().listStatus, "error");
  assert.match(validation.getSnapshot().listError, /limit must be a positive integer/);
  assert.equal(authExpired.length, 0);

  const unauthorized = createTripsController({
    token: "token-a",
    request: () => Promise.reject(new ApiError("Authenticated user identity is missing", { status: 401 })),
    onAuthExpired: () => authExpired.push("expired"),
  });
  await unauthorized.start();
  assert.deepEqual(authExpired, ["expired"]);
  assert.deepEqual(unauthorized.getSnapshot().items, []);
});

test("hold expiry is derived from createdAt plus five minutes", () => {
  const booking = trip(1, "initiated");
  const createdAt = Date.parse(CREATED_AT);

  assert.equal(holdExpiryAt(booking), createdAt + HOLD_EXPIRY_MS);
  assert.equal(holdRemainingMs(booking, createdAt + HOLD_EXPIRY_MS - 65000), 65000);
  assert.equal(formatHoldCountdown(65000), "1:05");
  assert.equal(holdExpiryAt(trip(1, "booked")), null);
  assert.equal(isPayableBooking(trip(1, "initiated")), true);
  assert.equal(isPayableBooking(trip(1, "reservation_pending")), false);
});
