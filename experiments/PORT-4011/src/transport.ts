/**
 * Measuring JSON-RPC transport used by every arm: counts bytes on the wire
 * (gzip, as public providers serve it) and can emulate a real link.
 */
import http from "node:http";
import { gunzipSync } from "node:zlib";
import type { Rpc } from "./proof.ts";

export interface Link { rttMs: number; mbps: number }
export interface Meter { requests: number; calls: number; up: number; down: number; raw: number }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function connect(port: number, link?: Link): { rpc: Rpc; meter: Meter } {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 6 });
  const meter: Meter = { requests: 0, calls: 0, up: 0, down: 0, raw: 0 };
  let linkFreeAt = 0;
  const post = (body: string) => new Promise<{ status: number; wire: Buffer; gz: boolean }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: "POST", agent,
      headers: { "content-type": "application/json", "accept-encoding": "gzip", "content-length": Buffer.byteLength(body) },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("error", reject);
      res.on("end", () => resolve({
        status: res.statusCode!, wire: Buffer.concat(chunks), gz: res.headers["content-encoding"] === "gzip" }));
    });
    req.on("error", reject);
    req.end(body);
  });
  const rpc: Rpc = async (calls) => {
    if (calls.length === 0) return [];
    const body = JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })));
    const [{ status, wire, gz }] = await Promise.all([post(body), sleep(link?.rttMs ?? 0)]);
    if (link) {
      // All sockets share one downlink.
      linkFreeAt = Math.max(performance.now(), linkFreeAt) + (wire.length * 8) / (link.mbps * 1000);
      await sleep(linkFreeAt - performance.now());
    }
    const text = gz ? gunzipSync(wire) : wire;
    meter.requests++;
    meter.calls += calls.length;
    meter.up += body.length;
    meter.down += wire.length;
    meter.raw += text.length;
    if (status !== 200) throw new Error(`HTTP ${status}: ${text.toString().slice(0, 200)}`);
    const parsed = JSON.parse(text.toString());
    if (!Array.isArray(parsed)) throw new Error(parsed.error?.message ?? "unexpected RPC response");
    const byId = new Map(parsed.map((r: any) => [r.id, r]));
    return calls.map((c, id) => {
      const r = byId.get(id);
      if (!r || r.error) throw new Error(`${c.method}: ${r?.error?.message ?? "no response"}`);
      return r.result;
    });
  };
  return { rpc, meter };
}

/** What Krome's Helios command supplies: a head the app may trust. */
export async function trustedHead(rpc: Rpc) {
  const [b] = await rpc([{ method: "eth_getBlockByNumber", params: ["latest", false] }]);
  return { number: Number(b.number), hash: b.hash, stateRoot: b.stateRoot, timestamp: Number(b.timestamp) };
}
