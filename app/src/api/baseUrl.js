export function assertApiBaseUrl(value) {
  if (typeof value !== 'string' || value.length === 0) throw new Error('apiBaseUrl is required');
  let u;
  try { u = new URL(value); } catch { throw new Error('apiBaseUrl is not a valid URL'); }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new Error('apiBaseUrl must use https');
  }
  return value.replace(/\/+$/, '');
}
