// All auth/admin tokens live strictly in React/JS memory — never persisted to localStorage.
let memoryUserToken: string | null = null;
let memoryAdminToken: string | null = null;
let memoryGuestId: string | null = null;

export function setUserToken(token: string | null) {
  memoryUserToken = token;
}

export function getUserToken(): string | null {
  return memoryUserToken;
}

export function setAdminToken(token: string | null) {
  memoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export function setGuestIdHeader(guestId: string | null) {
  memoryGuestId = guestId;
}

export function getGuestIdHeader(): string | null {
  return memoryGuestId;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { useAdminAuth?: boolean } = {},
): Promise<T> {
  const { useAdminAuth = false, headers: customHeaders, ...rest } = options;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-Requested-With': 'POM-POM-GROUP',
    ...(customHeaders as Record<string, string> | undefined),
  };

  if (useAdminAuth) {
    if (memoryAdminToken) {
      headers.Authorization = `Bearer ${memoryAdminToken}`;
    }
  } else {
    if (memoryUserToken) {
      headers.Authorization = `Bearer ${memoryUserToken}`;
    }
    if (memoryGuestId) {
      headers['x-guest-id'] = memoryGuestId;
    }
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new ApiError('Server unavailable. Please check your connection and try again.', 0);
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};

  if (!res.ok) {
    if (data && typeof data.error === 'string' && data.error.trim()) {
      throw new ApiError(data.error, res.status);
    }
    if (res.status === 405) {
      throw new ApiError(
        'HTTP 405 — Method not allowed. Ensure the backend API server is running and accepts POST requests for this endpoint.',
        405,
      );
    }
    if (res.status >= 500) {
      throw new ApiError('Server unavailable. Please try again shortly.', res.status);
    }
    throw new ApiError(`Authentication failed (${res.status}).`, res.status);
  }
  return data as T;
}
