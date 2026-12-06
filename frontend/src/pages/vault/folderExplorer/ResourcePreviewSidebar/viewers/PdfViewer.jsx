import PreviewSkeleton from "../PreviewSkeleton";
import useVaultAssetUrl from "../useVaultAssetUrl";

export default function PdfViewer({ item }) {
  const { status, url } = useVaultAssetUrl(item.url_path);

  if (status === "loading") return <PreviewSkeleton padding="p-3" />;
  if (status === "error") {
    return <p className="p-4 text-xs text-[var(--color-text-muted)]">Could not load this PDF.</p>;
  }

  return (
    <iframe
      src={url}
      title={item.title}
      className="min-h-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-alt)]"
    />
  );
}
