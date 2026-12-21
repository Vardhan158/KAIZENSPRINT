const jwt = require("jsonwebtoken");
const { JWT_SECRET } = require("../../middleware/auth");
const User = require("../../models/User");
const Project = require("../../models/Project");
const Sprint = require("../../models/Sprint");
const Logger = require("../../utils/logger");

class SocketService {
  static io = null;
  static userSockets = new Map(); // userId -> Set of active socket instances

  static init(serverIo) {
    SocketService.io = serverIo;

    // Strict JWT Authentication & Session Validation Middleware
    SocketService.io.use(async (socket, next) => {
      try {
        const token =
          socket.handshake.auth?.token || socket.handshake.query?.token;
        if (!token || token === "undefined" || token === "null") {
          return next(
            new Error("Authentication error: Access token required."),
          );
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        if (!decoded || !decoded.id) {
          return next(
            new Error("Authentication error: Invalid token payload."),
          );
        }

        // Fetch user from MongoDB and validate account status & session tokenVersion
        const user = await User.findById(decoded.id).lean();
        if (!user) {
          return next(
            new Error("Authentication error: User no longer exists."),
          );
        }

        const status = String(
          user.accountStatus || user.status || "",
        ).toLowerCase();
        if (
          user.deletedAt ||
          status === "archived" ||
          String(user.status || "").toLowerCase() === "archived"
        ) {
          return next(new Error("Authentication error: Archived account."));
        }
        const isInactive = status.includes("inactive");
        if (isInactive) {
          return next(new Error("Authentication error: Account deactivated."));
        }

        const tokenVersion = Number(decoded.version || 0);
        const dbVersion = Number(user.tokenVersion || 0);
        if (tokenVersion !== dbVersion) {
          return next(
            new Error(
              "Authentication error: Session revoked. Please sign in again.",
            ),
          );
        }

        socket.user = {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: String(user.role || "employee").toLowerCase(),
        };
        next();
      } catch (err) {
        return next(new Error(`Authentication error: ${err.message}`));
      }
    });

    SocketService.io.on("connection", (socket) => {
      Logger.info(
        `Authenticated Secure Socket Connection: ${socket.id} (User: ${socket.user?.id})`,
      );

      if (socket.user) {
        socket.join(`user_${socket.user.id}`);
        if (!SocketService.userSockets.has(socket.user.id)) {
          SocketService.userSockets.set(socket.user.id, new Set());
        }
        SocketService.userSockets.get(socket.user.id).add(socket);

        if (socket.user.role === "admin") {
          socket.join("role_admin");
        }
      }

      // Secure Project Room Subscription with Authorization Check
      socket.on("subscribe:project", async (projectId) => {
        try {
          if (!projectId) return;
          if (socket.user.role === "admin") {
            socket.join(`project_${projectId}`);
            return;
          }
          const project = await Project.findById(projectId).lean();
          if (project) {
            const isLead =
              project.lead && String(project.lead) === socket.user.id;
            const isMember =
              project.members &&
              project.members.some((m) => String(m) === socket.user.id);
            if (isLead || isMember) {
              socket.join(`project_${projectId}`);
            }
          }
        } catch (err) {
          Logger.error("Socket project subscription error:", err.message);
        }
      });

      socket.on("unsubscribe:project", (projectId) => {
        if (projectId) socket.leave(`project_${projectId}`);
      });

      // Secure Sprint Room Subscription with Authorization Check
      socket.on("subscribe:sprint", async (sprintId) => {
        try {
          if (!sprintId) return;
          if (socket.user.role === "admin") {
            socket.join(`sprint_${sprintId}`);
            return;
          }
          const sprint = await Sprint.findById(sprintId)
            .populate("projectId")
            .lean();
          if (sprint && sprint.projectId) {
            const proj = sprint.projectId;
            const isLead = proj.lead && String(proj.lead) === socket.user.id;
            const isMember =
              proj.members &&
              proj.members.some((m) => String(m) === socket.user.id);
            if (isLead || isMember) {
              socket.join(`sprint_${sprintId}`);
            }
          }
        } catch (err) {
          Logger.error("Socket sprint subscription error:", err.message);
        }
      });

      socket.on("disconnect", () => {
        if (socket.user && socket.user.id) {
          const set = SocketService.userSockets.get(socket.user.id);
          if (set) {
            set.delete(socket);
            if (set.size === 0)
              SocketService.userSockets.delete(socket.user.id);
          }
        }
        Logger.info(`Secure socket disconnected: ${socket.id}`);
      });
    });
  }

  // Instantly disconnect all active socket connections for a revoked user session or permission change
  static disconnectUser(userId) {
    const set = SocketService.userSockets.get(String(userId));
    if (set) {
      for (const socket of set) {
        try {
          socket.disconnect(true);
        } catch (e) {}
      }
      SocketService.userSockets.delete(String(userId));
    }
  }

  // Targeted Emitters (No unrestricted global broadcasts)
  static emitIssueAssigned(assigneeId, projectId, issueData) {
    if (!SocketService.io) return;
    if (assigneeId)
      SocketService.io
        .to(`user_${assigneeId}`)
        .emit("issue:assigned", issueData);
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("issue:assigned", issueData);
  }

  static emitIssueUpdated(projectId, issueData) {
    if (!SocketService.io) return;
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("issue:updated", issueData);
  }

  static emitIssueStatusChanged(projectId, sprintId, issueData) {
    if (!SocketService.io) return;
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("issue:status_changed", issueData);
    if (sprintId)
      SocketService.io
        .to(`sprint_${sprintId}`)
        .emit("issue:status_changed", issueData);
  }

  static emitSprintStarted(projectId, sprintData) {
    if (!SocketService.io) return;
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("sprint:started", sprintData);
  }

  static emitSprintCompleted(projectId, sprintData) {
    if (!SocketService.io) return;
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("sprint:completed", sprintData);
  }

  static emitCommentCreated(projectId, commentData) {
    if (!SocketService.io) return;
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("comment:created", commentData);
  }

  static emitReviewSubmitted(projectId, reviewData) {
    if (!SocketService.io) return;
    SocketService.io.to("role_admin").emit("review:submitted", reviewData);
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("review:submitted", reviewData);
  }

  static emitReviewCompleted(assigneeId, projectId, reviewData) {
    if (!SocketService.io) return;
    if (assigneeId)
      SocketService.io
        .to(`user_${assigneeId}`)
        .emit("review:completed", reviewData);
    if (projectId)
      SocketService.io
        .to(`project_${projectId}`)
        .emit("review:completed", reviewData);
  }

  static emitNotificationNew(recipientId, notificationData) {
    if (!SocketService.io) return;
    if (recipientId) {
      SocketService.io
        .to(`user_${recipientId}`)
        .emit("notification:new", notificationData);
      SocketService.io
        .to(`user_${recipientId}`)
        .emit(`notification_${recipientId}`, notificationData);
    }
  }
}

module.exports = SocketService;
