"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("Bookings", "reservationManaged", {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS managed FROM Bookings WHERE reservationManaged = 1"
    );
    if (Number(rows[0]?.managed) > 0) {
      throw new Error("Refusing to remove reservationManaged while new reservation-ledger bookings exist.");
    }
    await queryInterface.removeColumn("Bookings", "reservationManaged");
  },
};
