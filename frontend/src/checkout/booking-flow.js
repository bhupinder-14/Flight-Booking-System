export const MAX_PASSENGER_NAME_LENGTH = 150;

const RESERVED_STATUSES = new Set(["initiated", "pending"]);

export function buildPassengers(travellers) {
  if (!Array.isArray(travellers) || travellers.length === 0) {
    return { error: "At least one traveller is required." };
  }
  const passengers = [];
  for (let index = 0; index < travellers.length; index += 1) {
    const rawName = travellers[index]?.fullName;
    const fullName = typeof rawName === "string" ? rawName.trim() : "";
    if (!fullName) return { error: `Enter the full name for traveller ${index + 1}.` };
    if (fullName.length > MAX_PASSENGER_NAME_LENGTH) {
      return { error: `Traveller ${index + 1}'s full name must be 150 characters or fewer.` };
    }
    passengers.push({ fullName });
  }
  return { passengers };
}

export function buildReservationRequest(flightId, travellerDetails) {
  const normalizedFlightId = Number(flightId);
  if (!Number.isSafeInteger(normalizedFlightId) || normalizedFlightId <= 0) {
    return { error: "A valid flight is required." };
  }
  const { passengers, error } = buildPassengers(travellerDetails);
  if (error) return { error };
  return { payload: { flightId: normalizedFlightId, noofSeats: passengers.length, passengers } };
}

export function buildPaymentRequest(booking) {
  const bookingId = Number(booking?.id);
  const totalCost = Number(booking?.totalCost);
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
    return { error: "A valid booking is required before payment." };
  }
  if (!Number.isSafeInteger(totalCost) || totalCost < 0) {
    return { error: "The booking amount is unavailable. Check the booking before paying." };
  }
  return { payload: { bookingId, totalCost } };
}

export function isAmbiguousFailure(error) {
  const status = Number(error?.status);
  return !Number.isFinite(status) || status === 0 || status === 408 || status >= 500;
}

export function classifyCreationFailure(error) {
  if (isAmbiguousFailure(error)) {
    return {
      action: "check-history",
      message: "We couldn't confirm whether your seats were reserved. Check booking history before trying again.",
    };
  }
  return { action: "show-error", message: error?.message || "We couldn't create this reservation." };
}

export function classifyPaymentFailure(error) {
  const status = Number(error?.status);
  const detail = error?.message || "";
  if (status === 429) {
    return { action: "reconcile", message: "Too many requests. Wait before checking the booking and retrying payment." };
  }
  if (status === 409 && /expired/i.test(detail)) {
    return {
      action: "blocked",
      message: "This reservation expired and was cancelled, so its seats were released. Start a new search to book again.",
    };
  }
  if (isAmbiguousFailure(error)) {
    return {
      action: "reconcile",
      message: "We couldn't confirm whether payment completed. Check this booking's status before trying again.",
    };
  }
  if (status === 409) {
    return {
      action: "reconcile",
      message: "This booking can't be paid as shown. Check its status before trying again.",
    };
  }
  return { action: "blocked", message: error?.message || "Payment could not be completed." };
}

export function paymentOutcomeForBooking(booking) {
  if (!booking?.id) {
    return { kind: "error", message: "The Booking Service did not return a usable booking." };
  }
  if (booking.status === "booked") {
    return {
      kind: "paid",
      message: "Payment completed. Your confirmed booking details were loaded from the Booking Service.",
    };
  }
  if (RESERVED_STATUSES.has(booking.status)) {
    return {
      kind: "retry",
      message: "This reservation is still unpaid. You can retry payment now; the same payment key will be reused.",
    };
  }
  if (booking.status === "cancelled") {
    return {
      kind: "blocked",
      message: "This reservation is cancelled and its seats are no longer held. Start a new search to book again.",
    };
  }
  if (booking.status === "reservation_pending") {
    return {
      kind: "blocked",
      message: "Seats are still being confirmed for this booking. Check its status again shortly.",
    };
  }
  return { kind: "blocked", message: "This booking is not payable in its current state." };
}

export function findMatchingBookings(bookings, { flightId, passengers }) {
  if (!Array.isArray(bookings) || !Array.isArray(passengers) || passengers.length === 0) return [];
  const expectedNames = passengers.map((passenger) => passenger.fullName.trim().toLocaleLowerCase());
  return bookings.filter((booking) => {
    if (Number(booking?.flightId) !== Number(flightId) || Number(booking?.noofSeats) !== expectedNames.length) {
      return false;
    }
    if (!Array.isArray(booking.passengers) || booking.passengers.length !== expectedNames.length) return false;
    return booking.passengers.every((passenger, index) =>
      typeof passenger?.fullName === "string"
      && passenger.fullName.trim().toLocaleLowerCase() === expectedNames[index]
    );
  });
}

export function makeIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `aero-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getPaymentKeyForBooking(keysById, bookingId, createKey = makeIdempotencyKey) {
  const normalizedId = Number(bookingId);
  if (!Number.isSafeInteger(normalizedId) || normalizedId <= 0) {
    throw new Error("A valid booking is required to create a payment key.");
  }
  let key = keysById.get(normalizedId);
  if (typeof key !== "string" || !key) {
    key = createKey();
    if (typeof key !== "string" || !key) throw new Error("Unable to create a payment key.");
    keysById.set(normalizedId, key);
  }
  return key;
}

export function createRequestGate() {
  let active = false;
  return {
    get active() {
      return active;
    },
    async run(operation) {
      if (active) return { started: false };
      active = true;
      try {
        return { started: true, value: await operation() };
      } finally {
        active = false;
      }
    },
  };
}
