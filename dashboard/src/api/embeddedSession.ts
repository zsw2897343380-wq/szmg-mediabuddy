import { routerBasename } from "../utils/publicUrl";

// The app WebView must never inherit a browser administrator's session.
// Keep its Octop credential in memory; native identity is checked on each send.
let token = "";
let generation = 0;
let activeAgent: string | null = null;
export function getEmbeddedAgent(): string | null {
  return activeAgent;
}
export function setEmbeddedAgent(value: string | null): void {
  activeAgent = value;
}
export function isDyxzEmbedded(): boolean {
  const path = window.location.pathname.replace(/\/$/, "");
  const base = embeddedBasename();
  return path === base || path.startsWith(`${base}/`);
}
export function embeddedBasename(): string {
  return `${routerBasename() || ""}/embed/dyxz`;
}
export function getEmbeddedToken(): string {
  return token;
}
export function getEmbeddedGeneration(): number {
  return generation;
}
export function setEmbeddedToken(value: string, renewal = false): void {
  if (!renewal) {
    generation += 1;
    activeAgent = null;
  }
  token = value;
}
