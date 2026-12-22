import { createHash } from "node:crypto";

import * as client from "openid-client";
import { z } from "zod";

import type { OidcConfig } from "../config.ts";
import type { SessionUser } from "./sessions.ts";

/** The provider could not be reached or answered with an invalid discovery document. */
export class ProviderUnavailableError extends Error {
  override readonly name = "ProviderUnavailableError";
}

/** The authorization response or the ID token did not pass validation (state, nonce, signature, iss, aud, exp…). */
export class SignInRejectedError extends Error {
  override readonly name = "SignInRejectedError";
}

const ClaimsSchema = z.object({
  sub: z.string().min(1),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
  given_name: z.string().optional(),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
  picture: z.string().optional(),
  groups: z.array(z.string()).optional(),
});

export type IdentityClaims = z.infer<typeof ClaimsSchema>;

export interface SignInResult {
  claims: IdentityClaims;
  idToken: string | null;
}

export interface OidcProvider {
  /** Where to send the browser to sign in, with PKCE (S256), state and nonce. */
  authorizationUrl(input: { state: string; nonce: string; codeVerifier: string }): Promise<URL>;
  /** Exchanges the code in the callback URL; validates state, nonce and the ID token. */
  signIn(input: {
    callbackUrl: URL;
    state: string;
    nonce: string;
    codeVerifier: string;
  }): Promise<SignInResult>;
  /** The provider's end_session URL, or null when it has none. */
  endSessionUrl(idToken: string | null, postLogoutRedirect: URL): Promise<URL | null>;
}

export interface ProviderOptions {
  /** Test-only: the in-process fake provider speaks plain HTTP. No environment variable reaches this. */
  allowHttp?: boolean;
}

const DISCOVERY_RETRY_MS = 30_000;

export function createOidcProvider(
  config: OidcConfig,
  options: ProviderOptions = {},
): OidcProvider {
  let configuration: Promise<client.Configuration> | null = null;
  let failedAt = 0;
  const redirectUri = new URL("/auth/callback", config.publicUrl).href;

  async function discover(): Promise<client.Configuration> {
    if (configuration === null || (failedAt > 0 && Date.now() - failedAt > DISCOVERY_RETRY_MS)) {
      failedAt = 0;
      configuration = client
        .discovery(
          config.issuer,
          config.clientId,
          { client_secret: config.clientSecret, redirect_uris: [redirectUri] },
          client.ClientSecretBasic(config.clientSecret),
          {
            timeout: 10,
            execute: [
              // Verify every ID token's signature against the provider's JWKS (cached, refetched when
              // a new key id appears), not only the TLS channel it arrived on.
              client.enableNonRepudiationChecks,
              ...(options.allowHttp ? [client.allowInsecureRequests] : []),
            ],
          },
        )
        .catch((error: Error) => {
          failedAt = Date.now();
          throw new ProviderUnavailableError(`OIDC discovery failed: ${error.message}`);
        });
    }

    return configuration;
  }

  return {
    async authorizationUrl({ state, nonce, codeVerifier }) {
      const current = await discover();

      return client.buildAuthorizationUrl(current, {
        redirect_uri: redirectUri,
        scope: config.scopes,
        response_type: "code",
        state,
        nonce,
        code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: "S256",
      });
    },

    async signIn({ callbackUrl, state, nonce, codeVerifier }) {
      const current = await discover();
      let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;

      try {
        tokens = await client.authorizationCodeGrant(current, callbackUrl, {
          expectedState: state,
          expectedNonce: nonce,
          pkceCodeVerifier: codeVerifier,
          idTokenExpected: true,
        });
      } catch (error) {
        if (
          error instanceof client.ClientError ||
          error instanceof client.AuthorizationResponseError
        )
          throw new SignInRejectedError(error.message);

        if (error instanceof client.ResponseBodyError)
          throw new SignInRejectedError(`${error.error}: ${error.error_description ?? ""}`);
        throw new ProviderUnavailableError(
          error instanceof Error ? error.message : "Token request failed",
        );
      }

      const claims = ClaimsSchema.safeParse(tokens.claims());

      if (!claims.success) throw new SignInRejectedError("The ID token has no usable subject");

      return { claims: claims.data, idToken: tokens.id_token ?? null };
    },

    async endSessionUrl(idToken, postLogoutRedirect) {
      try {
        const current = await discover();

        if (!current.serverMetadata().end_session_endpoint) return null;

        const parameters = new URLSearchParams({
          post_logout_redirect_uri: postLogoutRedirect.href,
          client_id: config.clientId,
        });

        if (idToken) parameters.set("id_token_hint", idToken);

        return client.buildEndSessionUrl(current, parameters);
      } catch {
        return null;
      }
    },
  };
}

/** Signing in to the provider is not enough: the subject, a verified email or a group must be listed. */
export function isAllowed(config: OidcConfig, claims: IdentityClaims): boolean {
  if (config.allowedSubjects.includes(claims.sub)) return true;

  if (
    claims.email !== undefined &&
    claims.email_verified === true &&
    config.allowedEmails.includes(claims.email.toLowerCase())
  )
    return true;

  return (claims.groups ?? []).some((group) => config.allowedGroups.includes(group));
}

/** Identifies the rules for who may enter; it changes with the provider, the client or an allowlist. */
export function accessPolicy(config: OidcConfig): string {
  const rules = [
    config.issuer.href,
    config.clientId,
    config.allowedSubjects.toSorted(),
    config.allowedEmails.toSorted(),
    config.allowedGroups.toSorted(),
  ];

  return createHash("sha256").update(JSON.stringify(rules)).digest("base64url");
}

/** The avatar is kept only when the provider itself serves it: the CSP allows images from there alone. */
export function userFromClaims(claims: IdentityClaims, issuer: URL): SessionUser {
  let picture: string | null = null;

  try {
    if (claims.picture && new URL(claims.picture).origin === issuer.origin)
      picture = claims.picture;
  } catch {
    picture = null;
  }

  return {
    sub: claims.sub,
    name: claims.name ?? claims.preferred_username ?? claims.given_name ?? null,
    email: claims.email ?? null,
    picture,
  };
}
