const express = require("express");
const { ServerConfig } = require("./config");
const apiRoutes = require("./routes");

const { registerHealth } = require("./config/health");
const { sequelize } = require("./models");

const app = express();
registerHealth(app, sequelize);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", apiRoutes);
app.use("/flightsService/api", apiRoutes);

app.listen(ServerConfig.PORT, () => {
    console.log(`Server is listening on port ${ServerConfig.PORT}`);
});
