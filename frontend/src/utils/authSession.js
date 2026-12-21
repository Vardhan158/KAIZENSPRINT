import { API_BASE } from "../config/api";

const REFRESH_KEY = "jira_refresh_token";
const PRIVATE_CACHE_PREFIX = "planner-bootstrap-";
let refreshInFlight = null;

export function clearPrivateSessionStorage() {
  localStorage.removeItem("jira_token");
  localStorage.removeItem("jira_user");
  sessionStorage.removeItem(REFRESH_KEY);
  for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
    const key = sessionStorage.key(index);
    if (key?.startsWith(PRIVATE_CACHE_PREFIX)) sessionStorage.removeItem(key);
  }
}

export function storeAuthSession({ token, refreshToken, user }) {
  let priorUser = null;
  try {
    priorUser = JSON.parse(localStorage.getItem("jira_user") || "null");
  } catch {
    /* Ignore malformed cached identity. */
  }
  const priorId = priorUser?.id || priorUser?._id;
  const nextId = user?.id || user?._id;
  const changedUser = String(priorId || "") !== String(nextId || "");
  if (changedUser) {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(PRIVATE_CACHE_PREFIX)) sessionStorage.removeItem(key);
    }
  }
  localStorage.setItem("jira_token", token);
  localStorage.setItem("jira_user", JSON.stringify(user));
  if (refreshToken) sessionStorage.setItem(REFRESH_KEY, refreshToken);
  else sessionStorage.removeItem(REFRESH_KEY);
  return changedUser;
}

export function getTokenExpiry(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return Number(JSON.parse(atob(payload)).exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

export function refreshAuthSession() {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = sessionStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return Promise.resolve(null);
  refreshInFlight = fetch(`${API_BASE}/v1/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const data = await response.json();
      if (!data.token || !data.refreshToken) return null;
      localStorage.setItem("jira_token", data.token);
      sessionStorage.setItem(REFRESH_KEY, data.refreshToken);
      return data.token;
    })
    .catch(() => null)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

export async function authenticatedFetch(url, options = {}, onTokenRefreshed) {
  const headers = new Headers(options.headers || {});
  const attemptedToken =
    headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
  const firstResponse = await fetch(url, { ...options, headers });
  if (
    firstResponse.status !== 401 ||
    (options.method && options.method.toUpperCase() !== "GET")
  )
    return firstResponse;

  // A parallel request may have already rotated the same refresh token.
  const currentToken = localStorage.getItem("jira_token") || "";
  if (currentToken && currentToken !== attemptedToken) {
    headers.set("Authorization", `Bearer ${currentToken}`);
    const retried = await fetch(url, { ...options, headers });
    if (retried.status !== 401) return retried;
  }

  const refreshedToken = await refreshAuthSession();
  if (!refreshedToken) return firstResponse;
  onTokenRefreshed?.(refreshedToken);
  headers.set("Authorization", `Bearer ${refreshedToken}`);
  return fetch(url, { ...options, headers });
}
