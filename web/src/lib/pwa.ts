interface WorkerContainer {
  register(url: string, options: { scope: string }): Promise<{ scope: string }>;
}

/** Registers the app-shell service worker; only in production builds, where `/sw.js` is served. */
export async function registerServiceWorker(
  enabled: boolean = import.meta.env.PROD,
  container: WorkerContainer | undefined = navigator.serviceWorker,
): Promise<boolean> {
  if (!enabled || container === undefined) return false;

  try {
    await container.register("/sw.js", { scope: "/" });

    return true;
  } catch (error) {
    console.error("Service worker registration failed", error);

    return false;
  }
}
