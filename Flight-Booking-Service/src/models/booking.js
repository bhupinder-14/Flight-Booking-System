"use strict";
const { Model } = require("sequelize");
const { Enums } = require("../utils/common");
const { BOOKED, CANCELLED, INITIATED, PENDING, RESERVATION_PENDING } = Enums.BOOKING_STATUS;
module.exports = (sequelize, DataTypes) => {
    class Booking extends Model {
        /**
         * Helper method for defining associations.
         * This method is not a part of Sequelize lifecycle.
         * The `models/index` file will call this method automatically.
         */
        static associate(models) {
            this.hasMany(models.Passenger, {
                foreignKey: "bookingId",
                as: "passengers",
                onDelete: "CASCADE",
            });
        }
    }
    Booking.init(
        {
            flightId: {
                type: DataTypes.INTEGER,
                allowNull: false,
            },
            userId: {
                type: DataTypes.INTEGER,
                allowNull: false,
            },
            status: {
                type: DataTypes.ENUM,
                values: [BOOKED, CANCELLED, INITIATED, PENDING, RESERVATION_PENDING],
                defaultValue: INITIATED,
                allowNull: false,
            },
            noofSeats: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 1,
            },
            totalCost: {
                type: DataTypes.INTEGER,
                allowNull: false,
            },
            reservationManaged: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            paymentIdempotencyKey: { type: DataTypes.STRING(128), allowNull: true },
            paidAt: { type: DataTypes.DATE, allowNull: true },
        },
        {
            sequelize,
            modelName: "Booking",
        }
    );
    return Booking;
};
