const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessTokenRef: string | null = null;
let onTokenRefreshed: ((token: string) => void) | null = null;
let onUnauthorized: (() => void) | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setApiAuthHandlers(handlers: {
  getToken: () => string | null;
  onRefresh: (token: string) => void;
  onLogout: () => void;
}) {
  accessTokenRef = handlers.getToken();
  onTokenRefreshed = handlers.onRefresh;
  onUnauthorized = handlers.onLogout;
}

export function setAccessToken(token: string | null) {
  accessTokenRef = token;
}

async function attemptRefresh(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = await res.json();
        const nextToken = json?.data?.accessToken as string | undefined;
        if (nextToken) {
          accessTokenRef = nextToken;
          onTokenRefreshed?.(nextToken);
          return nextToken;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<T> {
  const { skipAuthRefresh, headers, ...rest } = options;

  const buildHeaders = (token: string | null) => {
    const h = new Headers(headers);
    if (!h.has('Content-Type') && rest.body) {
      h.set('Content-Type', 'application/json');
    }
    if (token) {
      h.set('Authorization', `Bearer ${token}`);
    }
    return h;
  };

  let response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    credentials: 'include',
    headers: buildHeaders(accessTokenRef),
  });

  if (response.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/login')) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      response = await fetch(`${API_BASE}${path}`, {
        ...rest,
        credentials: 'include',
        headers: buildHeaders(refreshed),
      });
    } else {
      onUnauthorized?.();
    }
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const err = payload?.error;
    throw new ApiError(
      response.status,
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed with status ${response.status}`,
      err?.details,
    );
  }

  return payload as T;
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}
