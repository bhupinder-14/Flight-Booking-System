const { StatusCodes } = require("http-status-codes");
const { QueryTypes, literal } = require("sequelize");
const db = require("../models");
const AppError = require("../utils/errors/app-error");

function validateReservationInput({ bookingId, flightId, seats }) {
  for (const [name, value] of Object.entries({ bookingId, flightId, seats })) {
    if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
      throw new AppError(`${name} must be a positive integer`, StatusCodes.BAD_REQUEST);
    }
  }
}

async function reserveSeats(input) {
  validateReservationInput(input);
  const bookingId = Number(input.bookingId);
  const flightId = Number(input.flightId);
  const seats = Number(input.seats);
  const transaction = await db.sequelize.transaction();
  try {
    const existing = await db.FlightReservation.findOne({
      where: { bookingId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (existing) {
      if (existing.flightId !== flightId || existing.seats !== seats) {
        throw new AppError("Booking reservation details conflict", StatusCodes.CONFLICT);
      }
      if (existing.status !== "reserved") {
        throw new AppError("A released reservation cannot be reopened", StatusCodes.CONFLICT);
      }
      await transaction.commit();
      return { bookingId, flightId, seats, status: "reserved", idempotent: true };
    }

    const affected = await db.sequelize.query(
      `UPDATE Flights SET totalSeats = totalSeats - :seats, updatedAt = CURRENT_TIMESTAMP
        WHERE id = :flightId AND totalSeats >= :seats AND departureTime > CURRENT_TIMESTAMP`,
      {
        replacements: { seats, flightId },
        transaction,
        type: QueryTypes.BULKUPDATE,
      }
    );
    if (affected !== 1) {
      // Diagnose the failed update using the same database clock as the guard.
      const flight = await db.Flight.findByPk(flightId, {
        attributes: ["id", [literal("departureTime <= CURRENT_TIMESTAMP"), "departed"]],
        raw: true,
        transaction,
      });
      if (!flight) throw new AppError("Flight not found", StatusCodes.NOT_FOUND);
      if (flight.departed) throw new AppError("Flight has already departed", StatusCodes.CONFLICT);
      throw new AppError("Not enough seats available", StatusCodes.CONFLICT);
    }

    await db.FlightReservation.create(
      { bookingId, flightId, seats, status: "reserved" },
      { transaction }
    );
    await transaction.commit();
    return { bookingId, flightId, seats, status: "reserved", idempotent: false };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

async function releaseSeats(bookingIdInput) {
  const bookingId = Number(bookingIdInput);
  validateReservationInput({ bookingId, flightId: 1, seats: 1 });
  const transaction = await db.sequelize.transaction();
  try {
    const reservation = await db.FlightReservation.findOne({
      where: { bookingId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!reservation) {
      await transaction.commit();
      return { bookingId, status: "not_reserved", idempotent: true };
    }
    if (reservation.status === "released") {
      await transaction.commit();
      return { bookingId, status: "released", idempotent: true };
    }

    await db.sequelize.query(
      "UPDATE Flights SET totalSeats = totalSeats + :seats, updatedAt = CURRENT_TIMESTAMP WHERE id = :flightId",
      {
        replacements: { seats: reservation.seats, flightId: reservation.flightId },
        transaction,
        type: QueryTypes.BULKUPDATE,
      }
    );
    await reservation.update({ status: "released" }, { transaction });
    await transaction.commit();
    return { bookingId, status: "released", idempotent: false };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

async function releaseLegacyReservation(input) {
  validateReservationInput(input);
  const bookingId = Number(input.bookingId);
  const flightId = Number(input.flightId);
  const seats = Number(input.seats);
  const transaction = await db.sequelize.transaction();
  try {
    const existing = await db.FlightReservation.findOne({
      where: { bookingId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (existing) {
      await transaction.commit();
      return { bookingId, status: existing.status, idempotent: true };
    }
    const affected = await db.sequelize.query(
      "UPDATE Flights SET totalSeats = totalSeats + :seats, updatedAt = CURRENT_TIMESTAMP WHERE id = :flightId",
      {
        replacements: { seats, flightId },
        transaction,
        type: QueryTypes.BULKUPDATE,
      }
    );
    if (affected !== 1) throw new AppError("Flight not found", StatusCodes.NOT_FOUND);
    await db.FlightReservation.create(
      { bookingId, flightId, seats, status: "released" },
      { transaction }
    );
    await transaction.commit();
    return { bookingId, status: "released", idempotent: false, legacy: true };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
}

module.exports = {
  reserveSeats,
  releaseSeats,
  releaseLegacyReservation,
  validateReservationInput,
};
