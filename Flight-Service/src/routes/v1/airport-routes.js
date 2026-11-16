const express = require("express");

const { AirportController } = require("../../controllers");
const { AirportMiddlewares } = require("../../middlewares");
const Auth = require("../../middlewares/internal-auth-middleware");

const router = express.Router();

// /api/v1/airports POST
router.post(
  "/",
    Auth.requireGatewayAdmin,
  AirportMiddlewares.validateCreateRequest,
  AirportController.createAirport
);

// /api/v1/airports GET
router.get("/", Auth.requireGatewayIdentity, AirportController.getAirports);
router.get("/catalog", Auth.requireGatewayIdentity, AirportController.getAirportCatalog);
router.get("/:code/destinations", Auth.requireGatewayIdentity, AirportController.getReachableDestinations);

// /api/v1/airports/:id GET
router.get("/:id", Auth.requireGatewayIdentity, AirportController.getAirport);

// /api/v1/airports/:id DELETE
router.delete("/:id", Auth.requireGatewayAdmin, AirportController.destroyAirport);

// /api/v1/airports PATCH
router.patch(
  "/:id",
  Auth.requireGatewayAdmin,
  AirportMiddlewares.validateUpdateRequest,
  AirportController.updateAirport
);

module.exports = router;
