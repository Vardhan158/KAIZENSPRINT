// The public OAuth client ID must match the Google client used by Login.jsx.
const clientId =
  process.env.GOOGLE_CLIENT_ID ||
  "744543574666-oqivljk6b1ds7g587a60r6d3bsonqlur.apps.googleusercontent.com";

async function verifyGoogleIdentity({ accessToken, credential, token }) {
  const idToken = credential || token;
  const value = accessToken || idToken;
  if (typeof value !== "string" || !value.trim()) return null;
  const endpoint = "https://oauth2.googleapis.com/tokeninfo";
  const options = { signal: AbortSignal.timeout(5000), redirect: "error" };
  try {
    const url = accessToken
      ? `${endpoint}?access_token=${encodeURIComponent(accessToken)}`
      : `${endpoint}?id_token=${encodeURIComponent(idToken)}`;
    const response = await fetch(url, options);
    if (!response.ok) return null;
    const claims = await response.json();
    if ((claims.aud ?? claims.audience) !== clientId) return null;
    if (claims.azp && claims.azp !== clientId) return null;
    if (accessToken) {
      if (!(Number(claims.expires_in) > 0)) return null;
    } else if (
      !["accounts.google.com", "https://accounts.google.com"].includes(
        claims.iss,
      ) ||
      !(Number(claims.exp) > Date.now() / 1000)
    )
      return null;
    if (
      ![true, "true"].includes(
        claims.email_verified ?? claims.verified_email,
      ) ||
      typeof claims.email !== "string" ||
      !claims.email.trim() ||
      !claims.sub
    )
      return null;
    return {
      email: claims.email.trim().toLowerCase(),
      subject: claims.sub,
      picture: claims.picture,
    };
  } catch {
    return null;
  }
}

module.exports = { verifyGoogleIdentity };
