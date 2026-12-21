const jwt = require("jsonwebtoken");
const User = require("../../models/User");
const { getTaskAssigneeIds } = require("../../utils/taskAssigneeQuery");

class SocketService {
  static io = null;
  static userSockets = new Map();

  static init(serverIo) {
    SocketService.io = serverIo;
    serverIo.use(async (socket, next) => {
      try {
        const token =
          socket.handshake.auth?.token || socket.handshake.query?.token;
        if (!token || !process.env.JWT_SECRET)
          return next(new Error("Authentication required."));
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.id) return next(new Error("Invalid session."));
        const user = await User.findById(decoded.id).lean();
        if (!user) return next(new Error("Account unavailable."));
        const status = String(
          user.accountStatus || user.status || "",
        ).toLowerCase();
        if (
          user.deletedAt ||
          status === "archived" ||
          status.includes("inactive")
        ) {
          return next(new Error("Account is inactive."));
        }
        if (Number(decoded.version || 0) !== Number(user.tokenVersion || 0)) {
          return next(new Error("Session revoked."));
        }
        socket.user = {
          id: String(user._id),
          role: String(user.role || "employee").toLowerCase(),
        };
        next();
      } catch (error) {
        next(new Error("Invalid session."));
      }
    });

    serverIo.on("connection", (socket) => {
      socket.join(`user_${socket.user.id}`);
      if (socket.user.role === "admin") socket.join("role_admin");
      if (!SocketService.userSockets.has(socket.user.id))
        SocketService.userSockets.set(socket.user.id, new Set());
      SocketService.userSockets.get(socket.user.id).add(socket);
      socket.on("disconnect", () => {
        const sockets = SocketService.userSockets.get(socket.user.id);
        sockets?.delete(socket);
        if (sockets?.size === 0)
          SocketService.userSockets.delete(socket.user.id);
      });
    });
  }

  static disconnectUser(userId) {
    const sockets = SocketService.userSockets.get(String(userId));
    if (!sockets) return;
    for (const socket of sockets) socket.disconnect(true);
    SocketService.userSockets.delete(String(userId));
  }

  static emitToUser(userId, event, payload) {
    if (!SocketService.io || !userId) return;
    SocketService.io
      .to(`user_${userId}`)
      .emit(event || "notification:new", payload);
    SocketService.io
      .to(`user_${userId}`)
      .emit(`notification_${userId}`, payload);
  }

  static broadcast(event, payload) {
    if (SocketService.io) {
      SocketService.io.emit(event, payload);
    }
  }

  static emitTaskChange(event, task, previousAssigneeIds = null) {
    if (!SocketService.io || !task) return;
    const taskPayload = task.toObject ? task.toObject() : task;
    const previousIds = Array.isArray(previousAssigneeIds)
      ? previousAssigneeIds
      : previousAssigneeIds
        ? [previousAssigneeIds]
        : [];
    const recipients = new Set(
      [
        ...previousIds
          .map((value) => String(value?._id || value))
          .filter(Boolean),
        ...getTaskAssigneeIds(taskPayload),
      ].filter(Boolean),
    );
    SocketService.io.to("role_admin").emit(event, taskPayload);
    recipients.forEach((userId) =>
      SocketService.io.to(`user_${userId}`).emit(event, taskPayload),
    );
  }

  static emitTaskDeleted(taskId, projectId, assigneeId) {
    SocketService.emitTaskChange("task_deleted", {
      _id: String(taskId),
      projectId: String(projectId || ""),
      assigneeId: assigneeId || null,
    });
  }
}

module.exports = SocketService;
