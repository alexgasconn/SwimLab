const key = 'garmin-lab-api-key';

export function sharedGarminKey() {
  try { return localStorage.getItem(key) ?? ''; }
  catch { return ''; }
}

export function saveSharedGarminKey(value, remember) {
  const normalized = value.trim();
  if (remember && normalized) {
    localStorage.setItem(key, normalized);
    return normalized;
  }
  localStorage.removeItem(key);
  return normalized;
}
