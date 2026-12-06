export type BirEnvMode = 'test' | 'live';

const ENV_STORAGE_KEY = 'bir_env_mode';

function readInitialEnvMode(): BirEnvMode {
  if (typeof window === 'undefined') return 'test';
  try {
    const saved = window.localStorage.getItem(ENV_STORAGE_KEY);
    return saved === 'live' ? 'live' : 'test';
  } catch {
    return 'test';
  }
}

let currentEnvMode: BirEnvMode = readInitialEnvMode();
const tokensByMode: Record<BirEnvMode, string | null> = {
  test: null,
  live: null,
};

export function getEnvMode(): BirEnvMode {
  return currentEnvMode;
}

export function setEnvMode(mode: BirEnvMode): void {
  currentEnvMode = mode === 'live' ? 'live' : 'test';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ENV_STORAGE_KEY, currentEnvMode);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('bir-env-changed', { detail: { mode: currentEnvMode } }));
  }
}

export function setAuthToken(token: string | null, mode: BirEnvMode = currentEnvMode): void {
  tokensByMode[mode] = token;
}

export function getAuthToken(mode: BirEnvMode = currentEnvMode): string | null {
  return tokensByMode[mode];
}

export function buildEventsUrl(ticket?: string): string {
  const params = new URLSearchParams();
  if (ticket) params.set('ticket', ticket);
  params.set('env', currentEnvMode);
  return `/api/events?${params.toString()}`;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    rawBody?: string;
    contentType?: string;
    omitRequestedWith?: boolean;
    omitAuthHeader?: boolean;
    envOverride?: BirEnvMode;
  } = {}
): Promise<T> {
  const activeMode = options.envOverride || currentEnvMode;
  const headers: Record<string, string> = {
    'X-BIR-Environment': activeMode,
  };
  if (!options.omitRequestedWith) {
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }
  const hasPayload = options.rawBody !== undefined || options.body !== undefined;
  if (hasPayload) {
    headers['Content-Type'] = options.contentType || 'application/json';
  }
  const activeToken = tokensByMode[activeMode];
  if (activeToken && !options.omitAuthHeader) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.rawBody !== undefined ? options.rawBody : options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const rawText = await res.text().catch(() => '');
  const contentType = res.headers.get('content-type') || '';
  let data: Partial<T> & {
    error?: string;
    requiresAdminPasscode?: boolean;
    requiresMfa?: boolean;
    locked?: boolean;
    supportsIdentityVerificationReset?: boolean;
    diagnosticCode?: string;
    secretConfigured?: boolean;
    passcodeReceived?: boolean;
    matchesServerSecret?: boolean;
    serverStartedAt?: string;
  } = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      // non-JSON response (e.g., upstream preview/Cloud Run proxy 403 page)
    }
  }
  if (!res.ok) {
    const cleanSnippet = rawText
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
    if (res.status === 403 && !data.error) {
      const hint = contentType.includes('text/html') || !rawText
        ? `Upstream proxy returned 403 (${contentType || 'empty'})${cleanSnippet ? `: "${cleanSnippet}"` : ''}`
        : `Access forbidden (403) (${contentType || 'non-JSON'})${cleanSnippet ? `: "${cleanSnippet}"` : ''}`;
      const proxyErr = new Error(hint) as Error & {
        isProxyForbiddenError?: boolean;
        status?: number;
        contentType?: string;
        snippet?: string;
      };
      proxyErr.isProxyForbiddenError = true;
      proxyErr.status = res.status;
      proxyErr.contentType = contentType;
      proxyErr.snippet = cleanSnippet;
      throw proxyErr;
    }
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      contentType?: string;
      snippet?: string;
      requiresAdminPasscode?: boolean;
      requiresMfa?: boolean;
      locked?: boolean;
      supportsIdentityVerificationReset?: boolean;
      diagnosticCode?: string;
      secretConfigured?: boolean;
      passcodeReceived?: boolean;
      matchesServerSecret?: boolean;
      serverStartedAt?: string;
      isProxyForbiddenError?: boolean;
    };
    err.status = res.status;
    err.contentType = contentType;
    err.snippet = cleanSnippet;
    if (data.requiresAdminPasscode) err.requiresAdminPasscode = true;
    if (data.requiresMfa) err.requiresMfa = true;
    if (data.locked) err.locked = true;
    if (data.supportsIdentityVerificationReset) err.supportsIdentityVerificationReset = true;
    if (data.diagnosticCode) err.diagnosticCode = data.diagnosticCode;
    if (typeof data.secretConfigured === 'boolean') err.secretConfigured = data.secretConfigured;
    if (typeof data.passcodeReceived === 'boolean') err.passcodeReceived = data.passcodeReceived;
    if (typeof data.matchesServerSecret === 'boolean') err.matchesServerSecret = data.matchesServerSecret;
    if (data.serverStartedAt) err.serverStartedAt = data.serverStartedAt;
    throw err;
  }
  return data as T;
}

export type UploadPurpose = 'general' | 'kyc' | 'booking' | 'avatar' | 'machine' | 'product' | 'resale';

export async function uploadFileAsBase64(file: File, purpose: UploadPurpose = 'general'): Promise<string> {
  const isVideo = file.type === 'video/mp4' || file.type === 'video/webm';
  const maxBytes = isVideo ? 12 * 1024 * 1024 : 3 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(isVideo ? 'Repair video must be smaller than 12 MB.' : 'File must be smaller than 3 MB.');
  }
  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
  const res = await apiRequest<{ url: string }>('/api/uploads', {
    method: 'POST',
    body: {
      filename: file.name,
      mimeType: file.type,
      base64Data,
      purpose,
    },
  });
  return res.url;
}

export async function fetchProtectedFileObjectUrl(fileUrl: string): Promise<{ objectUrl: string; mimeType: string }> {
  const headers: Record<string, string> = {
    'X-BIR-Environment': currentEnvMode,
  };
  const activeToken = tokensByMode[currentEnvMode];
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }
  const res = await fetch(fileUrl, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    let msg = `Unable to load protected file (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) msg = errJson.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  return {
    objectUrl: URL.createObjectURL(blob),
    mimeType: blob.type || res.headers.get('content-type') || 'application/octet-stream',
  };
}
