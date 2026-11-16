const express = require("express");
const { AirplaneController } = require("../../controllers");
const { AirplaneMiddlewares } = require("../../middlewares");
const Auth = require("../../middlewares/internal-auth-middleware");
const router = express.Router();

// /api/v1/airplanes/ -> POST
router.post(
    "/",
    Auth.requireGatewayAdmin,
    AirplaneMiddlewares.validateCreateRequest,
    AirplaneController.createAirplane
);

// /api/v1/airplanes/ -> GET
router.get("/", Auth.requireGatewayIdentity, AirplaneController.getAirplanes);

// /api/v1/airplanes/:id -> GET
router.get("/:id", Auth.requireGatewayIdentity, AirplaneController.getAirplane);

// /api/v1/airplanes/:id -> DELETE
router.delete("/:id", Auth.requireGatewayAdmin, AirplaneController.destroyAirplane);

// /api/v1/airplanes/:id -> PATCH
router.patch(
    "/:id",
    Auth.requireGatewayAdmin,
    AirplaneMiddlewares.validateUpdateRequest,
    AirplaneController.updateAirplane
);

module.exports = router;
