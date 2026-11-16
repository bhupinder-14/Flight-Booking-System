const { Sequelize } = require("sequelize");
const CrudRepository = require("./crud-repository");
const { Flight, Airplane, Airport, City } = require("../models");
const db = require("../models");
const { QueryTypes } = require("sequelize");
const AppError = require("../utils/errors/app-error");
const { StatusCodes } = require("http-status-codes");

class FlightRepository extends CrudRepository {
    constructor() {
        super(Flight);
    }

    async getAllFlights(filter, sort) {
        const response = await Flight.findAll({
            where: filter,
            order: sort,
            include: [
                {
                    model: Airplane,
                    required: true,
                    as: "airplaneDetail",
                },
                {
                    model: Airport,
                    required: true,
                    as: "departureAirport",
                    on: {
                        col1: Sequelize.where(
                            Sequelize.col("Flight.departureAirportId"),
                            "=",
                            Sequelize.col("departureAirport.code")
                        ),
                    },
                    include: {
                        model: City,
                        required: true,
                    },
                },
                {
                    model: Airport,
                    required: true,
                    as: "arrivalAirport",
                    on: {
                        col1: Sequelize.where(
                            Sequelize.col("Flight.arrivalAirportId"),
                            "=",
                            Sequelize.col("arrivalAirport.code")
                        ),
                    },
                    include: {
                        model: City,
                        required: true,
                    },
                },
            ],
        });
        return response;
    }

    async updateRemainingSeats(flightId, seats, dec = true) {
        if (!Number.isSafeInteger(Number(seats)) || Number(seats) <= 0) {
            throw new AppError("seats must be a positive integer", StatusCodes.BAD_REQUEST);
        }
        const transaction = await db.sequelize.transaction();
        try {
            const whereClause = +dec
                ? "id = :flightId AND totalSeats >= :seats"
                : "id = :flightId";
            const statement = `UPDATE Flights SET totalSeats = ${+dec ? "totalSeats - :seats" : "totalSeats + :seats"}, updatedAt = CURRENT_TIMESTAMP WHERE ${whereClause}`;
            const affected = await db.sequelize.query(statement, {
                replacements: { flightId: Number(flightId), seats: Number(seats) },
                transaction,
                type: QueryTypes.BULKUPDATE,
            });
            if (affected !== 1) {
                const flight = await Flight.findByPk(flightId, { transaction });
                if (!flight) throw new AppError("Flight not found", StatusCodes.NOT_FOUND);
                throw new AppError("Not enough seats available", StatusCodes.CONFLICT);
            }
            const flight = await Flight.findByPk(flightId, { transaction });
            await transaction.commit();
            return flight;
        } catch (error) {
            if (!transaction.finished) await transaction.rollback();
            throw error;
        }
    }
}

module.exports = FlightRepository;
