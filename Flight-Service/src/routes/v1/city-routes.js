const express = require("express");
const { CityController } = require("../../controllers");
const { CityMiddlewares } = require("../../middlewares");
const Auth = require("../../middlewares/internal-auth-middleware");
const router = express.Router();

// /api/v1/cities -> POST
router.post(
    "/",
    Auth.requireGatewayAdmin,
    CityMiddlewares.validateCreateRequest,
    CityController.createCity
);

// /api/v1/cities -> GET
router.get("/", Auth.requireGatewayIdentity, CityController.getCities);

// /api/v1/cities/:id -> GET
router.get("/:id", Auth.requireGatewayIdentity, CityController.getCity);

// /api/v1/cities/:id -> DELETE
router.delete("/:id", Auth.requireGatewayAdmin, CityController.destroyCity);

// /api/v1/cities/:id -> PATCH
router.patch(
    "/:id",
    Auth.requireGatewayAdmin,
    CityMiddlewares.validateUpdateRequest,
    CityController.updateCity
);

module.exports = router;
