export function shareLink(key: string): string {
  return `${window.location.origin}/share#${key}`;
}

/** Phones hand the link to their own share sheet (WhatsApp, Messages…); computers copy it. */
export function canSend(): boolean {
  return "share" in navigator && window.matchMedia("(pointer: coarse)").matches;
}

/** True once the link was handed over; false when the browser refused or the sheet was closed. */
export async function sendLink(title: string, url: string): Promise<boolean> {
  try {
    await navigator.share({ title, url });

    return true;
  } catch {
    return false;
  }
}

/**
 * Copies text that is still on its way. The clipboard is claimed at once, while the click that asked
 * for it still counts: Safari refuses a copy that starts after a request.
 */
export async function copyWhenReady(text: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })),
        }),
      ]);

      return true;
    }
  } catch {
    // Browsers without promised clipboard items still take plain text below.
  }

  try {
    await navigator.clipboard.writeText(await text);

    return true;
  } catch {
    return false;
  }
}
