const { StatusCodes } = require("http-status-codes");

function getAuthenticatedOwner(req, res) {
  const authenticatedUserId = req.authContext?.userId;
  if (!Number.isSafeInteger(authenticatedUserId) || authenticatedUserId <= 0) {
    res.status(StatusCodes.UNAUTHORIZED).json({
      success: false,
      error: { code: "UNAUTHENTICATED", message: "Authenticated user identity is missing" },
    });
    return null;
  }
  if (req.body.userId !== undefined && Number(req.body.userId) !== authenticatedUserId) {
    res.status(StatusCodes.FORBIDDEN).json({
      success: false,
      error: { code: "BOOKING_OWNER_MISMATCH", message: "userId must match the authenticated user" },
    });
    return null;
  }
  return authenticatedUserId;
}

module.exports = { getAuthenticatedOwner };
