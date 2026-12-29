export * from './rbac.js';
export * from './connectors.js';
export * from './benchmarks.js';
export * from './calculations.js';
export * from './commercial.js';
export * from './drawings.js';
export * from './schemas.js';
export * from './format.js';

export interface ApiEnvelope<T> {
  ok: true;
  data: T;
  meta?: {
    total?: number;
    requestId?: string;
  };
}

export interface ApiErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
