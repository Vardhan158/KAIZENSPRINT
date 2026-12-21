const express = require("express");
const router = express.Router();
const {
  getUsers,
  getProfile,
  getEmployeeFormOptions,
  createUser,
  updateUser,
  updateEmployeeStatus,
  updateProfile,
  changePassword,
  deleteEmployee,
} = require("../controllers/userController");
const { authenticateToken } = require("../middleware/auth");
const upload = require("../middleware/upload");

const {
  requireAdmin,
  authorizeEmployeeAccess,
} = require("../middleware/authorization");

router.get("/", authenticateToken, getUsers);
router.get("/profile", authenticateToken, getProfile);
router.get(
  "/form-options",
  authenticateToken,
  requireAdmin,
  getEmployeeFormOptions,
);
router.post(
  "/",
  authenticateToken,
  requireAdmin,
  upload.single("profilePhoto"),
  createUser,
);
router.put(
  "/profile",
  authenticateToken,
  upload.single("profilePhoto"),
  updateProfile,
);
router.put("/change-password", authenticateToken, changePassword);
router.patch(
  "/:id",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  upload.single("profilePhoto"),
  updateUser,
);
router.patch(
  "/:id/status",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  updateEmployeeStatus,
);
router.delete(
  "/:id",
  authenticateToken,
  requireAdmin,
  authorizeEmployeeAccess,
  deleteEmployee,
);

module.exports = router;
