import type { ErrorResponse } from '@mc360/contracts';

export const errorBody = (code: string, message: string, requestId: string): ErrorResponse => ({
  error: { code, message, requestId },
});
