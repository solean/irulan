import { EventEmitter } from "node:events";
import { expect, test, vi } from "vitest";
import { startLibrarySession } from "./library-session.cjs";

test("reopening the library keeps one origin and closes its server once at quit", async () => {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() });
  const url = "http://127.0.0.1:12345";
  const close = vi.fn(async () => {});
  const startServer = vi.fn(async () => ({ url, close }));
  let hasWindow = false;
  const openLibrary = vi.fn(async (_url: string) => {
    hasWindow = true;
  });
  await startLibrarySession({ app, startServer, hasWindows: () => hasWindow, openLibrary });

  for (let i = 0; i < 3; i++) {
    hasWindow = false;
    app.emit("activate");
    app.emit("activate");
  }
  expect(openLibrary.mock.calls).toEqual([[url], [url], [url], [url]]);
  expect(startServer).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();

  hasWindow = false;
  const preventDefault = vi.fn();
  app.emit("before-quit", { preventDefault });
  app.emit("activate");
  app.emit("before-quit", { preventDefault });
  expect(app.quit).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(preventDefault).toHaveBeenCalledTimes(2);
  expect(openLibrary).toHaveBeenCalledTimes(4);
  expect(close).toHaveBeenCalledOnce();
  expect(app.quit).toHaveBeenCalledOnce();
  expect(app.listenerCount("before-quit")).toBe(0);
});
