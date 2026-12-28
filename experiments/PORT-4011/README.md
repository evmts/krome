# PORT-4011: a complete ETH statement for the time the app was closed

Experiment for evmts/krome. It imports the unmodified `src/lib/block-poller.ts`
from a Krome checkout for comparison and changes nothing in it.

- `src/proof.ts`: verified headers, accounts and old block hashes from one trusted head
- `src/statement.ts`: the statement algorithm and why it can prove that nothing was missed
- `src/baselines.ts`: the shipped poller, and the best scan and log designs on the same stack
- `devchain/`: a real go-ethereum archive node with a scripted workload (test bed only)

Requires Node 22.18+ and, for the benchmark, Go 1.27.5+.

```bash
npm install --ignore-scripts
npm test                                  # no node needed

mkdir -p /tmp/port-4011
(cd devchain && go mod tidy && go build -o /tmp/port-4011/devchain .)
./run.sh /tmp/port-4011 <krome checkout> osaka 31545 "-blocks 2400 -txs 50" "--runs 5"
./run.sh /tmp/port-4011 <krome checkout> amsterdam 32545 "-blocks 2400 -txs 50 -fork amsterdam" "--only away,faults"
./run.sh /tmp/port-4011 <krome checkout> long 33545 "-blocks 17000 -txs 1 -accounts 2000" "--runs 3 --only away"
```

`run.sh` ends with the demo: the statement a user would see on reopening the app.

The node data is several GB per chain. `run.sh` leaves it in the work directory.
