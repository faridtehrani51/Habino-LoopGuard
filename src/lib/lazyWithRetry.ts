import React, { lazy } from 'react';

/**
 * Robust wrapper around React.lazy that retries failed dynamic imports
 * (e.g. on dev server restarts, network blips, or deployment chunk updates).
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | any>,
  retries = 3,
  delayMs = 600
): React.LazyExoticComponent<T> {
  return lazy(() =>
    new Promise<{ default: T }>((resolve, reject) => {
      const attempt = (attemptNumber: number) => {
        factory()
          .then(module => {
            if (module && typeof module === 'object') {
              if (module.default) {
                resolve(module as { default: T });
              } else {
                const keys = Object.keys(module);
                const component = module[keys[0]] || module;
                resolve({ default: component as T });
              }
            } else {
              resolve(module);
            }
          })
          .catch(error => {
            if (attemptNumber < retries) {
              console.warn(
                `[LazyRetry] Dynamic chunk import failed (attempt ${attemptNumber}/${retries}), retrying in ${delayMs}ms...`,
                error
              );
              setTimeout(() => attempt(attemptNumber + 1), delayMs);
            } else {
              const errMsg = String(error?.message || error || '');
              const isChunkError =
                errMsg.includes('Failed to fetch dynamically imported module') ||
                errMsg.includes('Importing a module script failed') ||
                errMsg.includes('error loading dynamically imported module') ||
                errMsg.includes('ChunkLoadError') ||
                errMsg.includes('Loading chunk');
              if (typeof window !== 'undefined' && isChunkError) {
                const retryKey = 'habino_chunk_reload_lock';
                const lastRetry = sessionStorage.getItem(retryKey);
                if (!lastRetry || Date.now() - Number(lastRetry) > 15000) {
                  sessionStorage.setItem(retryKey, String(Date.now()));
                  window.location.reload();
                  return;
                }
              }
              reject(error);
            }
          });
      };

      attempt(1);
    })
  );
}
