"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("Bookings", "paymentIdempotencyKey", {
      type: Sequelize.STRING(128), allowNull: true,
    });
    await queryInterface.addColumn("Bookings", "paidAt", {
      type: Sequelize.DATE, allowNull: true,
    });
    await queryInterface.addIndex("Bookings", ["userId", "createdAt", "id"], {
      name: "bookings_owner_history_idx",
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS paid FROM Bookings WHERE paymentIdempotencyKey IS NOT NULL OR paidAt IS NOT NULL"
    );
    if (Number(rows[0]?.paid) > 0) {
      throw new Error("Refusing to remove persisted payment idempotency data.");
    }
    await queryInterface.removeIndex("Bookings", "bookings_owner_history_idx");
    await queryInterface.removeColumn("Bookings", "paidAt");
    await queryInterface.removeColumn("Bookings", "paymentIdempotencyKey");
  },
};
