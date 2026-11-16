const { StatusCodes } = require("http-status-codes");
const AppError = require("./errors/app-error");

function requirePositiveInteger(value, field) {
  if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
    throw new AppError(`${field} must be a positive integer`, StatusCodes.BAD_REQUEST);
  }
  return Number(value);
}

function validateBookingRequest(data) {
  const flightId = requirePositiveInteger(data.flightId, "flightId");
  const userId = requirePositiveInteger(data.userId, "userId");
  const noofSeats = requirePositiveInteger(data.noofSeats, "noofSeats");
  if (!Array.isArray(data.passengers) || data.passengers.length !== noofSeats) {
    throw new AppError("Passenger count must equal noofSeats", StatusCodes.BAD_REQUEST);
  }
  for (const [index, passenger] of data.passengers.entries()) {
    if (
      !passenger || typeof passenger.fullName !== "string" ||
      passenger.fullName.trim().length < 1 || passenger.fullName.trim().length > 150
    ) {
      throw new AppError(`passengers[${index}].fullName must be 1 to 150 characters`, StatusCodes.BAD_REQUEST);
    }
  }
  return { flightId, userId, noofSeats, passengers: data.passengers.map(({ fullName }) => ({ fullName: fullName.trim() })) };
}

module.exports = { requirePositiveInteger, validateBookingRequest };
