/**
 * Cross-browser WebExtension API adapter for Chromium (MV3) and Firefox (MV2/MV3).
 * Falls back cleanly to localStorage when opened outside an extension context.
 */

const FALLBACK_PREFIX = 'sprout_newtab:';

function getApi() {
  if (typeof globalThis.browser !== 'undefined' && globalThis.browser?.runtime) {
    return { api: globalThis.browser, promiseNative: true };
  }
  if (typeof globalThis.chrome !== 'undefined' && globalThis.chrome?.runtime) {
    return { api: globalThis.chrome, promiseNative: false };
  }
  return { api: null, promiseNative: false };
}

/**
 * Call a WebExtension API method that may return a Promise (Firefox / Chrome MV3)
 * or accept a trailing callback (legacy Chrome / MV2).
 */
function callExt(namespace, method, ...args) {
  const { api, promiseNative } = getApi();
  const target = api?.[namespace];
  if (!target || typeof target[method] !== 'function') {
    return Promise.reject(new Error(`Extension API ${namespace}.${method} unavailable`));
  }

  if (promiseNative) {
    return target[method](...args);
  }

  return new Promise((resolve, reject) => {
    try {
      const maybePromise = target[method](...args, (result) => {
        const err = api.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || String(err)));
        } else {
          resolve(result);
        }
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function storageGet(keys) {
  const { api } = getApi();
  if (api?.storage?.local) {
    try {
      return await callExt('storage', 'local' in api.storage ? 'local' : 'local', keys);
    } catch {
      // Fallback below if storage.local wrapper shape differs
    }
    try {
      const { promiseNative } = getApi();
      if (promiseNative) {
        return await api.storage.local.get(keys);
      }
      return await new Promise((resolve, reject) => {
        const res = api.storage.local.get(keys, (data) => {
          if (api.runtime?.lastError) reject(new Error(api.runtime.lastError.message));
          else resolve(data);
        });
        if (res && typeof res.then === 'function') res.then(resolve, reject);
      });
    } catch {
      // Fall through to localStorage
    }
  }

  const out = {};
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    try {
      const raw = globalThis.localStorage?.getItem(FALLBACK_PREFIX + key);
      if (raw !== null && raw !== undefined) {
        out[key] = JSON.parse(raw);
      }
    } catch {
      // Ignore parse/storage errors
    }
  }
  return out;
}

export async function storageSet(items) {
  const { api, promiseNative } = getApi();
  if (api?.storage?.local) {
    try {
      if (promiseNative) {
        await api.storage.local.set(items);
        return;
      }
      await new Promise((resolve, reject) => {
        const res = api.storage.local.set(items, () => {
          if (api.runtime?.lastError) reject(new Error(api.runtime.lastError.message));
          else resolve();
        });
        if (res && typeof res.then === 'function') res.then(resolve, reject);
      });
      return;
    } catch {
      // Fall through to localStorage
    }
  }

  for (const [key, val] of Object.entries(items)) {
    try {
      globalThis.localStorage?.setItem(FALLBACK_PREFIX + key, JSON.stringify(val));
    } catch {
      // Ignore quota errors
    }
  }
}

export function hasBookmarksApi() {
  const { api } = getApi();
  return Boolean(api?.bookmarks?.getTree);
}

export function onBookmarksChanged(listener) {
  const { api } = getApi();
  const bm = api?.bookmarks;
  if (!bm) return;
  for (const ev of ['onCreated', 'onRemoved', 'onChanged', 'onMoved']) {
    bm[ev]?.addListener?.(listener);
  }
}

export async function getBookmarksTree() {
  const { api, promiseNative } = getApi();
  if (!api?.bookmarks?.getTree) {
    return null;
  }
  if (promiseNative) {
    return api.bookmarks.getTree();
  }
  return new Promise((resolve, reject) => {
    const res = api.bookmarks.getTree((tree) => {
      if (api.runtime?.lastError) reject(new Error(api.runtime.lastError.message));
      else resolve(tree);
    });
    if (res && typeof res.then === 'function') res.then(resolve, reject);
  });
}

export function sanitizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export async function navigateToUrl(rawUrl, inNewTab = false) {
  const url = sanitizeUrl(rawUrl);
  if (!url) return;

  const { api, promiseNative } = getApi();
  const isSpecialScheme = /^(chrome|about|moz-extension|chrome-extension|edge|file):/i.test(url);

  if (api?.tabs && (inNewTab || isSpecialScheme)) {
    try {
      if (inNewTab) {
        if (promiseNative) await api.tabs.create({ url });
        else api.tabs.create({ url });
      } else {
        if (promiseNative) await api.tabs.update({ url });
        else api.tabs.update({ url });
      }
      return;
    } catch {
      // Fall back to window navigation
    }
  }

  if (inNewTab) {
    globalThis.open(url, '_blank', 'noopener,noreferrer');
  } else {
    globalThis.location.assign(url);
  }
}
