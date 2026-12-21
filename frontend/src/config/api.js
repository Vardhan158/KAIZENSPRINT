const DEFAULT_BACKEND_URL = import.meta.env.DEV
  ? "http://localhost:5000"
  : "https://kaizensprint.onrender.com";

export const API_BASE = (
  import.meta.env.VITE_API_BASE || `${DEFAULT_BACKEND_URL}/api`
).replace(/\/+$/, "");
export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || API_BASE.replace(/\/api\/?$/, "");
