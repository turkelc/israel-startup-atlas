export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Delay slightly so server boot completes immediately before background sync starts
    setTimeout(async () => {
      try {
        const { triggerAutoSyncIfStale } = await import("./lib/auto-sync");
        await triggerAutoSyncIfStale();
      } catch {
        // Non-fatal on startup
      }
    }, 1500);
  }
}
