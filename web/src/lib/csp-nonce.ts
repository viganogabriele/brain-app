import { z } from "zod";

// Zod compiles fast parsers with `new Function` when it can; the CSP forbids it (no 'unsafe-eval'), and
// even the probe would be reported as a violation.
z.config({ jitless: true });

/**
 * The server sends a fresh CSP nonce with the page (`<meta name="csp-nonce">`) and allows only styles that
 * carry it. Libraries that add `<style>` elements at runtime (toasts, scroll locking) create them through
 * `document.createElement`, so they are given the nonce there. Imported first by main.tsx.
 */
export function cspNonce(doc: Document = document): string | null {
  return doc.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content || null;
}

export function applyNonceToStyles(doc: Document = document): boolean {
  const nonce = cspNonce(doc);

  if (!nonce) return false;

  const create = doc.createElement.bind(doc);

  doc.createElement = (tagName: string, options?: ElementCreationOptions) => {
    const element = create(tagName, options);

    if (tagName.toLowerCase() === "style") element.setAttribute("nonce", nonce);

    return element;
  };

  return true;
}

/** Evaluated when main.tsx imports this module, before any library that adds styles is evaluated. */
export const stylesCarryNonce = applyNonceToStyles();
