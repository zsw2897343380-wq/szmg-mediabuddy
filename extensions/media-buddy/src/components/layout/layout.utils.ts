export function getUpstreamHost(baseUrl: string | undefined): string {
  if (!baseUrl) return "";
  try {
    return new URL(baseUrl, window.location.origin).host;
  } catch {
    return baseUrl;
  }
}
