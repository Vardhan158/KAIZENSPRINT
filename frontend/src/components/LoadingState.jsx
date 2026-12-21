import { LoaderCircle } from "lucide-react";

export default function LoadingState({
  label = "Loading workspace...",
  fullPage = false,
}) {
  return (
    <div
      className={`flex items-center justify-center gap-3 text-sm font-medium text-[#475569] ${fullPage ? "min-h-[55vh]" : "py-16"}`}
      role="status"
      aria-live="polite"
    >
      <LoaderCircle
        className="h-5 w-5 animate-spin text-[#2563EB]"
        aria-hidden="true"
      />
      <span>{label}</span>
    </div>
  );
}
