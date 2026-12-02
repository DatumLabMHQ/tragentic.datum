// Builds notebooks/treasurer_trail.ipynb for the hands-on segment. It fills in the treasurer's Base
// Sepolia address, the payees' names, and a snapshot of the test-network audit log, so the notebook
// works in Colab with no key, no sign-up and nothing to reach on the presenter's laptop.
// Run it again on the morning of the talk so the snapshot is fresh.
//
//   npm run notebook:build
import fs from 'node:fs';
import path from 'node:path';
import './env';
import { ROOT } from './env';
import { privateKeyToAccount } from 'viem/accounts';
import { auditCsv } from '../lib/treasury/audit';
import { ViemChain } from '../lib/treasury/chain';
import { NETWORKS } from '../lib/treasury/config';
import { loadPayees } from '../lib/treasury/payees';
import { formatUsdc, LIMITS } from '../lib/treasury/rules';

const net = NETWORKS['base-sepolia'];
const address = new ViemChain(net).address();
if (!address) { console.error('No Sepolia wallet key. Run `npm run wallet:new` first.'); process.exit(1); }

const names: Record<string, string> = { [address.toLowerCase()]: 'Treasurer' };
for (const p of loadPayees()) { const a = p.addresses?.['base-sepolia']; if (a) names[a.toLowerCase()] = p.name; }
// Only the practice shop's public address goes into the notebook, never its key.
const shopKey = process.env.SEPOLIA_PRACTICE_SHOP_KEY?.trim();
if (shopKey) names[privateKeyToAccount((shopKey.startsWith('0x') ? shopKey : `0x${shopKey}`) as `0x${string}`).address.toLowerCase()] = 'Practice shop';
const csv = auditCsv('base-sepolia');
// The log goes in as one quoted string, so commas and quotation marks inside a reason survive.
const snapshot = JSON.stringify(csv);
const liveUrl = process.env.PUBLIC_URL?.trim() ? `${process.env.PUBLIC_URL.trim().replace(/\/$/, '')}/api/public/audit.csv` : '';

const md = (text: string) => ({ cell_type: 'markdown', metadata: {}, source: text.split('\n').map((l, i, a) => (i < a.length - 1 ? l + '\n' : l)) });
const code = (text: string) => ({ cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: text.split('\n').map((l, i, a) => (i < a.length - 1 ? l + '\n' : l)) });

