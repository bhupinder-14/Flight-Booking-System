import test from "node:test";
import assert from "node:assert/strict";
import { boardFlights, dateLabel, duration, localDay, unavailable } from "../src/journey.js";

const flight = { departureTime: "2030-01-01T23:45:00Z", arrivalTime: "2030-01-02T01:00:00Z", totalSeats: 2, price: 750 };

test("search uses the local calendar on either side of UTC midnight", () => {
  const before = process.env.TZ;
  try {
    for (const [zone, expected] of [["Asia/Kolkata", "2030-01-02"], ["America/Los_Angeles", "2030-01-01"]]) {
      process.env.TZ = zone;
      assert.equal(localDay(new Date("2030-01-02T00:01:00Z")), expected);
      assert.equal(localDay(new Date("2030-01-01T23:59:00Z")), expected);
      assert.equal(dateLabel("2030-01-02"), dateLabel(new Date(2030, 0, 2, 12)));
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("duration crosses midnight and departure and capacity checks are inclusive", () => {
  const departure = Date.parse(flight.departureTime);
  assert.equal(duration(flight), "1h 15m");
  assert.equal(unavailable(flight, 2, departure - 1), "");
  assert.equal(unavailable(flight, 3, departure - 1), "Not enough seats");
  assert.equal(unavailable(flight, 2, departure), "Departed");
});

test("fare ceiling and three sorts keep the original schedule intact", () => {
  const early = { ...flight, departureTime: "2030-01-01T18:00:00Z", price: 950 };
  const list = [flight, early];
  assert.deepEqual(boardFlights(list, "price_ASC", 749), []);
  assert.deepEqual(boardFlights(list, "price_ASC", 750), [flight]);
  assert.deepEqual(boardFlights(list, "price_DESC", 950), [early, flight]);
  assert.deepEqual(boardFlights(list, "departureTime_ASC", 950), [early, flight]);
  assert.deepEqual(list, [flight, early]);
});
