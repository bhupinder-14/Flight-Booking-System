const express = require("express");
const { ServerConfig, Logger } = require("./config");
const apiRoutes = require("./routes");
const { createNotificationConsumer } = require("./services/notification-consumer");

const { registerHealth } = require("./config/health");
const { sequelize } = require("./models");
let notificationConsumer;

const app = express();
registerHealth(app, sequelize, () => notificationConsumer?.isReady());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", apiRoutes);

const server = app.listen(ServerConfig.PORT, () => {
  Logger.info(`Server is listening on port ${ServerConfig.PORT}`);
  notificationConsumer = createNotificationConsumer();
});

function shutdown() {
  server.close();
  void notificationConsumer?.stop();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
