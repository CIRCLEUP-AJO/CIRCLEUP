/**
 * Indexer projection of the contract's round progression (#1033).
 *
 * Replays the event XDR pinned by
 * contracts/circle/tests/round_progression_tests.rs through the real
 * `routeEvent` handlers, then builds the round records served by
 * GET /circles/:address/rounds (`groupCircleRounds`) after every step and
 * compares them with the contract's own current-round read.
 *
 * No database or RPC is needed: the handlers' SQL is applied to in-memory rows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { scValToNative, xdr, StrKey, type SorobanRpc } from "@stellar/stellar-sdk";
import type { PoolClient } from "pg";

// ./config validates these at import time; nothing here connects to them.
const placeholder = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
process.env.DATABASE_URL ||= "postgresql://localhost:5432/circleup_test";
process.env.STELLAR_RPC_URL ||= "http://localhost:8000";
process.env.CIRCLE_FACTORY_ADDRESS ||= placeholder(20);
process.env.REPUTATION_ADDRESS ||= placeholder(21);
process.env.USDC_ADDRESS ||= placeholder(22);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { routeEvent } = require("./indexer") as typeof import("./indexer");
import { groupCircleRounds } from "./groupRounds";

interface Step {
  action: string;
  ledger: number;
  status: string;
  current_round: string | null;
  events: { topics: string[]; data: string }[];
}
const trace: { circle: string; members: string[]; steps: Step[] } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../../contracts/fixtures/lifecycle/round-progression.json"),
    "utf8",
  ),
);
const scVal = (hex: string) => xdr.ScVal.fromXDR(hex, "hex");

type Row = Record<string, any>;

/** Applies the handlers' SQL to memory; throws on any statement it doesn't know. */
function memoryDb() {
  const circle: Row = {};
  const payouts: Row[] = [];
  const contributions: Row[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    const insert = /^INSERT INTO (\w+) \(([^)]+)\) VALUES \(([^)]+)\)/.exec(text);
    const update = /^UPDATE circles SET (current_round|status) = (\$1|'\w+')/.exec(text);
    if (insert && ["circles", "payouts", "contributions"].includes(insert[1])) {
      const values = insert[3].split(",").map((v) => v.trim());
      const row: Row = {};
      insert[2].split(",").forEach((column, i) => {
        const v = values[i];
        row[column.trim()] = v.startsWith("$")
          ? params[Number(v.slice(1)) - 1]
          : v.startsWith("'") ? v.slice(1, -1) : Number(v);
      });
      if (insert[1] === "circles") Object.assign(circle, row);
      else (insert[1] === "payouts" ? payouts : contributions).push(row);
    } else if (update) {
      circle[update[1]] = update[2] === "$1" ? params[0] : update[2].slice(1, -1);
    } else if (!/^(INSERT INTO|UPDATE) circle_members /.test(text)) {
      throw new Error(`roundProgression.test: unhandled SQL: ${text}`);
    }
    return { rows: [], rowCount: 1 };
  };
  return { circle, payouts, contributions, client: { query } as unknown as PoolClient };
}

test("indexed rounds follow the contract from initialization to the final payout", async () => {
  const { members, circle: address, steps } = trace;
  const db = memoryDb();
  let paid = 0;

  for (const step of steps) {
    for (const [i, e] of step.events.entries()) {
      const routed = routeEvent({
        id: `${step.ledger}-0-${i}`,
        type: "contract",
        ledger: step.ledger,
        txHash: `${step.action}-${i}`,
        contractId: address,
        topic: e.topics.map(scVal),
        value: scVal(e.data),
      } as unknown as SorobanRpc.Api.EventResponse);
      assert.ok(routed, `${step.action}: event ${i} must be projected`);
      await routed.handler(db.client);
    }
    if (step.action.startsWith("payout_")) paid++;

    const api = groupCircleRounds(
      db.circle as any, db.payouts as any, db.contributions as any, [],
    );
    assert.equal(db.circle.status, step.status, step.action);
    assert.deepEqual(
      api.rounds.map((r) => [r.roundIndex, r.recipient, r.contributions.length]),
      members.slice(0, paid).map((m, i) => [i, m, members.length]),
      `${step.action}: settled rounds`,
    );
    assert.deepEqual(api.openRounds, [], `${step.action}: no stray rounds`);

    if (step.current_round !== null) {
      const onChain = scValToNative(scVal(step.current_round));
      assert.equal(db.circle.current_round, onChain.round_index, `${step.action}: current round`);
      assert.equal(onChain.recipient, members[db.circle.current_round]);
      if (step.status === "Active") {
        assert.equal(api.currentRound?.roundIndex, onChain.round_index);
        assert.equal(api.currentRound?.contributions.length, onChain.contributions_received);
      }
    } else {
      // Completed: the cursor rests at total_rounds and exposes no phantom round.
      assert.equal(db.circle.current_round, db.circle.total_rounds);
      assert.equal(api.currentRound, null);
    }
  }

  assert.equal(paid, members.length);
  assert.equal(steps[steps.length - 1].current_round, null);
});
