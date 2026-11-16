const { StatusCodes } = require("http-status-codes");
const { ServerConfig } = require("../config");
const crypto = require("crypto");

function verifyAssertion(token, secret, issuer, now = Date.now()) {
  if (typeof secret !== "string" || secret.length < 32 || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest();
  let provided;
  try {
    provided = Buffer.from(parts[1], "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const nowSeconds = Math.floor(now / 1000);
    if (
      claims.iss !== issuer || claims.aud !== "flight" ||
      !claims.sub || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      claims.iat > nowSeconds + 5 || claims.exp <= nowSeconds ||
      claims.exp - claims.iat > 60 || !Array.isArray(claims.roles)
    ) return null;
    return claims;
  } catch {
    return null;
  }
}

function gatewayClaims(req) {
  return verifyAssertion(req.headers["x-internal-auth"], ServerConfig.GATEWAY_FLIGHT_SECRET, "gateway");
}

function bookingClaims(req) {
  return verifyAssertion(req.headers["x-internal-auth"], ServerConfig.BOOKING_FLIGHT_SECRET, "booking");
}

function reject(res) {
  return res.status(StatusCodes.UNAUTHORIZED).json({
    success: false,
    error: { code: "UNTRUSTED_CALLER", message: "A trusted service assertion is required" },
  });
}

function requireGatewayIdentity(req, res, next) {
  const claims = gatewayClaims(req);
  if (!claims) return reject(res);
  req.authContext = { userId: Number(claims.sub), roles: claims.roles, issuer: claims.iss };
  return next();
}

function requireGatewayAdmin(req, res, next) {
  const claims = gatewayClaims(req);
  if (!claims) return reject(res);
  if (!claims.roles.includes("admin")) {
    return res.status(StatusCodes.FORBIDDEN).json({
      success: false,
      error: { code: "FORBIDDEN", message: "Administrator role is required" },
    });
  }
  req.authContext = { userId: Number(claims.sub), roles: claims.roles, issuer: claims.iss };
  return next();
}

function requireGatewayOrBooking(req, res, next) {
  const gateway = gatewayClaims(req);
  if (gateway) {
    req.authContext = { userId: Number(gateway.sub), roles: gateway.roles, issuer: gateway.iss };
    return next();
  }
  const booking = bookingClaims(req);
  if (booking) {
    req.authContext = { service: "booking", issuer: booking.iss };
    return next();
  }
  return reject(res);
}

function requireInventoryWriter(req, res, next) {
  const booking = bookingClaims(req);
  if (booking) {
    req.authContext = { service: "booking", issuer: booking.iss };
    return next();
  }
  return requireGatewayAdmin(req, res, next);
}

function requireBookingService(req, res, next) {
  const claims = bookingClaims(req);
  if (!claims) return reject(res);
  req.authContext = { service: "booking", issuer: claims.iss };
  return next();
}

module.exports = {
  requireGatewayIdentity,
  requireGatewayAdmin,
  requireGatewayOrBooking,
  requireInventoryWriter,
  requireBookingService,
};
