import { ApiErrorSchema } from "@brain/shared";
import type { z } from "zod";

import { SIGN_IN_CODES, signInAgain } from "./session.ts";

export interface ApiClient {
  get<T>(path: string, schema: z.ZodType<T>, query?: Record<string, string>): Promise<T>;
  post<T>(path: string, body: z.input<z.ZodUnknown>, schema: z.ZodType<T>): Promise<T>;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ApiRequestError";
  }
}

export function createApiClient(options: {
  fetch?: typeof fetch;
  isPrivate: () => boolean;
  /** Called when the server says the session is gone; defaults to a full sign-in redirect. */
  onSignInNeeded?: () => void;
}): ApiClient {
  const requestFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    query?: Record<string, string>,
    init?: RequestInit,
  ): Promise<T> {
    const url = new URL(
      path.startsWith("/api/") ? path : `/api/${path.replace(/^\//, "")}`,
      "http://local",
    );

    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }

    url.searchParams.delete("private");

    if (options.isPrivate()) {
      url.searchParams.set("private", "1");
    }

    const response = await requestFetch(`${url.pathname}${url.search}`, init);

    if (!response.ok) {
      const error = ApiErrorSchema.safeParse(await response.json().catch(() => null));

      // The session ended (AUTH_MODE=oidc): sign in again and come back to this page.
      if (response.status === 401 && error.success && SIGN_IN_CODES.has(error.data.error.code))
        (options.onSignInNeeded ?? signInAgain)();

      throw new ApiRequestError(
        response.status,
        error.success ? error.data.error.code : "http_error",
        error.success ? error.data.error.message : response.statusText || "Request failed",
      );
    }

    const parsed = schema.safeParse(await response.json());

    if (!parsed.success)
      throw new ApiRequestError(502, "invalid_response", "The server returned an invalid response");

    return parsed.data;
  }

  return {
    get: (path, schema, query) => request(path, schema, query),
    post: (path, body, schema) =>
      request(path, schema, undefined, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
  };
}

export function itemApiPath(path: string): string {
  return `/api/items/${path.split("/").map(encodeURIComponent).join("/")}`;
}
