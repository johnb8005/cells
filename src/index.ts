import { serve } from "bun";
import index from "./index.html";

// Read the WASM files
const ironCalcWasm = Bun.file("./node_modules/@ironcalc/wasm/wasm_bg.wasm");
const sqlJsWasm = Bun.file("./node_modules/sql.js/dist/sql-wasm.wasm");

const server = serve({
  port: 3001,
  routes: {
    // Serve IronCalc WASM file
    "/wasm_bg.wasm": async () => {
      return new Response(await ironCalcWasm.arrayBuffer(), {
        headers: { "Content-Type": "application/wasm" },
      });
    },

    // Serve sql.js WASM file
    "/sql-wasm.wasm": async () => {
      return new Response(await sqlJsWasm.arrayBuffer(), {
        headers: { "Content-Type": "application/wasm" },
      });
    },

    // Serve index.html for all unmatched routes.
    "/*": index,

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
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
