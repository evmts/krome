// devchain builds a deterministic workload on a real go-ethereum archive node
// and serves it over standard JSON-RPC. It is the test bed, not the product.
//
// The truth file is derived from the node's own per-block balances and nonces,
// which none of the compared clients may read.
package main

import (
	"context"
	"crypto/ecdsa"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math/big"
	"math/rand"
	"net/http"
	"os"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/eth/ethconfig"
	"github.com/ethereum/go-ethereum/ethclient/simulated"
	"github.com/ethereum/go-ethereum/node"
	"github.com/ethereum/go-ethereum/params"
)

var (
	ether = new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)
	milli = new(big.Int).Exp(big.NewInt(10), big.NewInt(15), nil)
	// Forwards the call value to the address in calldata[0:32]. Payments routed
	// through it never appear as a transaction addressed to the recipient.
	forwarder     = common.HexToAddress("0x00000000000000000000000000000000f0f0f0f0")
	forwarderCode = common.FromHex("5f5f5f5f345f355af100")
	chainID       = big.NewInt(1337)
)

func key(tag string, i int) *ecdsa.PrivateKey {
	k, err := crypto.ToECDSA(crypto.Keccak256([]byte(fmt.Sprintf("devchain/%s/%d", tag, i))))
	if err != nil {
		log.Fatal(err)
	}
	return k
}

type chain struct {
	sim    *simulated.Backend
	nonces map[common.Address]uint64
	height uint64
	queued int
}

func (c *chain) send(from *ecdsa.PrivateKey, to common.Address, value *big.Int, data []byte) {
	c.sendPriced(from, to, value, data, 1)
}

func (c *chain) sendPriced(from *ecdsa.PrivateKey, to common.Address, value *big.Int, data []byte, price int64) {
	sender := crypto.PubkeyToAddress(from.PublicKey)
	tx := types.MustSignNewTx(from, types.LatestSignerForChainID(chainID), &types.DynamicFeeTx{
		ChainID: chainID, Nonce: c.nonces[sender], To: &to, Value: value, Data: data,
		Gas: 400_000, GasFeeCap: big.NewInt(price * 3_000_000_000), GasTipCap: big.NewInt(price * 1_000_000_000),
	})
	c.nonces[sender]++
	c.queued++
	if err := c.sim.Client().SendTransaction(context.Background(), tx); err != nil {
		log.Fatalf("block %d: %v", c.height+1, err)
	}
}

func (c *chain) commit() {
	c.sim.Commit()
	c.height++
	n, err := c.sim.Client().BlockNumber(context.Background())
	if err != nil || n != c.height {
		log.Fatalf("expected height %d, node reports %d (%v)", c.height, n, err)
	}
	block, err := c.sim.Client().BlockByNumber(context.Background(), nil)
	if err != nil || len(block.Transactions()) != c.queued {
		log.Fatalf("block %d: %d transactions sent, block has %v (%v)", c.height, c.queued, block, err)
	}
	c.queued = 0
}

