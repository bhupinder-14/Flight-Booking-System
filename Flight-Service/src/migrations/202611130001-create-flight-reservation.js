"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("FlightReservations", {
      id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      bookingId: { type: Sequelize.INTEGER, allowNull: false, unique: true },
      flightId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "Flights", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      seats: { type: Sequelize.INTEGER, allowNull: false },
      status: {
        type: Sequelize.ENUM("reserved", "released"),
        allowNull: false,
        defaultValue: "reserved",
      },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE },
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query("SELECT COUNT(*) AS records FROM FlightReservations");
    if (Number(rows[0]?.records) > 0) {
      throw new Error("Refusing to drop active or historical reservation ledger records.");
    }
    await queryInterface.dropTable("FlightReservations");
  },
};
