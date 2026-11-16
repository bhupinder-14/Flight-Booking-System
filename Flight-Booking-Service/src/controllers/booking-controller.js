const { StatusCodes } = require("http-status-codes");
const { BookingService } = require("../services");
const { getAuthenticatedOwner } = require("../utils/booking-identity");

/**
 * POST: /bookings
 * req-body {
 *  flightId: 4,
 *  userId: 1,
 *  noofSeats: 2,
 * }
 */

async function createBooking(req, res) {
    try {
        const userId = getAuthenticatedOwner(req, res);
        if (userId === null) return;
        const response = await BookingService.createBooking({
            flightId: req.body.flightId,
            userId,
            noofSeats: req.body.noofSeats,
            passengers: req.body.passengers,
        });
        return res.status(StatusCodes.CREATED).json({
            success: true,
            message: "Booking created",
            data: response,
            error: null,
        });
    } catch (error) {
        return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            error: { code: error.statusCode ? "BOOKING_CREATE_FAILED" : "INTERNAL_ERROR", message: error.explanation || "Unable to create booking" },
        });
    }
}

async function getBookings(req, res) {
    try {
        const result = await BookingService.getBookingsByUser(
            req.authContext.userId,
            req.query.page || 1,
            req.query.limit || 20
        );
        return res.status(StatusCodes.OK).json({
            success: true,
            message: "Bookings loaded",
            data: result,
            error: null,
        });
    } catch (error) {
        return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            error: { code: "BOOKING_LIST_FAILED", message: error.explanation || "Unable to load bookings" },
        });
    }
}

async function getBooking(req, res) {
    try {
        const booking = await BookingService.getBookingById(req.params.id, req.authContext.userId);
        return res.status(StatusCodes.OK).json({ success: true, message: "Booking loaded", data: booking, error: null });
    } catch (error) {
        return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            error: { code: error.statusCode === StatusCodes.NOT_FOUND ? "BOOKING_NOT_FOUND" : "BOOKING_READ_FAILED", message: error.explanation || "Unable to load booking" },
        });
    }
}

async function cancel(req, res) {
    try {
        await BookingService.cancelBooking(req.params.id, req.authContext.userId);
        const booking = await BookingService.getBookingById(req.params.id, req.authContext.userId);
        return res.status(StatusCodes.OK).json({ success: true, message: "Booking cancelled", data: booking, error: null });
    } catch (error) {
        return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            error: { code: "BOOKING_CANCELLATION_FAILED", message: error.explanation || "Unable to cancel booking" },
        });
    }
}

/**
 * POST: /bookings/payments
 *
 * req-headears {
 *  x-idempotency-key: unique-key-123
 * }
 *
 * req-body {
 *  totalCost: 4000,
 *  userId: 1,
 *  bookingId: 2,
 * }
 */

async function makePayment(req, res) {
    try {
        const userId = getAuthenticatedOwner(req, res);
        if (userId === null) return;
        const idempotencyKey = req.headers["x-idempotency-key"];
        if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0 || idempotencyKey.length > 128) {
            return res
                .status(StatusCodes.BAD_REQUEST)
                .json({ success: false, error: { code: "INVALID_IDEMPOTENCY_KEY", message: "A non-empty x-idempotency-key of at most 128 characters is required" } });
        }
        const response = await BookingService.makePayment({
            totalCost: req.body.totalCost,
            userId,
            bookingId: req.body.bookingId,
            idempotencyKey,
        });
        return res.status(StatusCodes.OK).json({
            success: true,
            message: "Simulated payment succeeded",
            data: response,
            error: null,
        });
    } catch (error) {
        return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
            success: false,
            error: {
                code: error.statusCode === StatusCodes.NOT_FOUND ? "BOOKING_NOT_FOUND" : "PAYMENT_FAILED",
                message: error.explanation || "Payment could not be completed",
            },
        });
    }
}

module.exports = {
    createBooking,
    makePayment,
    getBookings,
    getBooking,
    cancel,
};
