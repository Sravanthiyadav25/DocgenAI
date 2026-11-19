import { useEffect, useState } from "react";
import { fetchMyLogo } from "../api/users";

const LOGO_UPDATED_EVENT = "documind:logo-updated";

/** Tells every mounted logo preview to re-fetch after an upload. */
export function notifyLogoUpdated(): void {
  window.dispatchEvent(new Event(LOGO_UPDATED_EVENT));
}

export function useUserLogo(logoPath: string | null | undefined): string | null {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setRevision((value) => value + 1);
    window.addEventListener(LOGO_UPDATED_EVENT, handleUpdate);
    return () => window.removeEventListener(LOGO_UPDATED_EVENT, handleUpdate);
  }, []);

  useEffect(() => {
    if (!logoPath) {
      setLogoUrl(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;

    fetchMyLogo()
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setLogoUrl(objectUrl);
      })
      .catch(() => {
        if (active) setLogoUrl(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [logoPath, revision]);

  return logoUrl;
}
