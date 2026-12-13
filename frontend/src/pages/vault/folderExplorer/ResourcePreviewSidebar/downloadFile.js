import { loadAsset, resolveAssetUrl } from "./resolveAssetUrl";
import notify from "../../../../lib/notify";

export function isDownloadKind(meta) {
  if (!meta) return false;
  if (meta.kind === "sheet" && meta.ext !== "csv") return true;
  if (meta.kind === "doc" && ["doc", "docx"].includes(meta.ext)) return true;
  return false;
}

export async function downloadFile(item) {
  if (!item.url_path) return;
  let blobUrl = "";
  try {
    const blob = await loadAsset(item.url_path, "blob");
    blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = item.title || "download";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch (err) {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    console.error("Download failed:", err);
    notify.error("Couldn't download the file", { description: item.title });
  }
}

export async function openAssetInNewTab(item) {
  if (!item.url_path) return;
  const assetUrl = resolveAssetUrl(item.url_path);

  if (/^https?:\/\//i.test(assetUrl)) {
    window.open(assetUrl, "_blank", "noopener,noreferrer");
    return;
  }

  const tab = window.open("about:blank", "_blank");
  if (!tab) {
    notify.error("Allow pop-ups to open this file", { description: item.title });
    return;
  }
  tab.opener = null;

  try {
    let blob = await loadAsset(item.url_path, "blob");
    // Text files: force UTF-8 so the new tab does not guess Windows-1252.
    if (blob.type.startsWith("text/")) {
      blob = new Blob([blob], { type: "text/plain;charset=utf-8" });
    }
    const blobUrl = URL.createObjectURL(blob);
    tab.location.replace(blobUrl);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (err) {
    tab.close();
    console.error("File open failed:", err);
    notify.error("Couldn't open the file", { description: item.title });
  }
}
