const { StatusCodes } = require("http-status-codes");

const info = (req, res) => {
  return res.status(StatusCodes.OK).json({
    success: true,
      message: "Booking Service is live",
      error: null,
      data: { service: "booking" },
  });
};

module.exports = { info };
