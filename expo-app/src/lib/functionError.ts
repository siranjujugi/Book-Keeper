import { FunctionsHttpError } from '@supabase/supabase-js';

export function functionErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof FunctionsHttpError)) return fallback;
  switch (error.context?.status) {
    case 401: return 'Your session expired. Sign in again to continue.';
    case 403: return 'This service is only available to the library owner.';
    case 413: return 'The request was too large. Try a shorter input.';
    case 429: return 'Daily limit reached. Try again after midnight UTC.';
    case 503: return 'The service is temporarily unavailable. Try again later.';
    default: return fallback;
  }
}
