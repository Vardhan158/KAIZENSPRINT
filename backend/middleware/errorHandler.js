const errorHandler = (err, req, res, next) => {
  console.error("[API Error]", err.stack || err.message);
  const status =
    err.status ||
    (res.statusCode && res.statusCode !== 200 ? res.statusCode : 500);
  const message =
    process.env.NODE_ENV === "production" && status === 500
      ? "Internal server error. Please try again later."
      : err.message;

  if (!res.headersSent) {
    res.status(status).json({ error: message });
  }
};

module.exports = errorHandler;
