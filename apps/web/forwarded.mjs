// Loaded before Next.js. Appends the address of the direct peer to
// X-Forwarded-For, as any proxy does. Next.js keeps the header a client sends,
// which would let anyone choose the address the API's rate limit sees.
import { Server } from "node:http";

const emit = Server.prototype.emit;
Server.prototype.emit = function (event, ...args) {
  if (event === "request") {
    const [{ headers, socket }] = args;
    const sent = headers["x-forwarded-for"];
    headers["x-forwarded-for"] = [sent, socket.remoteAddress].filter(Boolean).join(", ");
  }
  return emit.call(this, event, ...args);
};
