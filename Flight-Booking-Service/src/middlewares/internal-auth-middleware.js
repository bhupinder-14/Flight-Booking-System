const { StatusCodes } = require("http-status-codes");
const { ServerConfig } = require("../config");
const { verifyGatewayAssertion } = require("../utils/internal-auth");

function requireGatewayIdentity(req, res, next) {
  const claims = verifyGatewayAssertion(
    req.headers["x-internal-auth"],
    ServerConfig.GATEWAY_BOOKING_SECRET
  );
  if (!claims) {
    return res.status(StatusCodes.UNAUTHORIZED).json({
      success: false,
      error: { code: "UNTRUSTED_CALLER", message: "A trusted Gateway assertion is required" },
    });
  }
  req.authContext = { userId: Number(claims.sub), roles: claims.roles };
  return next();
}

module.exports = { requireGatewayIdentity };
