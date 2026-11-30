/** Match the public IDs used for administrator-published web menus. */
export function isWebMenuKey(key: string): boolean {
  return /^web_[a-z0-9]{8,32}$/.test(key);
}

/** Only absolute web URLs may reach an iframe or external navigation. */
export function safeWebMenuUrl(value: string | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (
    !/^https?:\/\//i.test(text) ||
    /[\s\\]/.test(text) ||
    Array.from(text).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    return null;
  try {
    const url = new URL(text);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}
