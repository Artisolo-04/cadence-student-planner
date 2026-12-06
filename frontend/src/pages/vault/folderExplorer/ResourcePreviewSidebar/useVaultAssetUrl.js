import { useEffect, useState } from "react";
import { loadAsset } from "./resolveAssetUrl";

export default function useVaultAssetUrl(urlPath) {
  const [state, setState] = useState({ status: "loading", url: "" });

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    if (!urlPath) {
      setState({ status: "error", url: "" });
      return undefined;
    }

    if (/^https?:\/\//i.test(urlPath)) {
      setState({ status: "ready", url: urlPath });
      return undefined;
    }

    setState({ status: "loading", url: "" });
    loadAsset(urlPath, "blob")
      .then((blob) => {
        const nextUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        objectUrl = nextUrl;
        setState({ status: "ready", url: objectUrl });
      })
      .catch(() => {
        if (active) setState({ status: "error", url: "" });
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [urlPath]);

  return state;
}
