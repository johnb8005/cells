// Evaluates a JavaScript expression in the app's WebView over the Chrome
// DevTools protocol (forwarded to localhost:9222 by smoke-test.sh) and prints
// the result. Only works in builds with DESK_WEBVIEW_DEBUG=1.
//   bun mobile/scripts/webview-eval.ts '<expression>'
const expression = process.argv[2] ?? "location.href";
const pages = (await (await fetch("http://127.0.0.1:9222/json")).json()) as {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}[];
const page = pages.find((p) => p.type === "page");
if (!page) throw new Error(`No WebView page: ${JSON.stringify(pages)}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
ws.send(
  JSON.stringify({
    id: 1,
    method: "Runtime.evaluate",
    params: { expression, awaitPromise: true, returnByValue: true },
  }),
);
const reply = await new Promise<any>((resolve) => {
  ws.onmessage = (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id === 1) resolve(msg);
  };
});
ws.close();
const r = reply.result?.result;
console.log(
  r?.value !== undefined
    ? typeof r.value === "string"
      ? r.value
      : JSON.stringify(r.value)
    : JSON.stringify(reply.result?.exceptionDetails ?? reply),
);
