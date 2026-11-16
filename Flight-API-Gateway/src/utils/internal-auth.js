const crypto = require("crypto");

const ASSERTION_TTL_SECONDS = 60;

function signInternalAssertion({ subject, roles, audience, secret, now = Date.now() }) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("Internal service authentication is not configured");
  }

  const issuedAt = Math.floor(now / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: "gateway",
      aud: audience,
      sub: String(subject),
      roles: Array.isArray(roles) ? roles : [],
      iat: issuedAt,
      exp: issuedAt + ASSERTION_TTL_SECONDS,
    })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

module.exports = { signInternalAssertion, ASSERTION_TTL_SECONDS };
