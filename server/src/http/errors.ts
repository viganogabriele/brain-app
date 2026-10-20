import type { ApiError, ApiErrorCode } from "@brain/shared";

export function apiError(code: ApiErrorCode, message: string): ApiError {
  return { error: { code, message } };
}
