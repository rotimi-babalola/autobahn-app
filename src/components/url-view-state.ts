export function readUrlParam(name: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const params = new URLSearchParams(window.location.search);
    return params.get(name);
  } catch {
    return null;
  }
}

export function updateUrlParams(updates: Readonly<Record<string, string | null>>): void {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return;
  }

  try {
    const currentUrl = new URL(window.location.href);
    const before = currentUrl.toString();

    for (const [key, value] of Object.entries(updates)) {
      if (value === null) {
        currentUrl.searchParams.delete(key);
      } else {
        currentUrl.searchParams.set(key, value);
      }
    }

    const after = currentUrl.toString();
    if (after !== before) {
      window.history.replaceState(window.history.state, "", after);
    }
  } catch {
    // Ignore history API failures in restricted browser contexts.
  }
}
