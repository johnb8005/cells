import { serve } from "bun";
import index from "./index.html";

// Pre-load WASM files into memory
const ironCalcWasmBuffer = await Bun.file("./node_modules/@ironcalc/wasm/wasm_bg.wasm").arrayBuffer();
const sqlJsWasmBuffer = await Bun.file("./node_modules/sql.js/dist/sql-wasm.wasm").arrayBuffer();

const server = serve({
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
      async GET(req) {
        return Response.json({
          message: "Hello, world!",
          method: "GET",
        });
      },
      async PUT(req) {
        return Response.json({
          message: "Hello, world!",
          method: "PUT",
        });
      },
    },

    "/api/hello/:name": async req => {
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
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
