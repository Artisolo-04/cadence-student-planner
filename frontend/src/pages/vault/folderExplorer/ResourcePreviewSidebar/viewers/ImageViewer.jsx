import { ImageOff } from "lucide-react";
import PreviewSkeleton from "../PreviewSkeleton";
import useVaultAssetUrl from "../useVaultAssetUrl";

export default function ImageViewer({ item }) {
  const { status, url } = useVaultAssetUrl(item.url_path);

  if (status === "loading") return <PreviewSkeleton padding="p-3" />;
  if (status === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-text)_3%,var(--color-surface))] text-[var(--color-text-muted)]">
        <ImageOff size={22} />
        <p className="text-xs">Image preview unavailable.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center overflow-auto rounded-lg border border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-text)_3%,var(--color-surface))] p-2">
      <img
        src={url}
        alt={item.title}
        className="max-h-full max-w-full rounded-md object-contain"
      />
    </div>
  );
}
