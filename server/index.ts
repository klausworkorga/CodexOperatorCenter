import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { RunManager } from "./run-manager.ts";
import { parseJson } from "./helpers.ts";
import type { CreateRunRequest } from "./types.ts";

const host = process.env.BATTLEAGENTS_HOST ?? "127.0.0.1";
const port = Number(process.env.BATTLEAGENTS_PORT ?? "8787");
const manager = new RunManager();

const server = createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const origin = `http://${host}:${port}`;
  const url = new URL(req.url ?? "/", origin);
  const pathname = url.pathname;

  try {
    if (req.method === "GET" && pathname === "/health") {
      return sendJson(res, 200, { ok: true, service: "codex-operator-center-backend" });
    }

    if (req.method === "GET" && pathname === "/api/config") {
      return sendJson(res, 200, manager.getConfigSummary());
    }

    if (req.method === "GET" && pathname === "/api/templates") {
      return sendJson(res, 200, { items: manager.listTemplates() });
    }

    if (req.method === "GET" && pathname === "/api/runs") {
      return sendJson(res, 200, { items: manager.listRuns() });
    }

    if (req.method === "POST" && pathname === "/api/runs") {
      const body = parseJson<CreateRunRequest>(await readBody(req));
      if (!body.prompt?.trim()) {
        return sendJson(res, 400, { error: "prompt is required" });
      }

      const created = await manager.createRun(body, origin);
      return sendJson(res, 202, created);
    }

    const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
    if (req.method === "GET" && runMatch) {
      const snapshot = manager.getSnapshot(runMatch[1]);
      if (!snapshot) {
        return sendJson(res, 404, { error: "run not found" });
      }
      return sendJson(res, 200, snapshot);
    }

    const earlyStopMatch = pathname.match(/^\/api\/runs\/([^/]+)\/early-stop$/);
    if (req.method === "POST" && earlyStopMatch) {
      const snapshot = await manager.requestEarlyStop(earlyStopMatch[1]);
      if (!snapshot) {
        return sendJson(res, 404, { error: "run not found" });
      }
      return sendJson(res, 200, snapshot);
    }

    const eventsMatch = pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
    if (req.method === "GET" && eventsMatch) {
      const runId = eventsMatch[1];
      const snapshot = manager.getSnapshot(runId);
      if (!snapshot) {
        return sendJson(res, 404, { error: "run not found" });
      }

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      });

      const sendSnapshot = () => {
        const current = manager.getSnapshot(runId);
        if (!current) {
          return;
        }
        res.write(`event: snapshot\n`);
        res.write(`data: ${JSON.stringify(current)}\n\n`);
      };

      sendSnapshot();
      const unsubscribe = manager.subscribe(runId, () => {
        sendSnapshot();
      });
      const heartbeat = setInterval(() => {
        res.write(`event: ping\ndata: ${Date.now()}\n\n`);
      }, 15_000);

      req.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      return;
    }

    sendJson(res, 404, { error: "not found" });
  } catch (error) {
    sendJson(res, 500, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

server.listen(port, host, () => {
  console.log(`codex-operator-center-backend listening on http://${host}:${port}`);
});

function setCorsHeaders(res: ServerResponse) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf8");
}
