// Safe wrapper around localStorage. Pure module: the backend is injected, so Node tests can
// pass a fake. Every access is wrapped in try/catch: private windows, blocked site data or a
// full quota must never break an attempt. On failure the value is kept in memory and
// `persistent` becomes false, so the UI can warn that a reload will lose progress.

export const PREFIX = 'ct:v1:';

/**
 * @param {Storage | null | undefined} backend  usually window.localStorage (may throw on access)
 */
export function createStore(backend) {
  const memory = new Map();
  let persistent = true;

  function fail() {
    persistent = false;
  }

  return {
    get persistent() {
      return persistent;
    },
    getJSON(key, fallback = null) {
      const full = PREFIX + key;
      if (memory.has(full)) return structuredClone(memory.get(full));
      try {
        if (!backend) throw new Error('no storage');
        const raw = backend.getItem(full);
        if (raw === null) return fallback;
        return JSON.parse(raw);
      } catch {
        fail();
        return fallback;
      }
    },
    setJSON(key, value) {
      const full = PREFIX + key;
      try {
        if (!backend) throw new Error('no storage');
        backend.setItem(full, JSON.stringify(value));
        memory.delete(full);
        return true;
      } catch {
        fail();
        memory.set(full, structuredClone(value));
        return false;
      }
    },
    remove(key) {
      const full = PREFIX + key;
      memory.delete(full);
      try {
        if (backend) backend.removeItem(full);
      } catch {
        fail();
      }
    },
  };
}

/** Returns window.localStorage or null when merely touching it throws (some privacy modes). */
export function browserBackend() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
