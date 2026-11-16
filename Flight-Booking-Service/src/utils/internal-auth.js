const crypto = require("crypto");

function verifyGatewayAssertion(token, secret, now = Date.now()) {
  if (typeof secret !== "string" || secret.length < 32 || typeof token !== "string") {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(parts[0])
    .digest();
  let provided;
  try {
    provided = Buffer.from(parts[1], "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const claims = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const nowSeconds = Math.floor(now / 1000);
    if (
      claims.iss !== "gateway" ||
      claims.aud !== "booking" ||
      !/^\d+$/.test(String(claims.sub)) ||
      !Number.isInteger(claims.iat) ||
      !Number.isInteger(claims.exp) ||
      claims.iat > nowSeconds + 5 ||
      claims.exp <= nowSeconds ||
      claims.exp - claims.iat > 60 ||
      !Array.isArray(claims.roles)
    ) return null;
    return claims;
  } catch {
    return null;
  }
}

function signBookingAssertion({ audience, secret, now = Date.now() }) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("Booking-to-Flight authentication is not configured");
  }
  const issuedAt = Math.floor(now / 1000);
  const payload = Buffer.from(JSON.stringify({
    iss: "booking",
    aud: audience,
    sub: "booking-service",
    roles: [],
    iat: issuedAt,
    exp: issuedAt + 60,
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

module.exports = { verifyGatewayAssertion, signBookingAssertion };
