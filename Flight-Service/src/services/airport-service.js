const { StatusCodes } = require("http-status-codes");

const { AirportRepository } = require("../repositories");
const AppError = require("../utils/errors/app-error");

const airportRepository = new AirportRepository();
const db = require("../models");
const { QueryTypes } = require("sequelize");

async function createAirport(data) {
  try {
    const airport = await airportRepository.create(data);
    return airport;
  } catch (error) {
    if (error.name == "SequelizeValidationError") {
      let explanation = [];
      error.errors.forEach((err) => {
        explanation.push(err.message);
      });
      throw new AppError(explanation, StatusCodes.BAD_REQUEST);
    }
    throw new AppError(
      "Cannot create a new Airport object",
      StatusCodes.INTERNAL_SERVER_ERROR
    );
  }
}

async function getAirports() {
  try {
    const airports = await airportRepository.getAll();
    return airports;
  } catch (error) {
    throw new AppError(
      "Cannot fetch data of all the airports",
      StatusCodes.INTERNAL_SERVER_ERROR
    );
  }
}

async function getAirportCatalog() {
  return db.Airport.findAll({
    attributes: ["id", "code", "name", "address", "latitude", "longitude", "coordinateSource", "coordinateSourceRecordId", "coordinateRetrievedAt"],
    include: [{ model: db.City, attributes: ["id", "name"], required: true }],
    order: [["code", "ASC"]],
  });
}

async function getReachableDestinations(departureCode) {
  const departure = await db.Airport.findOne({ where: { code: departureCode }, attributes: ["code"] });
  if (!departure) {
    const error = new Error("Departure airport not found");
    error.statusCode = StatusCodes.NOT_FOUND;
    throw error;
  }

  const rows = await db.sequelize.query(
    `SELECT a.id, a.code, a.name, a.latitude, a.longitude, a.coordinateSource,
            a.coordinateSourceRecordId, a.coordinateRetrievedAt,
            c.id AS cityId, c.name AS cityName,
            MIN(f.departureTime) AS nextDeparture,
            MIN(f.price) AS lowestPrice,
            COUNT(*) AS flightCount
       FROM Flights f
       JOIN Airports a ON a.code = f.arrivalAirportId
       JOIN Cities c ON c.id = a.cityId
      WHERE f.departureAirportId = :departureCode
        AND f.departureTime >= :now
      GROUP BY a.id, a.code, a.name, a.latitude, a.longitude,
               a.coordinateSource, a.coordinateSourceRecordId,
               a.coordinateRetrievedAt, c.id, c.name
      ORDER BY nextDeparture ASC`,
    {
      replacements: { departureCode, now: new Date() },
      type: QueryTypes.SELECT,
    }
  );
  return rows.map((row) => ({
    ...row,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    lowestPrice: Number(row.lowestPrice),
    flightCount: Number(row.flightCount),
  }));
}

async function getAirport(id) {
  try {
    const airport = await airportRepository.get(id);
    return airport;
  } catch (error) {
    if (error.statusCode == StatusCodes.NOT_FOUND) {
      throw new AppError(
        "The airport you requested is not present",
        error.statusCode
      );
    }
    throw new AppError(
      "Cannot fetch data of all the airport",
      StatusCodes.INTERNAL_SERVER_ERROR
    );
  }
}

async function destroyAirport(id) {
  try {
    const response = await airportRepository.destroy(id);
    return response;
  } catch (error) {
    if (error.statusCode == StatusCodes.NOT_FOUND) {
      throw new AppError(
        "The airport you requested to delete is not present",
        error.statusCode
      );
    }
    throw new AppError(
      "Cannot destroy the airport",
      StatusCodes.INTERNAL_SERVER_ERROR
    );
  }
}

async function updateAirport(id, data) {
  try {
    const airport = await airportRepository.update(id, data);
    return airport;
  } catch (error) {
    console.log("AIRPORT-SERVICES-UPDATE-CATCH:", error);
    if (error.statusCode === 404) {
      throw new AppError("Airport to update not found", StatusCodes.NOT_FOUND);
    }
    if ((error.name = "SequelizeValidationError")) {
      let explanation = [];
      error.errors.forEach((e) => {
        explanation.push(e.message);
      });
      throw new AppError(explanation, StatusCodes.BAD_REQUEST);
    }

    throw new AppError(
      "Cannot update the airport object.",
      StatusCodes.INTERNAL_SERVER_ERROR
    );
  }
}

module.exports = {
  createAirport,
  getAirports,
  getAirportCatalog,
  getReachableDestinations,
  getAirport,
  destroyAirport,
  updateAirport,
};
