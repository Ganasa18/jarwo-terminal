// Loaded before HyperFrames in every process of a render. The page's own
// requests are refused by HyperFrames' proxy (engine/mod.rs closes every
// address there); this closes the way that proxy does not see, the renderer
// itself fetching fonts and pictures a page names. Only this PC's loopback,
// where the page and its browser are, stays open.
import net from "node:net";

const local = (host) => !host || host === "localhost" || host === "::1" || /^(::ffff:)?127\./.test(host);
const connect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function (...args) {
  let to = args[0];
  if (Array.isArray(to)) to = to[0];
  let host = "";
  if (typeof to === "object" && to) host = to.path ? "" : to.host;
  else if (/^\d+$/.test(String(to)) && typeof args[1] === "string") host = args[1];
  if (local(host)) return connect.apply(this, args);
  process.stderr.write(`[jarwo] refused ${host}\n`);
  process.nextTick(() => this.destroy(Object.assign(new Error("Jarwo renders have no network"), { code: "EACCES" })));
  return this;
};
