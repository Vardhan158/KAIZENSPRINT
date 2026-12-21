function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret?.trim())
    throw new Error("JWT_SECRET environment variable is required.");
  return secret;
}

module.exports = { getJwtSecret };
