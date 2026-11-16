"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("NotificationOutboxes", {
      id: { allowNull: false, autoIncrement: true, primaryKey: true, type: Sequelize.INTEGER },
      eventId: { type: Sequelize.STRING(160), allowNull: false, unique: true },
      bookingId: { type: Sequelize.INTEGER, allowNull: false, unique: true },
      eventType: { type: Sequelize.STRING(80), allowNull: false },
      payload: { type: Sequelize.JSON, allowNull: false },
      status: { type: Sequelize.ENUM("pending", "delivered"), allowNull: false, defaultValue: "pending" },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      deliveredAt: { type: Sequelize.DATE, allowNull: true },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE },
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query("SELECT COUNT(*) AS records FROM NotificationOutboxes");
    if (Number(rows[0]?.records) > 0) {
      throw new Error("Refusing to drop the notification outbox; pending or delivered events exist.");
    }
    await queryInterface.dropTable("NotificationOutboxes");
  },
};
