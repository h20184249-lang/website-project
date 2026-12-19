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

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { useAdminAuth?: boolean } = {},
): Promise<T> {
  const { useAdminAuth = false, headers: customHeaders, ...rest } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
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

  const res = await fetch(path, {
    ...rest,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}
