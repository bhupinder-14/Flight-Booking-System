const express = require("express");
const rateLimit = require("express-rate-limit");
const { createProxyMiddleware } = require("http-proxy-middleware");
const { ServerConfig } = require("./config");
const apiRoutes = require("./routes");
const { checkAuth } = require("./middlewares/auth-request-middleware");

const { registerHealth } = require("./config/health");
const { sequelize } = require("./models");

const app = express();
registerHealth(app, sequelize);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 2 minutes
  max: 100, // Limit each IP to 100 requests per `window` (here, per 15 minutes)
});

app.use(limiter);

// Creating Proxy
app.use(
  "/flightsService",
  checkAuth,
  createProxyMiddleware({
    target: ServerConfig.FLIGHT_SERVICE,
    changeOrigin: true,
    pathRewrite: { "^/flightsService": "/" },
    on: {
      proxyReq(proxyReq, req) {
        proxyReq.setHeader("x-internal-auth", req.gatewayAssertion);
      },
    },
  })
);
app.use(
  "/bookingService",
  checkAuth,
  createProxyMiddleware({
    target: ServerConfig.BOOKING_SERVICE,
    changeOrigin: true,
    pathRewrite: { "^/bookingService": "/" },
    on: {
      proxyReq(proxyReq, req) {
        proxyReq.setHeader("x-internal-auth", req.gatewayAssertion);
      },
    },
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/api", apiRoutes);

app.listen(ServerConfig.PORT, () => {
  console.log(`Server is listening on port ${ServerConfig.PORT}`);
});
