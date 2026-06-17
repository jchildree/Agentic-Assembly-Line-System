import { normalizeLoaderId, DEFAULT_LOADER_ID } from './loaderRegistry';

const LOADER_STORAGE_KEY = 'aal.loaderId';

export function loadLoaderId() {
  try {
    return normalizeLoaderId(localStorage.getItem(LOADER_STORAGE_KEY));
  } catch {
    return DEFAULT_LOADER_ID;
  }
}

export function saveLoaderId(id) {
  localStorage.setItem(LOADER_STORAGE_KEY, normalizeLoaderId(id));
}
