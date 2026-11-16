const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "unit-test-only-jwt-secret-with-sufficient-length";
process.env.JWT_EXPIRY = "1h";
const Auth = require("../src/utils/common/auth");
const { toSafeUser } = require("../src/utils/safe-user");
const { signInternalAssertion } = require("../src/utils/internal-auth");
const { verifyGatewayAssertion } = require("../../Flight-Booking-Service/src/utils/internal-auth");

test("signup DTO contains only public user fields", () => {
  const response = toSafeUser({
    get: () => ({
      id: 7,
      email: "customer@example.test",
      password: "$2b$12$never-return-this-hash",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      resetToken: "internal-only",
    }),
  });
  assert.deepEqual(Object.keys(response).sort(), ["createdAt", "email", "id", "updatedAt"]);
  assert.equal(JSON.stringify(response).includes("password"), false);
  assert.equal(JSON.stringify(response).includes("$2b$"), false);
});

test("JWT verification rejects tampered and expired tokens", () => {
  const originalLog = console.log;
  console.log = () => {};
  try {
    const valid = Auth.createToken({ id: 7, email: "customer@example.test" });
    assert.equal(Auth.verifyToken(valid).id, 7);
    const expired = jwt.sign({ id: 7 }, process.env.JWT_SECRET, { expiresIn: -1 });
    assert.throws(() => Auth.verifyToken(expired), { name: "TokenExpiredError" });
    const tampered = `${valid.slice(0, -1)}${valid.endsWith("a") ? "b" : "a"}`;
    assert.throws(() => Auth.verifyToken(tampered), { name: "JsonWebTokenError" });
  } finally {
    console.log = originalLog;
  }
});

test("Gateway assertion is audience-bound and accepted by Booking", () => {
  const secret = "gateway-booking-test-secret-with-32-bytes";
  const token = signInternalAssertion({
    subject: 7,
    roles: ["customer"],
    audience: "booking",
    secret,
  });
  const claims = verifyGatewayAssertion(token, secret);
  assert.equal(claims.sub, "7");
  assert.equal(claims.aud, "booking");
  assert.equal(verifyGatewayAssertion(token, `${secret}-wrong`), null);
  assert.equal(verifyGatewayAssertion(token, secret, Date.now() + 61_000), null);
});
