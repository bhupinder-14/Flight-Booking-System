"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class Passenger extends Model {
    static associate(models) {
      this.belongsTo(models.Booking, { foreignKey: "bookingId", as: "booking" });
    }
  }

  Passenger.init(
    {
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      fullName: {
        type: DataTypes.STRING(150),
        allowNull: false,
        validate: { notEmpty: true, len: [1, 150] },
      },
    },
    { sequelize, modelName: "Passenger" }
  );
  return Passenger;
};
