const express = require("express");
const Auth = require("../../middlewares/internal-auth-middleware");
const ReservationController = require("../../controllers/reservation-controller");

const router = express.Router();
router.post("/reservations", Auth.requireBookingService, ReservationController.reserve);
router.post("/reservations/:bookingId/release", Auth.requireBookingService, ReservationController.release);
router.post("/reservations/:bookingId/release-legacy", Auth.requireBookingService, ReservationController.releaseLegacy);

module.exports = router;
