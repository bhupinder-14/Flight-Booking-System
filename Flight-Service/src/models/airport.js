"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class Airport extends Model {
        /**
         * Helper method for defining associations.
         * This method is not a part of Sequelize lifecycle.
         * The `models/index` file will call this method automatically.
         */
        static associate(models) {
            this.belongsTo(models.City, {
                foreignKey: "cityId",
            });
            this.hasMany(models.Flight, {
                foreignKey: "departureAirportId",
                onDelete: "CASCADE",
            });
            this.hasMany(models.Flight, {
                foreignKey: "arrivalAirportId",
                onDelete: "CASCADE",
            });
        }
    }
    Airport.init(
        {
            name: {
                type: DataTypes.STRING,
                allowNull: false,
                unique: true,
            },
            code: {
                type: DataTypes.STRING,
                allowNull: false,
                unique: true,
            },
            address: {
                type: DataTypes.STRING,
                unique: true,
            },
            cityId: {
                type: DataTypes.INTEGER,
                allowNull: false,
            },
            latitude: {
                type: DataTypes.DECIMAL(10, 7),
                allowNull: true,
                validate: { min: -90, max: 90 },
            },
            longitude: {
                type: DataTypes.DECIMAL(10, 7),
                allowNull: true,
                validate: { min: -180, max: 180 },
            },
            coordinateSource: { type: DataTypes.STRING, allowNull: true },
            coordinateSourceRecordId: { type: DataTypes.STRING, allowNull: true },
            coordinateRetrievedAt: { type: DataTypes.DATE, allowNull: true },
        },
        {
            sequelize,
            modelName: "Airport",
        }
    );
    return Airport;
};
