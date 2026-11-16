"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class NotificationEvent extends Model {}
  NotificationEvent.init(
    {
      messageId: { type: DataTypes.STRING(160), primaryKey: true, allowNull: false },
      outcome: { type: DataTypes.ENUM("logged", "email_sent"), allowNull: false },
      processedAt: { type: DataTypes.DATE, allowNull: false },
    },
    { sequelize, modelName: "NotificationEvent", timestamps: true }
  );
  return NotificationEvent;
};
