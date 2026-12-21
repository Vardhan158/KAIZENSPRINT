const { AsyncLocalStorage } = require("node:async_hooks");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const uploadDirectory = path.join(__dirname, "../uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const storage = multer.memoryStorage(); // Use memory storage to inspect magic bytes

const validateImageMagicBytes = (buffer) => {
  if (!buffer || buffer.length < 4) return false;
  // JPEG: ff d8 ff
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return true;
  // PNG: 89 50 4e 47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  )
    return true;
  // WebP: RIFF .... WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46
  )
    return true;
  return false;
};

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const taskAttachment =
      String(req.originalUrl || "").includes("/tasks/") &&
      String(req.originalUrl || "").includes("/attachments");
    const bugEvidence = String(req.originalUrl || "").includes("/bugs");
    const isGeneralEvidence = taskAttachment || bugEvidence;
    const allowedTypes = isGeneralEvidence
      ? [
          "image/jpeg",
          "image/png",
          "image/webp",
          "video/mp4",
          "video/webm",
          "application/pdf",
          "text/plain",
          "application/zip",
          "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ]
      : ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.mimetype)) {
      return cb(
        new Error(
          isGeneralEvidence
            ? "Unsupported attachment type."
            : "Profile photo must be a valid JPEG, PNG or WebP image.",
        ),
      );
    }
    return cb(null, true);
  },
});

const originalSingle = upload.single.bind(upload);

// Middleware to write buffer to disk after magic bytes verification
const processValidatedUpload = (fieldName) => {
  const multerMiddleware = originalSingle(fieldName);
  return (req, res, next) => {
    // Keep the verified organization context across multipart stream events.
    multerMiddleware(
      req,
      res,
      AsyncLocalStorage.bind((err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (req.file) {
          const requestPath = String(req.originalUrl || "");
          const evidenceUpload =
            (requestPath.includes("/tasks/") &&
              requestPath.includes("/attachments")) ||
            requestPath.includes("/bugs");
          if (!evidenceUpload && !validateImageMagicBytes(req.file.buffer)) {
            return res
              .status(400)
              .json({
                error:
                  "File content validation failed: Invalid image file signature (magic bytes).",
              });
          }
          const uniqueSuffix =
            Date.now() + "-" + Math.round(Math.random() * 1e9);
          const filename =
            req.file.fieldname +
            "-" +
            uniqueSuffix +
            path.extname(req.file.originalname);
          const filepath = path.join(uploadDirectory, filename);
          fs.writeFileSync(filepath, req.file.buffer);
          req.file.path = filepath;
          req.file.filename = filename;
        }
        next();
      }),
    );
  };
};

upload.single = processValidatedUpload;
module.exports = upload;
