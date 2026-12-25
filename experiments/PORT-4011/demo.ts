/**
 * Minimal demo: the statement a Krome user would see after reopening the app.
 *   node demo.ts --port 18545 --address 0x.. --from 0 [--journal file.json]
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatEther, type Hex } from "viem";
import { deserialize, openJournal, serialize, syncJournal } from "./src/statement.ts";
import { connect, trustedHead } from "./src/transport.ts";

const { values: o } = parseArgs({ options: {
  port: { type: "string", default: "18545" }, address: { type: "string" },
  from: { type: "string", default: "0" }, journal: { type: "string", default: "journal.json" } } });
const { rpc, meter } = connect(Number(o.port), { rttMs: 80, mbps: 50 });
const head = await trustedHead(rpc);
const journal = existsSync(o.journal)
  ? deserialize(readFileSync(o.journal, "utf8"))
  : await openJournal(rpc, o.address as Hex, Number(o.from), head);
const t = performance.now();
const r = await syncJournal(rpc, journal, head);
const ms = Math.round(performance.now() - t);
writeFileSync(`${o.journal}.tmp`, serialize(r.journal));
renameSync(`${o.journal}.tmp`, o.journal);

console.log(`Blocks ${journal.checkpoints.at(-1)!.number} to ${head.number} for ${journal.address}`);
for (const e of r.reverted) console.log(`  withdrawn  block ${e.block}  ${formatEther(e.delta)} ETH (reorg)`);
for (const e of r.added) {
  const parts = [
    e.directIn && `received ${formatEther(e.directIn)}`,
    e.indirectIn && `received via contract ${formatEther(e.indirectIn)}`,
    e.withdrawals && `staking withdrawal ${formatEther(e.withdrawals)}`,
    e.out && `sent ${formatEther(e.out)}`, e.fees && `fee ${formatEther(e.fees)}`].filter(Boolean);
  console.log(`  block ${String(e.block).padEnd(6)} ${e.delta > 0n ? "+" : ""}${formatEther(e.delta)} ETH  (${parts.join(", ")})${e.explained ? "" : "  breakdown unconfirmed"}`);
}
console.log(`Balance ${formatEther(r.journal.checkpoints.at(-1)!.balance)} ETH. ${r.complete ? "Complete: nothing else happened." : "NOT complete."}`);
console.log(`${ms} ms, ${(meter.down / 1000).toFixed(0)} kB, ${r.probes} verified probes`);
process.exit(0);
