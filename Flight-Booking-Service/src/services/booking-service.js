const axios = require("axios");
const { StatusCodes } = require("http-status-codes");

const { BookingRepository } = require("../repositories");
const { ServerConfig, Queue } = require("../config");
const db = require("../models");
const AppError = require("../utils/errors/app-error");
const { Enums } = require("../utils/common");
const { BOOKED, CANCELLED } = Enums.BOOKING_STATUS;
const { FLIGHT_BOOKING_EXPIRATION_TIME } = Enums;
const { RECEPIENT_EMAIL } = require("../config/server-config");
const { signBookingAssertion } = require("../utils/internal-auth");
const { validateBookingRequest } = require("../utils/booking-validation");

const bookingRepository = new BookingRepository();

function toBookingView(booking, flight = null) {
  const row = typeof booking.get === "function" ? booking.get({ plain: true }) : booking;
  return {
    id: row.id,
    userId: row.userId,
    flightId: row.flightId,
    status: row.status,
    noofSeats: row.noofSeats,
    totalCost: row.totalCost,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    paidAt: row.paidAt || null,
    passengers: (row.passengers || []).map((passenger) => ({
      id: passenger.id,
      fullName: passenger.fullName,
    })),
    flight,
  };
}

function toFlightView(flight) {
  if (!flight) return null;
  return {
    id: flight.id,
    flightNumber: flight.flightNumber,
    departureAirportId: flight.departureAirportId,
    arrivalAirportId: flight.arrivalAirportId,
    departureTime: flight.departureTime,
    arrivalTime: flight.arrivalTime,
    price: flight.price,
    boardingGate: flight.boardingGate,
  };
}

async function withFlightDetails(booking) {
  let flight = null;
  try {
    const response = await axios.get(
      `${ServerConfig.FLIGHT_SERVICE}/api/v1/flights/${booking.flightId}`,
      flightRequestConfig()
    );
    flight = toFlightView(response.data.data);
  } catch (error) {
    console.warn(`Flight details unavailable for booking ${booking.id}`);
  }
  return toBookingView(booking, flight);
}

function flightRequestConfig() {
  return {
    headers: {
      "x-internal-auth": signBookingAssertion({
        audience: "flight",
        secret: ServerConfig.BOOKING_FLIGHT_SECRET,
      }),
    },
  };
}

async function createBooking(data) {
  data = validateBookingRequest(data);

  const transaction = await db.sequelize.transaction();
  let booking;
  try {
    const flight = await axios.get(
      `${ServerConfig.FLIGHT_SERVICE}/api/v1/flights/${data.flightId}`,
      flightRequestConfig()
    );
    const flightData = flight.data.data;
    const totalBillingAmount = Number(data.noofSeats) * Number(flightData.price);
    booking = await bookingRepository.createBooking(
      {
        ...data,
        flightId: Number(data.flightId),
        userId: Number(data.userId),
        noofSeats: Number(data.noofSeats),
        passengers: data.passengers,
        totalCost: totalBillingAmount,
        reservationManaged: true,
        status: Enums.BOOKING_STATUS.RESERVATION_PENDING,
      },
      transaction
    );
    await transaction.commit();
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    if (error.response?.status === StatusCodes.NOT_FOUND) {
      throw new AppError(error.response.data?.error?.message || "Flight not found", StatusCodes.NOT_FOUND);
    }
    throw error;
  }

  try {
    await axios.post(
      `${ServerConfig.FLIGHT_SERVICE}/api/v1/internal/reservations`,
      { bookingId: booking.id, flightId: booking.flightId, seats: booking.noofSeats },
      flightRequestConfig()
    );
    const statusTransaction = await db.sequelize.transaction();
    try {
      const updated = await bookingRepository.update(
        booking.id,
        { status: Enums.BOOKING_STATUS.INITIATED },
        statusTransaction
      );
      await statusTransaction.commit();
      return withFlightDetails(updated);
    } catch (error) {
      if (!statusTransaction.finished) await statusTransaction.rollback();
      throw error;
    }
  } catch (error) {
    try {
      await cancelBooking(booking.id);
    } catch (compensationError) {
      console.error(`Reservation compensation deferred for booking ${booking.id}`);
    }
    const downstreamStatus = error.response?.status;
    const statusCode = downstreamStatus === StatusCodes.CONFLICT
      ? StatusCodes.CONFLICT
      : downstreamStatus === StatusCodes.NOT_FOUND
        ? StatusCodes.NOT_FOUND
        : StatusCodes.SERVICE_UNAVAILABLE;
    const message = error.response?.data?.error?.message || "Seat reservation failed; booking cancellation will be retried";
    throw new AppError(message, statusCode);
  }
}

