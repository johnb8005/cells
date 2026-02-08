import { serve } from "bun";
import index from "./index.html";

const server = serve({
  port: 3002,
  routes: {
    "/": index,
  },
  development: {
    hmr: true,
    console: true,
  },
});

console.log(`Landing page running at http://localhost:${server.port}/`);
