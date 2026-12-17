export interface SessionInfo {
  authenticated: boolean;
  username?: string | null;
  expire_in?: number | null;
  base_url?: string;
  client_id?: string;
  auto_login_available?: boolean;
}
