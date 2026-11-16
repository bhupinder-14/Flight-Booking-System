"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class FlightReservation extends Model {
    static associate(models) {
      this.belongsTo(models.Flight, { foreignKey: "flightId" });
    }
  }

  FlightReservation.init(
    {
      bookingId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      flightId: { type: DataTypes.INTEGER, allowNull: false },
      seats: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      status: {
        type: DataTypes.ENUM("reserved", "released"),
        allowNull: false,
        defaultValue: "reserved",
      },
    },
    { sequelize, modelName: "FlightReservation" }
  );
  return FlightReservation;
};
