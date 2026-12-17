/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_CLIENT_ID?: string;
  readonly VITE_PUBLIC_KEY?: string;
  readonly VITE_BASE_PATH?: string;
  readonly VITE_AUTO_LOGIN?: string;
  readonly VITE_AUTO_LOGIN_USERNAME?: string;
  readonly VITE_AUTO_LOGIN_PASSWORD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
