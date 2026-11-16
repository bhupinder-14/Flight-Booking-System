const express = require("express");
const router = express.Router();
const { InfoController } = require("../../controllers");
const Auth = require("../../middlewares/internal-auth-middleware");
const airplaneRoutes = require("./airplane-routes");
const cityRoutes = require("./city-routes");
const airportRoutes = require("./airport-routes");
const flightRoutes = require("./flight-routes");
const internalRoutes = require("./internal-routes");

router.get("/info", Auth.requireGatewayIdentity, InfoController.info);
router.use("/airplanes", airplaneRoutes);
router.use("/cities", cityRoutes);
router.use("/airports", airportRoutes);
router.use("/flights", flightRoutes);
router.use("/internal", internalRoutes);

module.exports = router;
