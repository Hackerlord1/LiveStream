import { IPTV_API_URL } from "./iptv-client";

/**
 * A poster or backdrop URL the browser can load on the HTTPS site. Many of the provider's
 * images are plain HTTP, which browsers block there, so those go through the stream server's
 * /api/img proxy; HTTPS images (most TMDB ones) load directly.
 */
export function imageSrc(url?: string | null): string | undefined {
  const src = url?.trim();
  if (!src) return undefined;
  if (src.startsWith("http://")) return `${IPTV_API_URL}/api/img?u=${encodeURIComponent(src)}`;
  return src;
}
