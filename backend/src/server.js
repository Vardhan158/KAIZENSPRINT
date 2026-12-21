require("dotenv").config();
// Validate before loading the app, connecting to MongoDB or opening a socket.
require("../config/jwt").getJwtSecret();
const http = require("http");
const { Server } = require("socket.io");

const app = require("./app");
const { connectDB } = require("../config/db");
const { seedInitialData } = require("../seed");
const Logger = require("../utils/logger");
const SocketService = require("../infrastructure/sockets/SocketService");
const Notification = require("../models/Notification");
const {
  startEmailNotificationWorker,
} = require("../services/EmailNotificationService");
const {
  startNotificationScheduler,
} = require("../services/NotificationScheduler");
const { getAllowedOrigins } = require("../config/corsOrigins");

process.on("unhandledRejection", (reason) => {
  Logger.error("Unhandled Rejection:", reason);
});
process.on("uncaughtException", (err) => {
  Logger.error("Uncaught Exception:", err);
});

const server = http.createServer(app);
const allowedOrigins = getAllowedOrigins();
const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(
        new Error(
          `Socket.IO CORS policy violation: Origin ${origin} not allowed.`,
        ),
      );
    },
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    credentials: true,
  },
});

SocketService.init(io);

app.use((req, res, next) => {
  req.io = io;
  next();
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, "0.0.0.0", () => {
  Logger.info(`KaizenSprint Server running on port ${PORT}`);
  connectDB(async (isDbConnected) => {
    await seedInitialData(isDbConnected);
    if (isDbConnected) {
      await startEmailNotificationWorker();
      await Notification.init();
      startNotificationScheduler(io);
    }
  });
});
