/**
 * The few pages shown outside the app (before a session exists): self-contained HTML in the Cortex look,
 * styled by one inline stylesheet that the CSP allows through a per-response nonce.
 */

export type AuthPageKind =
  | "denied"
  | "unavailable"
  | "expired"
  | "signed-out"
  | "failed"
  | "limited";

interface PageCopy {
  status: 200 | 400 | 401 | 403 | 429 | 503;
  eyebrow: string;
  title: string;
  body: string;
  action: { label: string; href: string } | null;
}

export interface AuthPage {
  status: PageCopy["status"];
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Not the name in `.brain/theme.md`: that one comes from the vault, and anyone can open these pages. */
const NEUTRAL_NAME = "Brain";

function copyFor(kind: AuthPageKind, signIn: string): PageCopy {
  const pages: Record<AuthPageKind, PageCopy> = {
    denied: {
      status: 403,
      eyebrow: "Access denied",
      title: `This account cannot open ${NEUTRAL_NAME}`,
      body: "You signed in, but this account is not on the list of accounts allowed here. Sign out of the identity provider and try another account, or ask the owner to add you.",
      action: { label: "Try another account", href: signIn },
    },
    unavailable: {
      status: 503,
      eyebrow: "Sign-in unavailable",
      title: "The identity provider is not answering",
      body: "The sign-in service could not be reached. It may be restarting. Your notes are safe; try again in a moment.",
      action: { label: "Try again", href: signIn },
    },
    expired: {
      status: 401,
      eyebrow: "Session expired",
      title: "Sign in again to continue",
      body: "Your session ended after a period of inactivity or reached its maximum length. Nothing was lost: you will come back to the page you were on.",
      action: { label: "Sign in", href: signIn },
    },
    "signed-out": {
      status: 200,
      eyebrow: "Signed out",
      title: "See you soon",
      body: "Your session on this device has ended.",
      action: { label: "Sign in again", href: signIn },
    },
    failed: {
      status: 400,
      eyebrow: "Sign-in failed",
      title: "That sign-in could not be completed",
      body: "The answer from the identity provider did not match the request (it may have expired or been opened in another tab). Start again.",
      action: { label: "Start again", href: signIn },
    },
    limited: {
      status: 429,
      eyebrow: "Slow down",
      title: "Too many attempts",
      body: "Too many sign-in requests came from this address. Wait a minute and try again.",
      action: null,
    },
  };

  return pages[kind];
}

const ORB =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c9cff"/><stop offset=".5" stop-color="#c084fc"/><stop offset="1" stop-color="#5ee7f2"/></linearGradient></defs><circle cx="32" cy="32" r="30" fill="url(#g)"/></svg>',
  );

export function renderAuthPage(kind: AuthPageKind, nonce: string, signInHref: string): AuthPage {
  const copy = copyFor(kind, signInHref);

  const action = copy.action
    ? `<a class="button" href="${escapeHtml(copy.action.href)}">${escapeHtml(copy.action.label)}</a>`
    : "";

  return {
    status: copy.status,
    html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#05060a">
<title>${escapeHtml(copy.eyebrow)} · ${NEUTRAL_NAME}</title>
<link rel="icon" href="${ORB}">
<style nonce="${escapeHtml(nonce)}">
:root{color-scheme:dark;--fg:#eef0f6;--muted:#a9aec0;--accent:#7c9cff;--ink:#05060a}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:radial-gradient(60% 50% at 30% 20%,rgb(124 156 255/.18),transparent 70%),radial-gradient(50% 40% at 80% 80%,rgb(192 132 252/.12),transparent 70%),#05060a;color:var(--fg);font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(440px,100%);padding:36px 32px;border:1px solid rgb(255 255 255/.08);border-radius:24px;background:rgb(17 19 27/.72);backdrop-filter:blur(20px);box-shadow:0 30px 80px -20px rgb(0 0 0/.6)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:28px;font-weight:600;font-size:18px;letter-spacing:-.01em}
.brand img{width:32px;height:32px}
.eyebrow{margin:0 0 8px;font-size:11px;font-weight:500;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
h1{margin:0 0 12px;font-size:28px;line-height:1.15;font-weight:500;letter-spacing:-.02em}
p{margin:0;color:var(--muted)}
.button{display:inline-flex;align-items:center;min-height:44px;margin-top:28px;padding:0 22px;border-radius:999px;background:var(--accent);color:var(--ink);font-weight:600;text-decoration:none}
.button:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
</style>
</head>
<body>
<main>
<div class="brand"><img src="${ORB}" alt="" width="32" height="32">${NEUTRAL_NAME}</div>
<p class="eyebrow">${escapeHtml(copy.eyebrow)}</p>
<h1>${escapeHtml(copy.title)}</h1>
<p>${escapeHtml(copy.body)}</p>
${action}
</main>
</body>
</html>`,
  };
}
