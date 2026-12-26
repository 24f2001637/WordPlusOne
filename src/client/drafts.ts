// Only the defending seat receives the key. Keep the ciphertext in this browser.
const prefix = "wp1-answer:";
const pending = new Map<string, symbol>();
function keyFor(hex: string) {
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(hex.match(/../g)!, (s) => parseInt(s, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export function pruneAnswers(seat: string, current?: string) {
  try {
    for (const key of new Set([
      ...Object.keys(localStorage),
      ...pending.keys(),
    ])) {
      if (!key.startsWith(prefix)) continue;
      const stale =
        key.startsWith(prefix + seat + "/") && key !== prefix + current;
      if (
        stale ||
        Number(JSON.parse(localStorage.getItem(key) || "{}").expires) <=
          Date.now()
      ) {
        pending.delete(key);
        localStorage.removeItem(key);
      }
    }
  } catch {
    /* Tab-only drafts still work if persistent storage is unavailable. */
  }
}
export async function saveAnswer(id: string, secret: string, text: string) {
  const key = prefix + id,
    version = Symbol();
  pending.set(key, version);
  try {
    if (!text) {
      localStorage.removeItem(key);
      return;
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder();
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: bytes.encode(id) },
      await keyFor(secret),
      bytes.encode(text),
    );
    if (pending.get(key) === version)
      localStorage.setItem(
        key,
        JSON.stringify({
          expires: Date.now() + 3600000,
          iv: [...iv],
          data: [...new Uint8Array(data)],
        }),
      );
  } finally {
    if (pending.get(key) === version) pending.delete(key);
  }
}
export async function readAnswer(id: string, secret: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(prefix + id) || "null");
    if (!saved || saved.expires <= Date.now()) return "";
    const data = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(saved.iv),
        additionalData: new TextEncoder().encode(id),
      },
      await keyFor(secret),
      new Uint8Array(saved.data),
    );
    return new TextDecoder().decode(data);
  } catch {
    return "";
  }
}
