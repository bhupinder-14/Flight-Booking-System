const express = require("express");

const { FlightController } = require("../../controllers");
const { FlightMiddlewares } = require("../../middlewares");
const Auth = require("../../middlewares/internal-auth-middleware");

const router = express.Router();

// /api/v1/flights POST
router.post(
    "/",
    Auth.requireGatewayAdmin,
    FlightMiddlewares.validateCreateRequest,
    FlightController.createFlight
);

// /api/v1/flights?trips=MUM-DEL GET
router.get("/", Auth.requireGatewayIdentity, FlightController.getAllFlights);

// /api/v1/flights/:id GET
router.get("/:id", Auth.requireGatewayOrBooking, FlightController.getFlight);

// /api/v1/flights/:id/seats PATCH
router.patch(
    "/:id/seats",
    Auth.requireInventoryWriter,
    FlightMiddlewares.validateUpdateSeatsRequest,
    FlightController.updateSeats
);

module.exports = router;
