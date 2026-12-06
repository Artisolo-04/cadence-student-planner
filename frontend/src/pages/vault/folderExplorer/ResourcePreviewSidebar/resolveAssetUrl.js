import api from "../../../../lib/api";

export function resolveAssetUrl(urlPath) {
  if (!urlPath) return "";
  if (/^https?:\/\//i.test(urlPath)) return urlPath;

  const prefix = "/uploads/vault-docs/";
  if (!urlPath.startsWith(prefix)) return "";
  const filename = urlPath.slice(prefix.length);
  if (!filename || filename.includes("/")) return "";

  return `/vault/files/${encodeURIComponent(filename)}`;
}

export async function loadAsset(urlPath, responseType = "blob") {
  const assetUrl = resolveAssetUrl(urlPath);
  if (!assetUrl) throw new Error("Invalid Vault file URL");

  if (/^https?:\/\//i.test(assetUrl)) {
    const response = await fetch(assetUrl);
    if (!response.ok) throw new Error("File request failed: " + response.status);
    if (responseType === "arraybuffer") return response.arrayBuffer();
    if (responseType === "text") return response.text();
    return response.blob();
  }

  const response = await api.get(assetUrl, { responseType });
  return response.data;
}
