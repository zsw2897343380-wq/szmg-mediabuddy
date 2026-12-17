const OCTOP_GATEWAY_PATH = "/extensions/media-buddy/gateway";
const DEFAULT_CLIENT_ID = "e5cd7e4891bf95d1d19206ce24a7b32e";
const DEFAULT_PUBLIC_KEY =
  "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCnDuOHI8hPhJQPc0d3eI+9j4GALP4+GOCkewkRquwaPOkHkCmr7Zcx8NTHIoaE8LChqhE3lkUKk9xyTTiGfskgpn4uPZXiPMKD/GphtMl5mIr1yxw6r+d2rHs2mYRT4rKWXecsJFTA1uXxCvs69lM44TMBWvJR5qfhXPnMj3yXSQIDAQAB";
function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

export const env = Object.freeze({
  apiBaseUrl: stripTrailingSlashes(
    import.meta.env.VITE_API_BASE_URL ||
      (import.meta.env.DEV ? "/ns-api" : OCTOP_GATEWAY_PATH),
  ),
  clientId: import.meta.env.VITE_CLIENT_ID || DEFAULT_CLIENT_ID,
  publicKey: (import.meta.env.VITE_PUBLIC_KEY || DEFAULT_PUBLIC_KEY).trim(),
  useLocalDemo: !import.meta.env.DEV && !import.meta.env.VITE_API_BASE_URL,
  isDev: import.meta.env.DEV,
});