const cells = [
  md(`# Read the treasurer's trail

The treasurer is an AI agent with a wallet on **Base Sepolia**, a test network. The dollars here are test USDC, which is free and worth nothing, and that is why you are allowed to play with it.

Every payment it made is on a public ledger. This notebook reads that ledger straight from a free public node. It needs no API key and no sign-up.

Run each cell in order with **Shift + Enter**.`),
  code(`import io, time
import requests
import pandas as pd

AGENT = "${address}"                                   # the treasurer's wallet on Base Sepolia
USDC = "${net.usdc}"      # test USDC on Base Sepolia
NODES = ["https://base-sepolia-rpc.publicnode.com", "https://base-sepolia.drpc.org", "https://base-sepolia.gateway.tenderly.co"]
LOOKBACK_HOURS = 6        # how far back to read. Blocks on Base arrive every 0.2 seconds
DAILY_BUDGET = ${formatUsdc(LIMITS.dailyBudgetMicro)}
CAP = ${formatUsdc(LIMITS.capMicro)}
NAMES = ${JSON.stringify(names, null, 4)}
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"   # the Transfer event every token emits

def ask(node, method, params):
    r = requests.post(node, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, timeout=30)
    j = r.json()
    if "error" in j:
        raise RuntimeError(j["error"].get("message", "node error"))
    return j["result"]

def usdc_transfers(address, hours=LOOKBACK_HOURS):
    """Every USDC transfer in or out of an address, read straight from a public node. No key needed."""
    me = "0x" + address[2:].lower().rjust(64, "0")
    last_error = None
    for node in NODES:
        try:
            head = int(ask(node, "eth_blockNumber", []), 16)
            start = head - int(hours * 3600 * 5)
            logs = []
            for lo in range(start, head + 1, 50_000):          # public nodes answer 50,000 blocks at a time
                hi = min(lo + 49_999, head)
                for topics in ([TRANSFER, me, None], [TRANSFER, None, me]):   # sent by the address, then received by it
                    logs += ask(node, "eth_getLogs", [{"address": USDC, "fromBlock": hex(lo), "toBlock": hex(hi), "topics": topics}])
                    time.sleep(0.1)
            stamps = {}
            for l in logs:                                      # most nodes put the time on the log, and some do not
                if "blockTimestamp" not in l and l["blockNumber"] not in stamps:
                    stamps[l["blockNumber"]] = ask(node, "eth_getBlockByNumber", [l["blockNumber"], False])["timestamp"]
            df = pd.DataFrame([{
                "time": int(l.get("blockTimestamp") or stamps[l["blockNumber"]], 16), "tx": l["transactionHash"],
                "from": "0x" + l["topics"][1][-40:], "to": "0x" + l["topics"][2][-40:],
                "usdc": int(l["data"], 16) / 1e6,
            } for l in logs], columns=["time", "tx", "from", "to", "usdc"]).drop_duplicates(subset=["tx", "from", "to", "usdc"])
            df["time"] = pd.to_datetime(df["time"], unit="s", utc=True)
            df["direction"] = (df["to"].str.lower() == address.lower()).map({True: "in", False: "out"})
            df["counterparty"] = df["from"].where(df["direction"] == "in", df["to"])
            df["who"] = df["counterparty"].str.lower().map(NAMES).fillna(df["counterparty"].str.slice(0, 10))
            print("Read from", node.split("//")[1])
            return df.sort_values("time").reset_index(drop=True)
        except Exception as e:
            last_error = e
    raise RuntimeError(f"No public node answered: {last_error}")

df = usdc_transfers(AGENT)
print(len(df), "USDC transfers found for the treasurer in the last", LOOKBACK_HOURS, "hours")
df.tail(10)`),
  md(`## Question 1. How many payments went out, and what did they add up to?`),
  code(`df.groupby("direction")["usdc"].agg(["count", "sum"])`),
  md(`## Question 2. Who received the most?`),
  code(`out = df[df["direction"] == "out"]
out.groupby("who")["usdc"].agg(["count", "sum"]).sort_values("sum", ascending=False)`),
  md(`## Question 3. How close did the treasurer come to its ${formatUsdc(LIMITS.dailyBudgetMicro)} USDC daily budget?

The budget is a rolling 24 hours. Plot the running total of what went out today against the limit.`),
  code(`today = out[out["time"] >= pd.Timestamp.now(tz="UTC") - pd.Timedelta(hours=24)].copy()
today["running_total"] = today["usdc"].cumsum()
print("Spent in the last 24 hours:", round(today["usdc"].sum(), 2), "of", DAILY_BUDGET, "USDC")
if len(today):
    ax = today.plot(x="time", y="running_total", drawstyle="steps-post", legend=False, figsize=(8, 3.5))
    ax.axhline(DAILY_BUDGET, color="red", linestyle="--")
    ax.set_ylabel("USDC paid out"); ax.set_xlabel(""); ax.set_title("Running total against the daily budget")
else:
    print("Nothing went out in the last 24 hours.")`),
  md(`## The half the blockchain cannot show you

The treasurer keeps its own audit log: every request that reached it, the decision, and the reason. Load it and set it beside the chain data.`),
  code(`AUDIT_CSV_URL = "${liveUrl}"   # the live log, if the presenter has shared an address for it

AUDIT_SNAPSHOT = ${snapshot}

try:
    if not AUDIT_CSV_URL:
        raise ValueError("no live address")
    audit = pd.read_csv(AUDIT_CSV_URL)
    print("Loaded the live audit log:", len(audit), "rows")
except Exception:
    audit = pd.read_csv(io.StringIO(AUDIT_SNAPSHOT))
    print("Loaded the audit log snapshot from this morning:", len(audit), "rows")

decisions = audit[audit["event"] == "decision"]
decisions["decision"].value_counts()`),
  code(`# Every request the treasurer refused, and why. None of these exist on the blockchain.
refused = decisions[decisions["decision"] == "refused"][["at", "payee", "amount_usdc", "reason"]]
print(len(refused), "refused requests in the log, and", len(df[df["direction"] == "out"]), "payments on the chain")
refused.tail(15)`),
  code(`# Side by side: each payment on the chain, matched to the log row that explains it.
paid = audit[audit["event"] == "confirmed"][["tx_hash", "payee", "reason", "source"]]
df.merge(paid, left_on="tx", right_on="tx_hash", how="left")[["time", "direction", "who", "usdc", "reason", "source"]].tail(15)`),
  md(`**Think about it.** If you were this society's auditor and all you had was the blockchain, what would you conclude about how well the treasurer was controlled? What would you ask to see?`),
  md(`### A second opinion

A block explorer is a website that keeps its own copy of the ledger. Ask one for the same transfers and compare the count. On this test network the free explorer API has been missing blocks, so if it shows fewer transfers than the node did, that is the explorer falling behind and not the ledger changing. An analyst should know which source they are reading.`),
  code(`try:
    r = requests.get(f"${net.blockscout}/api/v2/addresses/{AGENT}/token-transfers", params={"type": "ERC-20", "token": USDC}, headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
    print("The explorer API lists", len(r.json().get("items", [])), "transfers, and the node listed", len(df))
except Exception as e:
    print("The explorer API did not answer:", e)`),
];

const notebook = {
  cells,
  metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' }, colab: { provenance: [] } },
  nbformat: 4,
  nbformat_minor: 5,
};

const out = path.join(ROOT, 'notebooks', 'treasurer_trail.ipynb');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(notebook, null, 1));
fs.writeFileSync(path.join(ROOT, 'notebooks', 'audit_snapshot.csv'), csv);
console.log(`Wrote notebooks/treasurer_trail.ipynb for ${address}`);
console.log(`  audit snapshot: ${csv.trim().split('\n').length - 1} rows${liveUrl ? `, live log at ${liveUrl}` : ', no live address (set PUBLIC_URL to add one)'}`);
console.log('  Upload the .ipynb to Google Drive, open it in Colab, and share that link through the QR code.');
