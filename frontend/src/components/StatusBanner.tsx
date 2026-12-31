interface StatusBannerProps {
  message: string | null;
  isError?: boolean;
}

export function StatusBanner({ message, isError = false }: StatusBannerProps) {
  if (!message) return null;
  return (
    <section className={`status-banner${isError ? " error" : ""}`} role="status">
      {message}
    </section>
  );
}
