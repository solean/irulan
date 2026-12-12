// On macOS a session can span several library windows. Keep the HTTP origin
// and database connection alive until the application itself quits.
const startLibrarySession = async ({ app, startServer, hasWindows, openLibrary }) => {
  const server = await startServer();
  let closing = false;

  const beforeQuit = async (event) => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    try {
      await server.close();
    } catch (error) {
      console.error("Failed to stop Irulan server cleanly.", error);
    }
    app.off("before-quit", beforeQuit);
    app.quit();
  };
  app.on("before-quit", beforeQuit);

  app.on("activate", () => {
    // openLibrary creates the BrowserWindow synchronously before loading its
    // URL, so a second activation already sees the new window.
    if (!closing && !hasWindows()) void openLibrary(server.url);
  });
  await openLibrary(server.url);
};

module.exports = { startLibrarySession };
