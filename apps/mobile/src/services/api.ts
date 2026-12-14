import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { ApiResponse, HealthCheckData, PublicWarrantyLookup } from '@batterypro/shared';

function extractHostname(rawUri?: string | null): string | null {
  if (!rawUri) return null;
  const cleaned = rawUri
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .split('/')[0]
    ?.split(':')[0]
    ?.trim();
  if (!cleaned || cleaned.endsWith('.exp.direct') || cleaned.endsWith('.expo.dev')) {
    return null;
  }
  return cleaned;
}

function isLoopbackOrPrivateHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)
  );
}

function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/$/, '') || '';
  const envHost = extractHostname(envUrl);
  const envIsLocalDev = !envUrl || !envHost || isLoopbackOrPrivateHost(envHost);

  // Remote/production URL explicitly configured
  if (envUrl && !envIsLocalDev) {
    return envUrl;
  }

  // On Web (PC localhost or Phone browser via LAN IP), match the page hostname
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    const webHost = window.location.hostname;
    if (isLoopbackOrPrivateHost(webHost)) {
      const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
      return `${protocol}//${webHost}:4000`;
    }
  }

  // On Mobile (Expo Go / Dev Client), use the Metro bundler's live LAN IP
  if (Platform.OS !== 'web') {
    const manifest2Extra = (
      Constants.manifest2 as { extra?: { expoGo?: { debuggerHost?: string } } } | null
    )?.extra?.expoGo?.debuggerHost;
    const rawMetroUri =
      Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost ?? manifest2Extra;
    const metroHost = extractHostname(rawMetroUri);

    if (metroHost && metroHost !== 'localhost' && metroHost !== '127.0.0.1') {
      return `http://${metroHost}:4000`;
    }
  }

  if (envUrl && envHost && envHost !== 'localhost' && envHost !== '127.0.0.1') {
    return envUrl;
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000';
  }

  return envUrl || 'http://localhost:4000';
}

export const API_BASE_URL = resolveApiBaseUrl();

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

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Network error';
    throw new Error(
      `Cannot connect to API (${API_BASE_URL}). Ensure phone & PC are on the same Wi-Fi and backend is running. (${detail})`,
    );
  }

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
