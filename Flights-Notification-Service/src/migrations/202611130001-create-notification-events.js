"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("NotificationEvents", {
      messageId: { type: Sequelize.STRING(160), primaryKey: true, allowNull: false },
      outcome: { type: Sequelize.ENUM("logged", "email_sent"), allowNull: false },
      processedAt: { type: Sequelize.DATE, allowNull: false },
      createdAt: { allowNull: false, type: Sequelize.DATE },
      updatedAt: { allowNull: false, type: Sequelize.DATE },
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query("SELECT COUNT(*) AS records FROM NotificationEvents");
    if (Number(rows[0]?.records) > 0) {
      throw new Error("Refusing to drop notification deduplication records.");
    }
    await queryInterface.dropTable("NotificationEvents");
  },
};
