export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

const DEFAULT_TIMEOUT_MS = 15000;
const inflightGets = new Map<string, Promise<unknown>>();
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token && token.trim() ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function clearAuthToken(): void {
  authToken = null;
}

export function getAuthHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

export async function apiRequest<T>(
  url: string,
  options?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const method = (options?.method || 'GET').toUpperCase();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // Deduplicate simultaneous identical GET requests to prevent duplicate API calls
  if (method === 'GET' && !options?.signal) {
    const existing = inflightGets.get(url);
    if (existing) return existing as Promise<T>;
  }

  const run = async (): Promise<T> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...options,
        signal: options?.signal ?? controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          ...(options?.headers || {}),
        },
      });

      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { error: text };
      }

      if (!res.ok) {
        throw new ApiError(
          String(json.error || `Request failed (${res.status})`),
          res.status,
          json
        );
      }
      return json as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError('Request timed out. Please try again.', 408, {});
      }
      throw new ApiError(
        err instanceof Error ? err.message : 'Unable to connect to server.',
        0,
        {}
      );
    } finally {
      window.clearTimeout(timer);
    }
  };

  if (method === 'GET' && !options?.signal) {
    const promise = run().finally(() => {
      inflightGets.delete(url);
    });
    inflightGets.set(url, promise);
    return promise;
  }

  return run();
}
