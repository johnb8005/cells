import { serve, type ServerWebSocket } from "bun";
import index from "./index.html";

// Pre-load WASM files into memory
const ironCalcWasmBuffer = await Bun.file("./node_modules/@ironcalc/wasm/wasm_bg.wasm").arrayBuffer();
const sqlJsWasmBuffer = await Bun.file("./node_modules/sql.js/dist/sql-wasm.wasm").arrayBuffer();

// WebSocket connection management for Boards
interface BoardsWSData {
  boardId: string;
  userId: string;
}

const boardConnections = new Map<string, Set<ServerWebSocket<BoardsWSData>>>();

function broadcastToBoard(boardId: string, message: any, excludeWs?: ServerWebSocket<BoardsWSData>) {
  const connections = boardConnections.get(boardId);
  if (!connections) return;

  const messageStr = JSON.stringify(message);
  for (const ws of connections) {
    if (ws !== excludeWs && ws.readyState === 1) {
      ws.send(messageStr);
    }
  }
}

const server = serve<BoardsWSData>({
  port: 3001,

  routes: {
    // WASM files - must be defined before catch-all
    "/wasm_bg.wasm": () => new Response(ironCalcWasmBuffer, {
      headers: { "Content-Type": "application/wasm" },
    }),

    "/sql-wasm.wasm": () => new Response(sqlJsWasmBuffer, {
      headers: { "Content-Type": "application/wasm" },
    }),

    // API routes
    "/api/hello": {
      async GET(_req: Request) {
        return Response.json({
          message: "Hello, world!",
          method: "GET",
        });
      },
      async PUT(_req: Request) {
        return Response.json({
          message: "Hello, world!",
          method: "PUT",
        });
      },
    },

    "/api/hello/:name": async (req: Request & { params: { name: string } }) => {
      const name = req.params.name;
      return Response.json({
        message: `Hello, ${name}!`,
      });
    },

    // Serve index.html for all client-side routes (SPA)
    "/": index,
    "/cells": index,
    "/cells/*": index,
    "/docs": index,
    "/docs/*": index,
    "/drawers": index,
    "/drawers/*": index,
    "/boards": index,
    "/boards/*": index,
    "/terms": index,
  },

  // WebSocket upgrade handler
  async fetch(req, server) {
    const url = new URL(req.url);

    // Handle WebSocket upgrade for Boards
    if (url.pathname === "/ws/boards") {
      const boardId = url.searchParams.get("boardId") || "board-1";
      const userId = url.searchParams.get("userId") || `user-${Math.random().toString(36).substr(2, 9)}`;

      const upgraded = server.upgrade(req, {
        data: { boardId, userId },
      });

      if (upgraded) {
        return undefined;
      }
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    // Let the router handle other requests
    return undefined;
  },

  websocket: {
    open(ws) {
      const { boardId, userId } = ws.data;

      // Add connection to board
      if (!boardConnections.has(boardId)) {
        boardConnections.set(boardId, new Set());
      }
      boardConnections.get(boardId)!.add(ws);

      console.log(`[Boards] User ${userId} connected to board ${boardId}`);

      // Notify others about new user
      broadcastToBoard(boardId, {
        type: "user:joined",
        userId,
      }, ws);

      // Send current users to the new connection
      const connections = boardConnections.get(boardId)!;
      const userIds = Array.from(connections).map(c => c.data.userId);
      ws.send(JSON.stringify({
        type: "users:list",
        userIds,
      }));
    },

    message(ws, message) {
      const { boardId, userId } = ws.data;
      let data;

      try {
        data = JSON.parse(message.toString());
      } catch (e) {
        console.error("[Boards] Invalid WebSocket message:", e);
        return;
      }

      // Handle cursor position updates
      if (data.type === "cursor:move") {
        broadcastToBoard(boardId, {
          type: "cursor:move",
          userId,
          x: data.x,
          y: data.y,
        }, ws);
      }

      // Handle selection updates
      if (data.type === "selection:update") {
        broadcastToBoard(boardId, {
          type: "selection:update",
          userId,
          selectedIds: data.selectedIds,
        }, ws);
      }

      // Handle element operations (for real-time sync)
      if (data.type === "element:created" || data.type === "element:updated" || data.type === "element:deleted") {
        broadcastToBoard(boardId, data, ws);
      }
    },

    close(ws) {
      const { boardId, userId } = ws.data;

      // Remove connection
      const connections = boardConnections.get(boardId);
      if (connections) {
        connections.delete(ws);
        if (connections.size === 0) {
          boardConnections.delete(boardId);
        }
      }

      console.log(`[Boards] User ${userId} disconnected from board ${boardId}`);

      // Notify others about user leaving
      broadcastToBoard(boardId, {
        type: "user:left",
        userId,
      });
    },
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
