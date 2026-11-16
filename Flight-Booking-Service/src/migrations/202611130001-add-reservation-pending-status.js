"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn("Bookings", "status", {
      type: Sequelize.ENUM("booked", "cancelled", "initiated", "pending", "reservation_pending"),
      allowNull: false,
      defaultValue: "initiated",
    });
  },

  async down(queryInterface, Sequelize) {
    const [rows] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS pending FROM Bookings WHERE status = 'reservation_pending'"
    );
    if (Number(rows[0]?.pending) > 0) {
      throw new Error("Refusing to remove reservation_pending while bookings remain in that state.");
    }
    await queryInterface.changeColumn("Bookings", "status", {
      type: Sequelize.ENUM("booked", "cancelled", "initiated", "pending"),
      allowNull: false,
      defaultValue: "initiated",
    });
  },
};
