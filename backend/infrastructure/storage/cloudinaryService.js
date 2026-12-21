const cloudinary = require("cloudinary").v2;
const fs = require("fs/promises");
const path = require("path");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "dujdjt4l7",
  api_key: process.env.CLOUDINARY_API_KEY || "687418671289766",
  api_secret:
    process.env.CLOUDINARY_API_SECRET || "s4a1Mr3L3AdOCjM2Cn7NalLUXx4",
});

const getMimeType = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".pdf") return "application/pdf";
  return "application/octet-stream";
};

async function uploadToCloudinary(filePath, folder = "kaizensprint_avatars") {
  if (!filePath)
    return "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";

  try {
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: "image",
      transformation: [
        { width: 300, height: 300, crop: "fill", gravity: "face" },
      ],
    });
    await fs.unlink(filePath).catch(() => {});
    return result.secure_url;
  } catch (err) {
    console.warn("[Cloudinary Warning] Primary Cloudinary upload failed, using inline data URI fallback:", err.message);
    try {
      const buffer = await fs.readFile(filePath);
      const mime = getMimeType(filePath);
      const base64Data = `data:${mime};base64,${buffer.toString("base64")}`;
      await fs.unlink(filePath).catch(() => {});
      return base64Data;
    } catch (readErr) {
      await fs.unlink(filePath).catch(() => {});
      return "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150";
    }
  }
}

async function uploadFileToCloudinary(
  filePath,
  folder = "kaizensprint_task_attachments",
) {
  if (!filePath) throw new Error("File path is required.");
  try {
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: "auto",
    });
    await fs.unlink(filePath).catch(() => {});
    return { url: result.secure_url, publicId: result.public_id };
  } catch (err) {
    console.warn("[Cloudinary Warning] Primary Cloudinary file upload failed, using inline data URI fallback:", err.message);
    try {
      const buffer = await fs.readFile(filePath);
      const mime = getMimeType(filePath);
      const base64Data = `data:${mime};base64,${buffer.toString("base64")}`;
      await fs.unlink(filePath).catch(() => {});
      return { url: base64Data, publicId: `local_${Date.now()}` };
    } catch (readErr) {
      await fs.unlink(filePath).catch(() => {});
      throw new Error(`File upload failed: ${err.message}`);
    }
  }
}

module.exports = { uploadToCloudinary, uploadFileToCloudinary, cloudinary };
