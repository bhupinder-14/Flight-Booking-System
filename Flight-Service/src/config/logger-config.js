const { createLogger, format, transports } = require("winston");
const { combine, timestamp, printf } = format;

const myFormat = printf(({ level, message, timestamp }) => {
    return `${timestamp} : ${level} : ${message}`;
});

const logger = createLogger({
    format: combine(timestamp({ format: "YYYY-MM-DD hh:mm:ss" }), myFormat),
    transports: [
        new transports.Console(),
        ...(process.env.NODE_ENV === "production" ? [] : [new transports.File({ filename: "combined.log" })]),
    ],
});

module.exports = logger;
