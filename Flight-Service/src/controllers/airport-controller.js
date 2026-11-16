const { StatusCodes } = require("http-status-codes");

const { AirportService } = require("../services");
const { SuccessResponse, ErrorResponse } = require("../utils/common");

/**
 * POST : /airports
 * req-body {name: 'IGI', cityId: 5, code: 'DEL'}
 */
async function createAirport(req, res) {
  try {
    const airport = await AirportService.createAirport({
      name: req.body.name,
      code: req.body.code,
      address: req.body.address,
      cityId: req.body.cityId,
    });
    SuccessResponse.data = airport;
    return res.status(StatusCodes.CREATED).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

/**
 * GET : /airports
 * req-body {}
 */
async function getAirports(req, res) {
  try {
    const airports = await AirportService.getAirports();
    SuccessResponse.data = airports;
    return res.status(StatusCodes.OK).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

async function getAirportCatalog(req, res) {
  try {
    const airports = await AirportService.getAirportCatalog();
    const data = airports.map((airport) => {
      const row = airport.get({ plain: true });
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        address: row.address,
        city: row.City ? { id: row.City.id, name: row.City.name } : null,
        coordinates: row.latitude == null || row.longitude == null
          ? null
          : { latitude: Number(row.latitude), longitude: Number(row.longitude) },
        coordinateProvenance: row.coordinateSource ? {
          source: row.coordinateSource,
          recordId: row.coordinateSourceRecordId,
          retrievedAt: row.coordinateRetrievedAt,
        } : null,
      };
    });
    return res.status(StatusCodes.OK).json({ success: true, message: "Airport catalog loaded", data, error: null });
  } catch (error) {
    return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { code: "AIRPORT_CATALOG_UNAVAILABLE", message: error.message },
    });
  }
}

async function getReachableDestinations(req, res) {
  try {
    const data = await AirportService.getReachableDestinations(req.params.code);
    return res.status(StatusCodes.OK).json({ success: true, message: "Reachable destinations loaded", data, error: null });
  } catch (error) {
    return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { code: error.statusCode === StatusCodes.NOT_FOUND ? "AIRPORT_NOT_FOUND" : "DESTINATIONS_UNAVAILABLE", message: error.message },
    });
  }
}

/**
 * GET : /airports/:id
 * req-body {}
 */
async function getAirport(req, res) {
  try {
    const airports = await AirportService.getAirport(req.params.id);
    SuccessResponse.data = airports;
    return res.status(StatusCodes.OK).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

/**
 * DELETE : /airports/:id
 * req-body {}
 */
async function destroyAirport(req, res) {
  try {
    const response = await AirportService.destroyAirport(req.params.id);
    SuccessResponse.data = response;
    return res.status(StatusCodes.OK).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
  }
}

/**
 * PATCH: /airports/:id
 * req-body: {
 *      name: "IGI",
 *      city: "2",
 *      code: "DEL"
 * }
 */

async function updateAirport(req, res) {
  try {
    const airport = await AirportService.updateAirport(req.params.id, req.body);
    SuccessResponse.data = airport;
    return res.status(StatusCodes.OK).json(SuccessResponse);
  } catch (error) {
    ErrorResponse.message = "Something went wrong while upadating airport";
    ErrorResponse.error = error;
    return res.status(error.statusCode).json(ErrorResponse);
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
