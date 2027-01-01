const express = require("express");
const { ServerConfig, Queue } = require("./config");
const apiRoutes = require("./routes");
const CRON = require("./utils/common/cron-jobs");
const { dispatchPendingNotifications } = require("./services/notification-outbox-service");

const { registerHealth } = require("./config/health");
const { sequelize } = require("./models");

const app = express();
registerHealth(app, sequelize, Queue.isReady);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", apiRoutes);
app.use("/bookingService/api", apiRoutes);

app.listen(ServerConfig.PORT, async () => {
    console.log(`Server is listening on port ${ServerConfig.PORT}`);
    await Queue.connectQueue();
    await dispatchPendingNotifications().catch((error) => {
        console.error(`Notification outbox scan deferred (${error.code || "UNKNOWN"})`);
    });
    const outboxTimer = setInterval(() => {
        void dispatchPendingNotifications().catch((error) => {
            console.error(`Notification outbox scan deferred (${error.code || "UNKNOWN"})`);
        });
    }, 5000);
    outboxTimer.unref?.();
    CRON();
});
