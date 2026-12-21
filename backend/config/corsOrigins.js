const getAllowedOrigins = () =>
  new Set([
    "https://kaizensprint-1.onrender.com",
    "https://kaizensprint.onrender.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    ...(process.env.CORS_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]);

module.exports = { getAllowedOrigins };