async function getBookingById(bookingId, userId) {
  const booking = await bookingRepository.getOwned(bookingId, userId);
  if (!booking) throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
  return withFlightDetails(booking);
}

async function getBookingsByUser(userId, pageInput = 1, limitInput = 20) {
  const page = Number(pageInput);
  const requestedLimit = Number(limitInput);
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new AppError("page must be a positive integer", StatusCodes.BAD_REQUEST);
  }
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
    throw new AppError("limit must be a positive integer", StatusCodes.BAD_REQUEST);
  }
  const limit = Math.min(requestedLimit, 50);
  const { rows, count } = await bookingRepository.listOwned(userId, limit, (page - 1) * limit);
  const items = await Promise.all(rows.map(withFlightDetails));
  return { items, pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) } };
}

async function makePayment(data) {
  const bookingId = Number(data.bookingId);
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
    throw new AppError("bookingId must be a positive integer", StatusCodes.BAD_REQUEST);
  }
  if (typeof data.idempotencyKey !== "string" || data.idempotencyKey.trim().length < 1 || data.idempotencyKey.length > 128) {
    throw new AppError("A valid idempotency key is required", StatusCodes.BAD_REQUEST);
  }

  const initialBooking = await bookingRepository.getOwned(bookingId, Number(data.userId));
  if (!initialBooking) throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
  if (!Number.isSafeInteger(Number(data.totalCost)) || Number(data.totalCost) !== Number(initialBooking.totalCost)) {
    throw new AppError("Payment amount does not match the persisted booking amount", StatusCodes.BAD_REQUEST);
  }
  if (initialBooking.status === BOOKED) {
    if (initialBooking.paymentIdempotencyKey !== data.idempotencyKey) {
      throw new AppError("Booking has already been paid", StatusCodes.CONFLICT);
    }
    const outboxEvent = await db.NotificationOutbox.findOne({ where: { bookingId } });
    return {
      status: "succeeded",
      idempotent: true,
      booking: await withFlightDetails(initialBooking),
      notificationStatus: outboxEvent?.status === "delivered" ? "queued" : outboxEvent ? "pending" : "unknown",
    };
  }

  let flightData;
  try {
    const flight = await axios.get(
      `${ServerConfig.FLIGHT_SERVICE}/api/v1/flights/${initialBooking.flightId}`,
      flightRequestConfig()
    );
    flightData = flight.data.data;
  } catch {
    throw new AppError("Flight details are temporarily unavailable; payment was not completed", StatusCodes.SERVICE_UNAVAILABLE);
  }

  const transaction = await db.sequelize.transaction();
  let updatedBooking;
  let paymentExpired = false;
  try {
    const booking = await bookingRepository.getForUpdate(bookingId, transaction);
    if (booking.userId !== Number(data.userId)) {
      throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
    }
    if (booking.status === BOOKED) {
      if (booking.paymentIdempotencyKey !== data.idempotencyKey) {
        throw new AppError("Booking has already been paid", StatusCodes.CONFLICT);
      }
      await transaction.commit();
      const outboxEvent = await db.NotificationOutbox.findOne({ where: { bookingId } });
      return {
        status: "succeeded",
        idempotent: true,
        booking: await withFlightDetails(booking),
        notificationStatus: outboxEvent?.status === "delivered" ? "queued" : outboxEvent ? "pending" : "unknown",
      };
    }
    if (booking.status === CANCELLED || booking.status === Enums.BOOKING_STATUS.RESERVATION_PENDING) {
      throw new AppError("Booking is not payable in its current state", StatusCodes.CONFLICT);
    }
    if (booking.status !== Enums.BOOKING_STATUS.INITIATED && booking.status !== Enums.BOOKING_STATUS.PENDING) {
      throw new AppError("Booking is not payable in its current state", StatusCodes.CONFLICT);
    }
    if (Number(data.totalCost) !== Number(booking.totalCost)) {
      throw new AppError("Payment amount does not match the persisted booking amount", StatusCodes.BAD_REQUEST);
    }
    if (Date.now() - new Date(booking.createdAt).getTime() > FLIGHT_BOOKING_EXPIRATION_TIME * 60000) {
      paymentExpired = true;
      await transaction.rollback();
    } else {
      updatedBooking = await bookingRepository.update(
        bookingId,
        {
          status: BOOKED,
          paymentIdempotencyKey: data.idempotencyKey,
          paidAt: new Date(),
        },
        transaction
      );
      const eventId = `booking-payment-${bookingId}`;
      await db.NotificationOutbox.create({
        eventId,
        bookingId,
        eventType: "booking.confirmed",
        payload: {
          recepientEmail: RECEPIENT_EMAIL,
          subject: "Flight booked Successfully",
          text: `Booking successfully done for the booking id: ${bookingId}`,
          flightData: {
            flightId: flightData.id,
            flightNumber: flightData.flightNumber,
            departure: flightData.departureAirportId,
            arrival: flightData.arrivalAirportId,
            departureTime: flightData.departureTime,
            arrivalTime: flightData.arrivalTime,
            price: flightData.price,
            airline: flightData.airplaneId,
          },
          bookingDetails: {
            bookingId,
            noofSeats: booking.noofSeats,
            totalCost: booking.totalCost,
            userId: booking.userId,
          },
        },
        status: "pending",
        attempts: 0,
      }, { transaction });
      await transaction.commit();
    }
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }

  if (paymentExpired) {
    await cancelBooking(bookingId, Number(data.userId));
    throw new AppError("Booking has expired and was cancelled", StatusCodes.CONFLICT);
  }

  await require("./notification-outbox-service").dispatchPendingNotifications().catch(() => {});
  const outboxEvent = await db.NotificationOutbox.findOne({ where: { bookingId } });
  return {
    status: "succeeded",
    idempotent: false,
    booking: await withFlightDetails(updatedBooking),
    notificationStatus: outboxEvent?.status === "delivered" ? "queued" : "pending",
  };
}

