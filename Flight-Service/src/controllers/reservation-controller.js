const { StatusCodes } = require("http-status-codes");
const ReservationService = require("../services/reservation-service");

async function reserve(req, res) {
  try {
    const reservation = await ReservationService.reserveSeats(req.body);
    return res.status(StatusCodes.OK).json({ success: true, data: reservation, error: null });
  } catch (error) {
    const status = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
    return res.status(status).json({
      success: false,
      error: { code: error.statusCode ? "RESERVATION_REJECTED" : "INTERNAL_ERROR", message: error.explanation || "Unable to reserve seats" },
    });
  }
}

async function release(req, res) {
  try {
    const result = await ReservationService.releaseSeats(req.params.bookingId);
    return res.status(StatusCodes.OK).json({ success: true, data: result, error: null });
  } catch (error) {
    const status = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
    return res.status(status).json({
      success: false,
      error: { code: error.statusCode ? "RESERVATION_REJECTED" : "INTERNAL_ERROR", message: error.explanation || "Unable to release seats" },
    });
  }
}

async function releaseLegacy(req, res) {
  try {
    const result = await ReservationService.releaseLegacyReservation({
      bookingId: req.params.bookingId,
      flightId: req.body.flightId,
      seats: req.body.seats,
    });
    return res.status(StatusCodes.OK).json({ success: true, data: result, error: null });
  } catch (error) {
    const status = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
    return res.status(status).json({
      success: false,
      error: { code: error.statusCode ? "RESERVATION_REJECTED" : "INTERNAL_ERROR", message: error.explanation || "Unable to release seats" },
    });
  }
}

module.exports = { reserve, release, releaseLegacy };
