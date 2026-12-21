const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mongoSanitize = require("express-mongo-sanitize");
const path = require("path");
const fs = require("fs");

const requestIdMiddleware = require("../middleware/requestId");
const errorHandler = require("../middleware/errorHandler");
const { getAllowedOrigins } = require("../config/corsOrigins");
const v1ApiRouter = require("./api/v1/index");

// Legacy routes
const authRoutes = require("../routes/authRoutes");
const userRoutes = require("../routes/userRoutes");
const projectRoutes = require("../routes/projectRoutes");
const sprintRoutes = require("../routes/sprintRoutes");
const taskRoutes = require("../routes/taskRoutes");
const bugRoutes = require("../routes/bugRoutes");
const progressRoutes = require("../routes/progressRoutes");
const analyticsRoutes = require("../routes/analyticsRoutes");
const notificationRoutes = require("../routes/notificationRoutes");
const settingsRoutes = require("../routes/settingsRoutes");
const auditLogRoutes = require("../routes/auditLogRoutes");
const exportRoutes = require("../routes/exportRoutes");

const uploadsDir = path.join(__dirname, "../uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

const app = express();

// Trust proxy for Render / load balancer environment
app.set("trust proxy", 1);

// Request ID Correlation Middleware
app.use(requestIdMiddleware);

// Security headers are applied before route handling.
app.use(helmet({ contentSecurityPolicy: false }));

// Explicit CORS Origin Allowlist
const allowedOrigins = getAllowedOrigins();

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(
      new Error(`CORS policy violation: Origin ${origin} not allowed.`),
    );
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  credentials: true,
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
// Parse request bodies before removing MongoDB operator keys.
app.use(mongoSanitize());

// Health Check Endpoints for Render
app.get("/health", (req, res) => {
  res
    .status(200)
    .json({
      status: "healthy",
      uptime: process.uptime(),
      timestamp: new Date(),
    });
});

// Backend Fallback HTML Handler for Password Reset Links clicked from Email
app.get("/reset-password", (req, res) => {
  const token = req.query.token || "";
  const frontendUrl =
    process.env.FRONTEND_URL || "https://kaizensprint-1.onrender.com";
  return res.redirect(
    302,
    `${frontendUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`,
  );
});

// Redirect non-API browser requests to the frontend application URL
app.get(
  [
    "/",
    "/login",
    "/dashboard",
    "/admin",
    "/employee",
    "/forgot-password",
    "/activate-account",
  ],
  (req, res) => {
    const frontendUrl =
      process.env.FRONTEND_URL || "https://kaizensprint-1.onrender.com";
    return res.redirect(
      302,
      `${frontendUrl.replace(/\/$/, "")}${req.originalUrl}`,
    );
  },
);

// Auth Endpoint Rate Limiting
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip: (req) => req.method === "OPTIONS",
  message: {
    error:
      "Too many authentication attempts. Please try again after 15 minutes.",
  },
});

app.use("/api/v1/auth", authLimiter);
app.use("/api/auth", authLimiter);

app.use("/uploads", express.static(uploadsDir));

// Socket.IO is initialized before the server starts accepting requests.
// Attach it before the API routers so mutations can publish their events.
app.use((req, res, next) => {
  req.io = require("../infrastructure/sockets/SocketService").io;
  next();
});

// V1 API Endpoints
app.use("/api/v1", v1ApiRouter);

// Legacy API Endpoints for complete backward compatibility
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/sprints", sprintRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/bugs", bugRoutes);
app.use("/api/progress", progressRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/export", exportRoutes);

// Centralized Error Handling Middleware
app.use(errorHandler);

module.exports = app;
