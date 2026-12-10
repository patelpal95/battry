import type { ApiResponse, HealthCheckData, PublicWarrantyLookup } from '@batterypro/shared';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  token?: string | null;
  body?: unknown;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || payload.message || `Request failed (${response.status})`);
  }

  return payload.data as T;
}

export async function fetchApiHealth(): Promise<ApiResponse<HealthCheckData>> {
  const response = await fetch(`${API_BASE_URL}/api/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return (await response.json()) as ApiResponse<HealthCheckData>;
}

export function fetchPublicWarranty(code: string): Promise<PublicWarrantyLookup> {
  return apiRequest<PublicWarrantyLookup>(
    `/api/public/warranty/${encodeURIComponent(code.trim())}`,
  );
}
