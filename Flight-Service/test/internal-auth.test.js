const test = require("node:test");
const assert = require("node:assert/strict");

const gatewaySecret = "gateway-flight-test-secret-with-32-bytes";
const bookingSecret = "booking-flight-test-secret-with-32-bytes";
process.env.GATEWAY_FLIGHT_SECRET = gatewaySecret;
process.env.BOOKING_FLIGHT_SECRET = bookingSecret;
const { signInternalAssertion } = require("../../Flight-API-Gateway/src/utils/internal-auth");
const { signBookingAssertion } = require("../../Flight-Booking-Service/src/utils/internal-auth");
const Auth = require("../src/middlewares/internal-auth-middleware");

function responseRecorder() {
  return {
    statusCode: undefined,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function invoke(middleware, token) {
  const req = { headers: token ? { "x-internal-auth": token } : {} };
  const res = responseRecorder();
  let continued = false;
  middleware(req, res, () => { continued = true; });
  return { req, res, continued };
}

test("Flight APIs reject direct requests without a signed service assertion", () => {
  const result = invoke(Auth.requireGatewayIdentity);
  assert.equal(result.continued, false);
  assert.equal(result.res.statusCode, 401);
});

test("only admins can mutate Flight resources through Gateway", () => {
  const customerToken = signInternalAssertion({ subject: 5, roles: ["customer"], audience: "flight", secret: gatewaySecret });
  const adminToken = signInternalAssertion({ subject: 1, roles: ["admin"], audience: "flight", secret: gatewaySecret });
  const customer = invoke(Auth.requireGatewayAdmin, customerToken);
  assert.equal(customer.continued, false);
  assert.equal(customer.res.statusCode, 403);
  const admin = invoke(Auth.requireGatewayAdmin, adminToken);
  assert.equal(admin.continued, true);
  assert.equal(admin.req.authContext.userId, 1);
});

test("Booking Service can call the inventory writer with its separate service secret", () => {
  const token = signBookingAssertion({ audience: "flight", secret: bookingSecret });
  const result = invoke(Auth.requireInventoryWriter, token);
  assert.equal(result.continued, true);
  assert.equal(result.req.authContext.service, "booking");
});
