const test = require("node:test");
const assert = require("node:assert/strict");

const secret = "gateway-booking-test-secret-with-32-bytes";
process.env.GATEWAY_BOOKING_SECRET = secret;
const { signInternalAssertion } = require("../../Flight-API-Gateway/src/utils/internal-auth");
const { requireGatewayIdentity } = require("../src/middlewares/internal-auth-middleware");
const { getAuthenticatedOwner } = require("../src/utils/booking-identity");

function responseRecorder() {
  return {
    statusCode: undefined,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("Booking rejects direct calls without a signed Gateway assertion", () => {
  const res = responseRecorder();
  let continued = false;
  requireGatewayIdentity({ headers: {} }, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 401);
});

test("Booking derives identity from the signed assertion and rejects spoofed body userId", () => {
  const assertion = signInternalAssertion({
    subject: 41,
    roles: ["customer"],
    audience: "booking",
    secret,
  });
  const req = { headers: { "x-internal-auth": assertion } };
  const res = responseRecorder();
  let continued = false;
  requireGatewayIdentity(req, res, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(req.authContext.userId, 41);

  req.body = { userId: 99 };
  const mismatchResponse = responseRecorder();
  assert.equal(getAuthenticatedOwner(req, mismatchResponse), null);
  assert.equal(mismatchResponse.statusCode, 403);
  assert.equal(getAuthenticatedOwner({ authContext: req.authContext, body: {} }, responseRecorder()), 41);
});
