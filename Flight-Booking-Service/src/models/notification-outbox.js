"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class NotificationOutbox extends Model {}
  NotificationOutbox.init(
    {
      eventId: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      bookingId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      eventType: { type: DataTypes.STRING(80), allowNull: false },
      payload: { type: DataTypes.JSON, allowNull: false },
      status: { type: DataTypes.ENUM("pending", "delivered"), allowNull: false, defaultValue: "pending" },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      deliveredAt: { type: DataTypes.DATE, allowNull: true },
    },
    { sequelize, modelName: "NotificationOutbox" }
  );
  return NotificationOutbox;
};