// commitUntilMined seals blocks until every transaction of `from` is included.
// After an idle period the pool may hand a transaction over one block late.
func (c *chain) commitUntilMined(from common.Address) {
	for i := 0; i < 10; i++ {
		c.sim.Commit()
		c.height++
		if n, err := c.sim.Client().NonceAt(context.Background(), from, nil); err == nil && n == c.nonces[from] {
			c.queued = 0
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	log.Fatal("transaction was never mined")
}

type point struct {
	Block uint64 `json:"block"`
	Delta string `json:"delta"`
	// Incoming is what the scenario paid the wallet in this block.
	Incoming   string `json:"incoming"`
	NonceDelta uint64 `json:"nonceDelta"`
}

func main() {
	blocks := flag.Int("blocks", 2400, "blocks to build")
	txs := flag.Int("txs", 100, "background transactions per block")
	accounts := flag.Int("accounts", 50_000, "background accounts in genesis")
	fork := flag.String("fork", "osaka", "osaka (mainnet rules in 2026) or amsterdam")
	port := flag.Int("port", 18545, "JSON-RPC port; port+1 is the control server")
	dir := flag.String("datadir", "", "node data directory")
	truth := flag.String("truth", "truth.json", "ground truth output")
	flag.Parse()

	const senders = 400
	rich := new(big.Int).Mul(big.NewInt(1_000_000), ether)
	alloc := types.GenesisAlloc{forwarder: {Balance: new(big.Int), Code: forwarderCode}}
	var bg []*ecdsa.PrivateKey
	for i := 0; i < senders; i++ {
		bg = append(bg, key("bg", i))
		alloc[crypto.PubkeyToAddress(bg[i].PublicKey)] = types.Account{Balance: rich}
	}
	holder := func(i int) common.Address {
		return common.BytesToAddress(crypto.Keccak256([]byte(fmt.Sprintf("holder/%d", i)))[12:])
	}
	for i := 0; i < *accounts; i++ {
		alloc[holder(i)] = types.Account{Balance: ether}
	}
	payer := key("payer", 0)
	alloc[crypto.PubkeyToAddress(payer.PublicKey)] = types.Account{Balance: rich}
	keys := map[string]*ecdsa.PrivateKey{"typical": key("wallet", 0), "idle": key("wallet", 1), "busy": key("wallet", 2)}
	addr := map[string]common.Address{}
	for name, k := range keys {
		addr[name] = crypto.PubkeyToAddress(k.PublicKey)
		alloc[addr[name]] = types.Account{Balance: new(big.Int).Mul(big.NewInt(10), ether)}
	}

	sim := simulated.NewBackend(alloc, func(n *node.Config, e *ethconfig.Config) {
		n.DataDir = *dir
		n.HTTPHost, n.HTTPPort, n.HTTPModules = "127.0.0.1", *port, []string{"eth"}
		e.StateScheme, e.NoPruning, e.TxPool.Journal = "hash", true, ""
		cfg := *params.AllDevChainProtocolChanges
		cfg.BogotaTime = nil
		if *fork == "osaka" {
			cfg.AmsterdamTime = nil
		}
		e.Genesis.Config = &cfg
	})
	defer sim.Close()
	c := &chain{sim: sim, nonces: map[common.Address]uint64{}}

	incoming := map[string]map[uint64]*big.Int{"typical": {}, "idle": {}, "busy": {}}
	pay := func(who string, m int64, viaContract bool) {
		v := new(big.Int).Mul(big.NewInt(m), milli)
		if viaContract {
			c.send(payer, forwarder, v, common.LeftPadBytes(addr[who].Bytes(), 32))
		} else {
			c.send(payer, addr[who], v, nil)
		}
		b := c.height + 1
		if incoming[who][b] == nil {
			incoming[who][b] = new(big.Int)
		}
		incoming[who][b].Add(incoming[who][b], v)
	}

	rng := rand.New(rand.NewSource(4011))
	N := *blocks
	at := func(f float64) int { return int(f * float64(N)) }
	start := time.Now()
	for b := 1; b <= N; b++ {
		for i := 0; i < *txs; i++ {
			c.send(bg[(b**txs+i)%senders], holder(rng.Intn(*accounts)), big.NewInt(int64(1+rng.Intn(1e9))), nil)
		}
		switch b {
		case at(0.05):
			pay("typical", 1500, false) // plain transfer
		case at(0.21):
			pay("typical", 250, true) // exchange-style payout through a contract
		case at(0.38):
			c.send(keys["typical"], holder(1), new(big.Int).Mul(big.NewInt(70), milli), nil) // spend
		case at(0.55):
			pay("typical", 40, true) // same block: two payouts and one spend
			pay("typical", 60, false)
			c.send(keys["typical"], holder(2), new(big.Int).Mul(big.NewInt(100), milli), nil)
		case at(0.72):
			c.send(keys["typical"], holder(3), new(big.Int), nil) // fee only
		case at(0.90):
			pay("typical", 777, true)
		case at(0.90) + 1:
			pay("typical", 3, false) // adjacent block
		}
		if b%40 == 0 {
			pay("busy", int64(1+b%97), b%80 == 0)
		}
		c.commit()
		if b%500 == 0 {
			log.Printf("block %d (%s)", b, time.Since(start).Round(time.Second))
		}
	}

	ctx := context.Background()
	out := map[string]any{"blocks": N, "txs": *txs, "accounts": *accounts, "fork": *fork}
	wallets := map[string]any{}
	for name, a := range addr {
		points := []point{}
		prev, _ := sim.Client().BalanceAt(ctx, a, new(big.Int))
		prevNonce := uint64(0)
		for b := 1; b <= N; b++ {
			bal, err := sim.Client().BalanceAt(ctx, a, big.NewInt(int64(b)))
			if err != nil {
				log.Fatal(err)
			}
			nonce, err := sim.Client().NonceAt(ctx, a, big.NewInt(int64(b)))
			if err != nil {
				log.Fatal(err)
			}
			in := incoming[name][uint64(b)]
			if bal.Cmp(prev) != 0 || nonce != prevNonce || in != nil {
				if in == nil {
					in = new(big.Int)
				}
				points = append(points, point{uint64(b), new(big.Int).Sub(bal, prev).String(), in.String(), nonce - prevNonce})
			}
			prev, prevNonce = bal, nonce
		}
		wallets[name] = map[string]any{"address": a, "changes": points}
	}
	out["wallets"] = wallets
	js, _ := json.MarshalIndent(out, "", " ")
	if err := os.WriteFile(*truth, js, 0o644); err != nil {
		log.Fatal(err)
	}

	// POST /pay makes one payment. POST /reorg replaces the blocks since then
	// with a longer branch in which the payer spent the same nonce elsewhere.
	// Loopback only.
	payerAddr := crypto.PubkeyToAddress(payer.PublicKey)
	mux := http.NewServeMux()
	reply := func(w http.ResponseWriter) {
		h, _ := sim.Client().HeaderByNumber(ctx, nil)
		fmt.Fprintf(w, `{"number":%d,"hash":"%s"}`, h.Number.Uint64(), h.Hash())
	}
	var beforePay uint64
	mux.HandleFunc("POST /pay", func(w http.ResponseWriter, r *http.Request) {
		beforePay = c.height
		c.send(payer, forwarder, new(big.Int).Mul(big.NewInt(5000), milli), common.LeftPadBytes(addr["typical"].Bytes(), 32))
		c.commitUntilMined(payerAddr)
		reply(w)
	})
	mux.HandleFunc("POST /reorg", func(w http.ResponseWriter, r *http.Request) {
		old := c.height
		h, err := sim.Client().HeaderByNumber(ctx, new(big.Int).SetUint64(beforePay))
		if err == nil {
			err = sim.Fork(h.Hash())
		}
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		time.Sleep(time.Second) // the pool resets to the old head in the background
		c.height = beforePay
		c.nonces[payerAddr]--
		c.sendPriced(payer, holder(0), big.NewInt(1), nil, 5)
		c.commitUntilMined(payerAddr)
		for c.height <= old {
			c.commit()
		}
		reply(w)
	})
	log.Printf("READY rpc=127.0.0.1:%d control=127.0.0.1:%d", *port, *port+1)
	log.Fatal(http.ListenAndServe(fmt.Sprintf("127.0.0.1:%d", *port+1), mux))
}
