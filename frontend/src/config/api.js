const DEPLOYED_BACKEND_URL = "https://kaizensprint.onrender.com";

export const API_BASE = (
  import.meta.env.VITE_API_BASE ||
  import.meta.env.VITE_API_URL ||
  `${DEPLOYED_BACKEND_URL}/api`
).replace(/\/+$/, "");

export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || API_BASE.replace(/\/api\/?$/, "");
