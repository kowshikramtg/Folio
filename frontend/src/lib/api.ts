export const token = {
  get: () => localStorage.getItem('folio.token'),
  set: (t: string | null) => (t ? localStorage.setItem('folio.token', t) : localStorage.removeItem('folio.token')),
};

async function raw(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token.get()) headers.set('Authorization', `Bearer ${token.get()}`);
  let res: Response;
  try {
    res = await fetch('/api' + path, { ...init, headers });
  } catch {
    throw new Error('Folio cannot reach its server. Is the backend running?');
  }
  if (!res.ok) {
    if (res.status === 401 && token.get()) {
      token.set(null);
      location.href = '/';
    }
    const body = await res.json().catch(() => null);
    const d = body?.detail;
    throw new Error(typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join('; ') : `Request failed (${res.status})`);
  }
  return res;
}

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await raw(path, {
    method,
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    headers: body === undefined || form ? undefined : { 'Content-Type': 'application/json' },
  });
  return res.status === 204 ? (undefined as T) : res.json();
}

export const blob = async (path: string) => (await raw(path)).blob();
