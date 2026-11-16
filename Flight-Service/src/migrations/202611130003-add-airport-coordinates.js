"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("Airports", "latitude", {
      type: Sequelize.DECIMAL(10, 7), allowNull: true,
    });
    await queryInterface.addColumn("Airports", "longitude", {
      type: Sequelize.DECIMAL(10, 7), allowNull: true,
    });
    await queryInterface.addColumn("Airports", "coordinateSource", {
      type: Sequelize.STRING, allowNull: true,
    });
    await queryInterface.addColumn("Airports", "coordinateSourceRecordId", {
      type: Sequelize.STRING, allowNull: true,
    });
    await queryInterface.addColumn("Airports", "coordinateRetrievedAt", {
      type: Sequelize.DATE, allowNull: true,
    });
  },

  async down(queryInterface) {
    const [rows] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS populated FROM Airports WHERE latitude IS NOT NULL OR longitude IS NOT NULL"
    );
    if (Number(rows[0]?.populated) > 0) {
      throw new Error("Refusing to remove populated airport coordinates; export and review the data first.");
    }
    for (const column of ["coordinateRetrievedAt", "coordinateSourceRecordId", "coordinateSource", "longitude", "latitude"]) {
      await queryInterface.removeColumn("Airports", column);
    }
  },
};
