const { isPendingInvitation } = require("../utils/accountStatus");
const { runWithPrincipal } = require("./organizationScope");
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const { getJwtSecret } = require("../config/jwt");

const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token || token === "undefined" || token === "null") {
    return res
      .status(401)
      .json({ error: "Access token required. Please sign in." });
  }

  let secret;
  try {
    secret = getJwtSecret();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  jwt.verify(token, secret, async (err, decodedUser) => {
    if (err) {
      return res
        .status(401)
        .json({
          error: "Session expired or token invalid. Please sign in again.",
        });
    }

    try {
      if (!decodedUser || !decodedUser.id) {
        return res.status(401).json({ error: "Invalid token payload." });
      }

      // Fetch the authenticated user from MongoDB on every protected request
      const user = await User.findById(decodedUser.id).lean();
      if (!user) {
        return res
          .status(401)
          .json({ error: "User account no longer exists." });
      }

      // Reject deleted or inactive users
      const accountStatus = String(
        user.accountStatus || user.status || "",
      ).toLowerCase();
      if (
        user.deletedAt ||
        accountStatus === "archived" ||
        String(user.status || "").toLowerCase() === "archived"
      ) {
        return res
          .status(403)
          .json({ error: "Account archived. Access revoked." });
      }
      if (isPendingInvitation(user) || accountStatus.includes("inactive")) {
        return res
          .status(403)
          .json({ error: "Account deactivated. Access revoked." });
      }

      // Validate session revocation: reject previously issued access tokens after logout or password reset/change
      const tokenVersion = Number(decodedUser.version || 0);
      const dbVersion = Number(user.tokenVersion || 0);
      if (tokenVersion !== dbVersion) {
        return res
          .status(401)
          .json({
            error:
              "Session revoked due to logout or password change. Please sign in again.",
          });
      }

      // Use the current database role for authorization (NEVER trust token claims when DB lookup fails)
      const role = String(user.role || "employee").toLowerCase();
      req.user = {
        id: user._id,
        organizationId: user.organizationId ?? null,
        email: user.email,
        name: user.name,
        role,
      };
      runWithPrincipal(req.user, next);
    } catch (dbErr) {
      // NEVER trust token claims on database lookup failure
      return res
        .status(401)
        .json({
          error: "Authentication verification failed. Database lookup error.",
        });
    }
  });
};

module.exports = { authenticateToken, JWT_SECRET: process.env.JWT_SECRET };
