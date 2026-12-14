// Evaluates a JavaScript expression in the app's WebView over the Chrome
// DevTools protocol (forwarded to localhost:9222 by smoke-test.sh) and prints
// the result. Only works in builds with DESK_WEBVIEW_DEBUG=1.
//   bun mobile/scripts/webview-eval.ts '<expression>'
//   bun mobile/scripts/webview-eval.ts --tab '<expression>'   (in the open tab)
const inTab = process.argv[2] === "--tab";
const source = process.argv[inTab ? 3 : 2] ?? "location.href";
// The Desk shell shows each app in an iframe; --tab evaluates in the one on
// screen (same origin, so the shell page can reach it)
const expression = inTab
  ? `(document.querySelector(".shell-frame-active")?.contentWindow ?? window).eval(${JSON.stringify(source)})`
  : source;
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
    params: {
      expression,
      awaitPromise: true,
      returnByValue: true,
      // As if tapped: file inputs only open their picker on a user gesture
      userGesture: true,
    },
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
