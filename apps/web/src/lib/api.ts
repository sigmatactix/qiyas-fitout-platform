import type { ApiEnvelope, ApiErrorEnvelope } from '@qiyas/shared';

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {};
  if (!isFormData && options.body) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.headers) {
    Object.assign(headers, options.headers as Record<string, string>);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const payload = (await res.json().catch(() => null)) as ApiEnvelope<T> | ApiErrorEnvelope | null;
  if (!res.ok || !payload || !payload.ok) {
    const errObj = payload && !payload.ok ? payload.error : null;
    throw new ApiError(
      errObj?.code ?? 'REQUEST_FAILED',
      errObj?.message ?? `Request failed with status ${res.status}.`,
      res.status,
      errObj?.details,
    );
  }
  return payload.data;
}
