import type { ServerWebSocket } from "bun";

// Pre-load WASM files into memory
const ironCalcWasmBuffer = await Bun.file(
  "./node_modules/@ironcalc/wasm/wasm_bg.wasm",
).arrayBuffer();
const sqlJsWasmBuffer = await Bun.file(
  "./node_modules/sql.js/dist/sql-wasm.wasm",
).arrayBuffer();
const zkCryptoWasmBuffer = await Bun.file(
  "./node_modules/@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm",
).arrayBuffer();

// WebSocket connection management
interface WSData {
  boardId: string;
  userId: string;
}

const boardConnections = new Map<string, Set<ServerWebSocket<WSData>>>();

function broadcastToBoard(
  boardId: string,
  message: any,
  excludeWs?: ServerWebSocket<WSData>,
) {
  const connections = boardConnections.get(boardId);
  if (!connections) return;

  const messageStr = JSON.stringify(message);
  for (const ws of connections) {
    if (ws !== excludeWs && ws.readyState === 1) {
      ws.send(messageStr);
    }
  }
}

// Import HTML for routes
import index from "./index.html";

const server = Bun.serve<WSData>({
  port: 3001,

  // Routes for HTML and WASM
  routes: {
    "/": index,
    "/cells": index,
    "/cells/*": index,
    "/docs": index,
    "/docs/*": index,
    "/drawers": index,
    "/drawers/*": index,
    "/boards": index,
    "/boards/*": index,
    "/notes": index,
    "/notes/*": index,
    "/calendar": index,
    "/calendar/*": index,
    "/messages": index,
    "/messages/*": index,
    "/contacts": index,
    "/contacts/*": index,
    "/mail": index,
    "/mail/*": index,
    "/reader": index,
    "/reader/*": index,
    "/terms": index,
    "/apps": index,

    // App icons (the build copies them to pwa/; manifests are build-only)
    "/pwa/:file": (req: Bun.BunRequest<"/pwa/:file">) => {
      const file = req.params.file;
      if (!/^[a-z-]+(-\d+)?\.(svg|png)$/.test(file))
        return new Response("Not found", { status: 404 });
      return new Response(
        Bun.file(
          new URL(`../../packages/platform/pwa/icons/${file}`, import.meta.url),
        ),
      );
    },

    "/wasm_bg.wasm": () =>
      new Response(ironCalcWasmBuffer, {
        headers: { "Content-Type": "application/wasm" },
      }),
    "/sql-wasm.wasm": () =>
      new Response(sqlJsWasmBuffer, {
        headers: { "Content-Type": "application/wasm" },
      }),
    "/zk_store_crypto_bg.wasm": () =>
      new Response(zkCryptoWasmBuffer, {
        headers: { "Content-Type": "application/wasm" },
      }),

    "/api/hello": {
      GET: () => Response.json({ message: "Hello, world!", method: "GET" }),
      PUT: () => Response.json({ message: "Hello, world!", method: "PUT" }),
    },
  },

  // Custom fetch for WebSocket upgrade only
  fetch(req, server) {
    const url = new URL(req.url);

    // WebSocket upgrade
    if (url.pathname === "/ws/boards") {
      const boardId = url.searchParams.get("boardId") || "board-1";
      const userId =
        url.searchParams.get("userId") ||
        `user-${Math.random().toString(36).substr(2, 9)}`;

      const upgraded = server.upgrade(req, {
        data: { boardId, userId },
      });

      if (upgraded) {
        return undefined;
      }
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    // Let routes handle everything else
    return undefined;
  },

  websocket: {
    open(ws) {
      const { boardId, userId } = ws.data;

      if (!boardConnections.has(boardId)) {
        boardConnections.set(boardId, new Set());
      }
      boardConnections.get(boardId)!.add(ws);

      console.log(`User ${userId} connected to board ${boardId}`);

      broadcastToBoard(
        boardId,
        {
          type: "user:joined",
          userId,
        },
        ws,
      );

      const connections = boardConnections.get(boardId)!;
      const userIds = Array.from(connections).map((c) => c.data.userId);
      ws.send(
        JSON.stringify({
          type: "users:list",
          userIds,
        }),
      );
    },
    message(ws, message) {
      const { boardId, userId } = ws.data;
      let data;

      try {
        data = JSON.parse(message.toString());
      } catch (e) {
        console.error("Invalid WebSocket message:", e);
        return;
      }

      if (data.type === "cursor:move") {
        broadcastToBoard(
          boardId,
          {
            type: "cursor:move",
            userId,
            x: data.x,
            y: data.y,
          },
          ws,
        );
      }

      if (data.type === "selection:update") {
        broadcastToBoard(
          boardId,
          {
            type: "selection:update",
            userId,
            selectedIds: data.selectedIds,
          },
          ws,
        );
      }

      if (
        data.type === "element:created" ||
        data.type === "element:updated" ||
        data.type === "element:deleted"
      ) {
        broadcastToBoard(boardId, data, ws);
      }
    },
    close(ws) {
      const { boardId, userId } = ws.data;

      const connections = boardConnections.get(boardId);
      if (connections) {
        connections.delete(ws);
        if (connections.size === 0) {
          boardConnections.delete(boardId);
        }
      }

      console.log(`User ${userId} disconnected from board ${boardId}`);

      broadcastToBoard(boardId, {
        type: "user:left",
        userId,
      });
    },
  },

  development: process.env.NODE_ENV !== "production" && {
    hmr: true,
    console: true,
  },
});

console.log(`🚀 Server running at http://localhost:${server.port}`);