async function cancelBooking(bookingId, authenticatedUserId) {
  const transaction = await db.sequelize.transaction();
  try {
    const bookingDetails = await bookingRepository.getForUpdate(bookingId, transaction);
    if (authenticatedUserId !== undefined && bookingDetails.userId !== authenticatedUserId) {
      throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
    }
    if (bookingDetails.status == CANCELLED) {
      await transaction.commit();
      return true;
    }
    if (bookingDetails.status == BOOKED) {
      throw new AppError("A booked reservation cannot be cancelled by expiry", StatusCodes.CONFLICT);
    }
    if (bookingDetails.reservationManaged) {
      await axios.post(
        `${ServerConfig.FLIGHT_SERVICE}/api/v1/internal/reservations/${bookingId}/release`,
        {},
        flightRequestConfig()
      );
    } else {
      await axios.post(
        `${ServerConfig.FLIGHT_SERVICE}/api/v1/internal/reservations/${bookingId}/release-legacy`,
        { flightId: bookingDetails.flightId, seats: bookingDetails.noofSeats },
        flightRequestConfig()
      );
    }
    await bookingRepository.update(
      bookingId,
      { status: CANCELLED },
      transaction
    );
    await transaction.commit();
    return true;
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

async function cancelOldBookings() {
  try {
    const time = new Date(Date.now() - FLIGHT_BOOKING_EXPIRATION_TIME * 60000); // time 5 mins ago
    const expiredBookings = await bookingRepository.findExpiredUnpaidBookings(time);
    const results = await Promise.allSettled(
      expiredBookings.map((booking) => cancelBooking(booking.id))
    );
    return results.filter((result) => result.status === "fulfilled").length;
  } catch (error) {
    console.log(error);
  }
}

module.exports = {
  createBooking,
  makePayment,
  getBookingById,
  getBookingsByUser,
  cancelBooking,
  cancelOldBookings,
};
