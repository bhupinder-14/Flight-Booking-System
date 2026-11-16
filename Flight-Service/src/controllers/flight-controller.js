const { StatusCodes } = require("http-status-codes");

const { FlightService } = require("../services");
const { SuccessResponse, ErrorResponse } = require("../utils/common");

/**
 * POST : /flights
 * req-body {
 *  flightNumber: 'UK 808',
 *  airplaneId: '5',
 *  departureAirportId: 'BLR',
 *  arrivalAirportId: 'DEL',
 *  arrivalTime: '2025-08-15 11:10:00',
 *  departureTime: '2025-08-15 7:10:00',
 *  price: 2000
 *  boardingGate: '12A',
 *  totalSeats: 120
 * }
 */
async function createFlight(req, res) {
  try {
    const flight = await FlightService.createFlight({
      flightNumber: req.body.flightNumber,
      airplaneId: req.body.airplaneId,
      departureAirportId: req.body.departureAirportId,
      arrivalAirportId: req.body.arrivalAirportId,
      arrivalTime: req.body.arrivalTime,
      departureTime: req.body.departureTime,
      price: req.body.price,
      boardingGate: req.body.boardingGate,
      totalSeats: req.body.totalSeats,
    });
    console.log("FLIGT-CONTROLLER:", req.body);
    SuccessResponse.data = flight;
    return res.status(StatusCodes.CREATED).json(SuccessResponse);
  } catch (error) {
    console.log("FLIGT-CONTROLLER:", error);
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

/**
 * POST : /flights/
 * req-body {}
 */

async function getAllFlights(req, res) {
  try {
    const flights = await FlightService.getAllFlights(req.query);
    return res.status(StatusCodes.OK).json({
      success: true,
      message: "Flights loaded",
      data: flights,
      error: null,
    });
  } catch (error) {
    return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { code: error.statusCode ? "FLIGHT_SEARCH_FAILED" : "INTERNAL_ERROR", message: error.explanation || "Unable to search flights" },
    });
  }
}

/**
 * POST : /flights/:id
 * req-body {}
 */
async function getFlight(req, res) {
  try {
    const flight = await FlightService.getFlight(req.params.id);
    return res.status(StatusCodes.OK).json({ success: true, message: "Flight loaded", data: flight, error: null });
  } catch (error) {
    return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { code: error.statusCode ? "FLIGHT_NOT_FOUND" : "INTERNAL_ERROR", message: error.explanation || "Unable to load flight" },
    });
  }
}

/**
 * POST : /flights/:id/seats
 * req-body {
 *      seats: 2,
 *      dec: 0
 * }
 */

async function updateSeats(req, res) {
  try {
    console.log(req.body);
    const response = await FlightService.updateSeats({
      flightId: req.params.id,
      seats: req.body.seats,
      dec: req.body.dec,
    });
    SuccessResponse.data = response;
    return res.status(StatusCodes.OK).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

module.exports = {
  createFlight,
  getAllFlights,
  getFlight,
  updateSeats,
};
