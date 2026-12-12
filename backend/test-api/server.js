import express from "express";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export function createTestApiApp({ slowDelayMs = 2000 } = {}) {
  if (!Number.isInteger(slowDelayMs) || slowDelayMs < 100 || slowDelayMs > 10000) {
    throw new Error("Test API slow delay must be between 100 and 10000 milliseconds");
  }

  const app = express();
  app.use(express.json({ limit: "1kb" }));
  let recoveryMode = "failure";

  app.get("/api/test/healthy", (_req, res) => {
    res.status(200).json({ scenario: "healthy" });
  });
  app.get("/api/test/bad-request", (_req, res) => {
    res.status(400).json({ scenario: "bad-request" });
  });
  app.get("/api/test/server-error", (_req, res) => {
    res.status(500).json({ scenario: "server-error" });
  });
  app.get("/api/test/slow", (_req, res) => {
    setTimeout(() => res.status(200).json({ scenario: "slow" }), slowDelayMs);
  });
  app.get("/api/test/connection-reset", (req) => {
    req.socket.destroy();
  });
  app.get("/api/test/recovery", (_req, res) => {
    const status = recoveryMode === "failure" ? 503 : 200;
    res.status(status).json({ scenario: "recovery", mode: recoveryMode });
  });
  app.post("/api/test/recovery/state", (req, res) => {
    if (!["failure", "success"].includes(req.body?.mode)) {
      return res.status(400).json({ message: "mode must be failure or success" });
    }
    recoveryMode = req.body.mode;
    return res.json({ mode: recoveryMode });
  });

  return app;
}

export async function startTestApiServer({ port = 0, slowDelayMs = 2000 } = {}) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The Stage 7 test API cannot run in production");
  }

  const server = createServer(createTestApiApp({ slowDelayMs }));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("The Stage 7 test API did not bind to a TCP port");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.TEST_API_PORT || 3101);
    const testApi = await startTestApiServer({ port });
    console.log(`Stage 7 test API listening at ${testApi.baseUrl}`);
  } catch {
    console.error("Stage 7 test API failed to start");
    process.exitCode = 1;
  }
}
