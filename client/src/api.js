// api.js

export async function apiFetch(input, init = {}) {
  let url = input;
  const baseUrl = import.meta.env.DEV
    ? ''
    : (import.meta.env.VITE_API_BASE_URL || '');
  if (typeof input === 'string' && input.startsWith('/api')) {
    url = baseUrl.replace(/\/$/, '') + input;
  }
  const headers = new Headers(init.headers);
  if (!['GET', 'HEAD', 'OPTIONS'].includes((init.method || 'GET').toUpperCase())) {
    headers.set('X-Malabis-Request', '1');
  }
  const response = await fetch(url, { ...init, headers, credentials: 'include' });
  if (response.status === 401) window.dispatchEvent(new Event('malabis:unauthenticated'));
  return response;
} 

export async function logoutSession() {
  const response = await apiFetch('/api/auth/logout', { method: 'POST' });
  if (!response.ok && response.status !== 401) {
    throw new Error('Logout did not complete. Please try again.');
  }
}
