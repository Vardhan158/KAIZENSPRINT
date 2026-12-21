import { useState, useEffect } from "react";
import { getInitials } from "../utils/initials";

export default function UserAvatar({
  user,
  className = "w-9 h-9 rounded-full object-cover ring-2 ring-indigo-500/30 shrink-0",
}) {
  const [imgError, setImgError] = useState(false);
  const avatarUrl = user?.avatar;
  const name = user?.name || "User";

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  if (
    !avatarUrl ||
    typeof avatarUrl !== "string" ||
    !avatarUrl.trim() ||
    imgError
  ) {
    return (
      <div
        className={`flex items-center justify-center bg-indigo-600 text-white font-bold select-none ${className}`}
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <img
      loading="lazy"
      src={avatarUrl}
      alt={name}
      onError={() => setImgError(true)}
      className={className}
    />
  );
}
