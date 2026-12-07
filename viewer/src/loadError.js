/** @param {unknown} err */
export function formatLoadError(err) {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const e = /** @type {{ message?: string; type?: string; target?: { src?: string; responseURL?: string } }} */ (err);
    if (e.type === "error" && e.target) {
      const url = e.target.src ?? e.target.responseURL;
      if (url) return `Network or decode failed: ${url}`;
    }
    if (e.message) return e.message;
  }
  return String(err);
}