export const getInitials = (name = "") => {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const first = parts[0][0] || "";
  const midOrLast =
    parts[Math.floor(parts.length / 2)][0] || parts[parts.length - 1][0] || "";
  return (first + midOrLast).toUpperCase();
};
