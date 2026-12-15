export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Structured HTTP error raised by `HttpClient` on non-2xx API responses. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Focused REST/JSON transport client with injectable `fetch` for deterministic offline testing.
 */
export class HttpClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchFn;

  constructor(baseUrl = '/api/v1', fetchImpl: FetchFn = (...args) => fetch(...args)) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.request<T>('GET', path, undefined, signal);
  }

  post<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    return this.request<T>('POST', path, body, signal);
  }

  patch<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    return this.request<T>('PATCH', path, body, signal);
  }

  delete(path: string, signal?: AbortSignal): Promise<void> {
    return this.request<void>('DELETE', path, undefined, signal);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    const init: RequestInit = { method, headers, signal };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${normalizedPath}`, init);

    if (!response.ok) {
      throw await this.parseError(response);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  private async parseError(response: Response): Promise<ApiError> {
    let message = response.statusText || `HTTP ${response.status}`;
    let code: string | undefined;
    try {
      const data = (await response.json()) as {
        detail?: unknown;
        message?: unknown;
        code?: unknown;
      };
      if (typeof data.detail === 'string' && data.detail.trim()) {
        message = data.detail;
      } else if (typeof data.message === 'string' && data.message.trim()) {
        message = data.message;
      }
      if (typeof data.code === 'string') {
        code = data.code;
      }
    } catch {
      // Fall back to HTTP status text when error body is not JSON.
    }
    return new ApiError(response.status, message, code);
  }
}
