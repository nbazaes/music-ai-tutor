import { AlertCircle, Loader2 } from "lucide-react";

interface StatusBannerProps {
  message: string | null;
  isError?: boolean;
}

export function StatusBanner({ message, isError = false }: StatusBannerProps) {
  if (!message) return null;
  return (
    <section className={`status-banner${isError ? " error" : ""}`} role="status">
      {isError ? (
        <AlertCircle size={16} aria-hidden="true" />
      ) : (
        <Loader2 size={16} aria-hidden="true" />
      )}
      <span>{message}</span>
    </section>
  );
}
