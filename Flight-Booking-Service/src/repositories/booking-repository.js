const { StatusCodes } = require("http-status-codes");
const { Op } = require("sequelize");

const { Booking, Passenger } = require("../models");
const CrudRepository = require("./crud-repository");
const AppError = require("../utils/errors/app-error");

class BookingRepository extends CrudRepository {
    constructor() {
        super(Booking);
    }

    async createBooking(data, transaction) {
        const { passengers = [], ...bookingData } = data;
        const response = await Booking.create(bookingData, { transaction });
        await Passenger.bulkCreate(
            passengers.map((passenger) => ({ bookingId: response.id, fullName: passenger.fullName.trim() })),
            { transaction }
        );
        return Booking.findByPk(response.id, {
            transaction,
            include: [{ model: Passenger, as: "passengers", attributes: ["id", "fullName"] }],
        });
    }

    async get(data, transaction) {
        const response = await Booking.findByPk(data, {
            transaction: transaction,
        });
        if (!response) {
            throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
        }
        return response;
    }

    async getForUpdate(id, transaction) {
        const response = await Booking.findByPk(id, {
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
        if (!response) {
            throw new AppError("Booking not found", StatusCodes.NOT_FOUND);
        }
        return response;
    }

    async getOwned(id, userId) {
        return Booking.findOne({
            where: { id, userId },
            include: [{ model: Passenger, as: "passengers", attributes: ["id", "fullName"] }],
        });
    }

    async listOwned(userId, limit, offset) {
        return Booking.findAndCountAll({
            where: { userId },
            include: [{ model: Passenger, as: "passengers", attributes: ["id", "fullName"] }],
            order: [["createdAt", "DESC"], ["id", "DESC"]],
            limit,
            offset,
            distinct: true,
        });
    }

    async update(id, data, transaction) {
        await Booking.update(data, { where: { id }, transaction });
        return Booking.findByPk(id, { transaction });
    }

    async findExpiredUnpaidBookings(timestamp) {
        return Booking.findAll({
            where: {
                createdAt: { [Op.lt]: timestamp },
                status: { [Op.in]: ["initiated", "pending", "reservation_pending"] },
            },
            attributes: ["id"],
            order: [["createdAt", "ASC"]],
            limit: 100,
        });
    }
}

module.exports = BookingRepository;
