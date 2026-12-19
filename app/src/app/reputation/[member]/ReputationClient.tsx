"use client";

<<<<<<< HEAD
import { indexerFetch } from "@/lib/indexerFetch";
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
import { useState, useEffect, useCallback } from "react";
import { indexerEndpoint, shortAddress } from "@/lib/config";
import { ReputationBadge, ReputationLegend } from "@/components/ReputationBadge";
import { isCanonicalStellarAddress } from "@/lib/address";
// Issue #513: ReputationResponse is now the shared type from circleTypes.ts.
// parseReputationResponse validates the raw JSON at the network boundary
// instead of the previous bare `as ReputationResponse` cast.
import { type ReputationResponse, parseReputationResponse } from "@/lib/circleTypes";
<<<<<<< HEAD
import { classifyFreshness, formatSourceLabel } from "@/lib/fieldSource";
import { REPUTATION_MSGS } from "@/lib/messages";
import {
  type ReputationDataSource,
  type ScoreState,
  type HistoryState,
  describeScoreState,
  describeHistoryState,
} from "@/lib/reputationDataSource";
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

// ─── Reputation event naming & total score semantics ──────────────────────────
//
// Issue #565: the indexer emits reputation events whose `type` field is a
// free-form string. Historically the UI rendered that raw string verbatim,
// which produced inconsistent, ambiguous labels (e.g. "tip_received" vs
// "Tip Received" vs "tip") and made the running total impossible to audit.
//
// We normalise the raw event type to a canonical, human-readable label and
// expose a single, well-defined total. The total is the sum of the signed
// `delta` of every event; it is NOT the sum of the displayed magnitudes, so a
// negative event (e.g. a slash) correctly reduces the total. This keeps the
// displayed total consistent with the on-chain reputation score.

/** Canonical reputation event kinds, in the order they are documented. */
export type ReputationEventKind =
  | "tip_received"
  | "tip_sent"
  | "slash"
  | "bonus"
  | "unknown";

/** Human-readable labels for each canonical event kind. */
const EVENT_LABELS: Record<ReputationEventKind, string> = {
  tip_received: "Tip received",
  tip_sent: "Tip sent",
  slash: "Slash",
  bonus: "Bonus",
  unknown: "Other activity",
};

/**
 * Normalise a raw indexer event type into a canonical kind.
 *
 * The indexer has emitted several spellings over time (snake_case, kebab-case,
 * and spaced variants). Mapping them here keeps the UI stable and unambiguous
 * regardless of which spelling the indexer currently uses.
 */
export function normaliseEventKind(raw: string): ReputationEventKind {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  switch (key) {
    case "tip_received":
    case "tipreceived":
    case "received_tip":
      return "tip_received";
    case "tip_sent":
    case "tipsent":
    case "sent_tip":
      return "tip_sent";
    case "slash":
    case "slashed":
    case "penalty":
      return "slash";
    case "bonus":
    case "reward":
      return "bonus";
    default:
      return "unknown";
  }
}

/** Human-readable label for a raw event type. */
export function eventLabel(raw: string): string {
  return EVENT_LABELS[normaliseEventKind(raw)];
}

/**
 * Compute the reputation total from a list of events.
 *
 * The total is the signed sum of every event's `delta`. Events with a
 * non-finite delta are ignored rather than poisoning the total with NaN, so a
 * single malformed event cannot silently blank out the whole score.
 */
export function computeTotal(events: ReadonlyArray<{ delta: number }>): number {
  return events.reduce(
    (sum, e) => (Number.isFinite(e.delta) ? sum + e.delta : sum),
    0,
  );
}

// ─── Data fetching ────────────────────────────────────────────────────────────

type FetchResult =
  | { ok: true; data: ReputationResponse }
  | {
      ok: false;
      reason:
        | "not_found"
        | "network"
        | "unknown"
        | "aborted"
        | "indexer_outage"
        | "misconfigured"
        | "malformed";
    };

async function fetchReputation(member: string, signal?: AbortSignal): Promise<FetchResult> {
  // Validate the route param before making any network request. A malformed
  // address (e.g. from a manually typed URL) would otherwise reach the indexer
  // and return a 404 that looks indistinguishable from "no activity yet".
  if (!isCanonicalStellarAddress(member)) {
    return { ok: false, reason: "not_found" };
  }
<<<<<<< HEAD
  // A misconfigured NEXT_PUBLIC_INDEXER_URL must not fall through to indexerFetch():
=======
  // A misconfigured NEXT_PUBLIC_INDEXER_URL must not fall through to fetch():
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // a scheme-less value is a relative URL here, so the request would hit this
  // Next app, 404, and render "No reputation record found" for a real member.
  const url = indexerEndpoint(["reputation", member]);
  if (url === null) return { ok: false, reason: "misconfigured" };
  try {
<<<<<<< HEAD
    const res = await indexerFetch(url, {
=======
    const res = await fetch(url, {
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      cache: "no-store",
      signal,
    });
    if (res.status === 404) return { ok: false, reason: "not_found" };
    if (res.status === 503) return { ok: false, reason: "indexer_outage" };
    if (!res.ok) return { ok: false, reason: "unknown" };
    // Issue #513: validate the response shape before returning it as typed data.
    // Structural errors return "malformed" so the UI displays explicit error messaging.
    const rawJson = await res.json();
    const parsed = parseReputationResponse(rawJson);
    if (!parsed) return { ok: false, reason: "malformed" };
    return { ok: true, data: parsed };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, reason: "aborted" };
    }
    return { ok: false, reason: "network" };
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ReputationClient({ member }: { member: string }) {
  const [result, setResult] = useState<FetchResult | undefined>(
    // undefined = loading
    undefined,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  // Tracks successful manual refreshes to announce completion to screen readers.
  // Increments on each successful manual refresh; the sr-only live region uses
  // this as a key so it remounts (and re-announces) on every new refresh.
  const [refreshCount, setRefreshCount] = useState(0);

  const load = useCallback(
    async (isManual = false, signal?: AbortSignal) => {
      if (isManual) setRefreshing(true);
      const fetched = await fetchReputation(member, signal);
      if (signal?.aborted) return;
      setResult(fetched);
      setLastRefreshed(new Date());
      if (isManual) {
        setRefreshing(false);
        if (fetched.ok) setRefreshCount((c) => c + 1);
      }
    },
    [member],
  );

  // Initial fetch on mount; cancel on unmount or member change
  useEffect(() => {
    const controller = new AbortController();
    load(false, controller.signal);
    return () => controller.abort();
  }, [load]);

  // ── Loading state ────────────────────────────────────────────────────────────

  if (result === undefined) {
    return (
      <div
        className="text-center py-16 text-slate-500"
        role="status"
        aria-label="Loading reputation data"
      >
        <div
          className="inline-block w-8 h-8 border-4 border-slate-200 border-t-brand-600 rounded-full animate-spin mb-4"
          aria-hidden="true"
        />
<<<<<<< HEAD
        <p className="text-sm">{REPUTATION_MSGS.loading}</p>
=======
        <p className="text-sm">Loading reputation…</p>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      </div>
    );
  }

  // ── Error states ─────────────────────────────────────────────────────────────

  if (!result.ok) {
    // Aborted fetches (navigation away then back) should not show error UI
    if (result.reason === "aborted") return null;

    if (result.reason === "not_found") {
      return (
        <div className="text-center py-16 text-slate-500">
          <div className="text-4xl mb-3" aria-hidden="true">🔍</div>
<<<<<<< HEAD
          <p className="font-medium text-slate-800">{REPUTATION_MSGS.noRecord}</p>
          <p className="text-sm mt-1 text-slate-500">
            {REPUTATION_MSGS.noRecordDetail}
=======
          <p className="font-medium text-slate-800">No reputation record found.</p>
          <p className="text-sm mt-1 text-slate-500">
            This address has no on-chain activity in CircleUp yet.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </p>
          <p className="font-mono text-xs text-slate-400 mt-2 break-all max-w-xs mx-auto">
            {member}
          </p>
        </div>
      );
    }

<<<<<<< HEAD
=======
    const errorMessages: Record<string, string> = {
      network: "The reputation service is unreachable. Check your connection and try again.",
      unknown: "An unexpected error occurred loading reputation data.",
      indexer_outage:
        "The indexer is running but currently degraded. Reputation data may be temporarily unavailable. Try again in a few minutes.",
      misconfigured:
        "NEXT_PUBLIC_INDEXER_URL is not set or is not a valid URL. " +
        "Set a valid indexer URL in app/.env.local and restart the server.",
      malformed:
        "Malformed reputation data received from server. The response payload structure is invalid.",
    };
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    // Retrying cannot fix a configuration error, so don't offer it.
    const canRetry = result.reason !== "misconfigured";

    return (
      <div className="text-center py-16 text-slate-500">
        <div className="text-4xl mb-3" aria-hidden="true">⚠️</div>
        <p className="font-medium text-slate-800">Could not load reputation</p>
        <p className="text-sm mt-1 text-slate-500">
<<<<<<< HEAD
          {REPUTATION_MSGS.fetchErrors[result.reason] ?? REPUTATION_MSGS.fetchErrors.unknown}
=======
          {errorMessages[result.reason] ?? errorMessages.unknown}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        </p>
        {canRetry && (
          <button
            onClick={() => load(true)}
            disabled={refreshing}
            className="mt-4 text-sm text-brand-600 hover:underline disabled:opacity-50"
          >
<<<<<<< HEAD
            {refreshing ? REPUTATION_MSGS.refreshing : REPUTATION_MSGS.retryLabel}
=======
            {refreshing ? "Retrying…" : "Try again"}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </button>
        )}
      </div>
    );
  }

  // ── Loaded ───────────────────────────────────────────────────────────────────

  const { data } = result;

  const events = data.events ?? [];
  const total = events.length > 0 ? computeTotal(events) : data.score;
  const isNoRecord = !data.found || (data.score === null && events.length === 0);

<<<<<<< HEAD
  // Issue #697: Classify data freshness from the indexer's updatedAt timestamp.
  // updatedAt is the closest freshness signal available in the reputation response.
  // When absent, freshness is "unknown" — never shown as "current".
  const dataAgeMs = lastRefreshed ? Date.now() - lastRefreshed.getTime() : undefined;
  const freshness = classifyFreshness(data.updatedAt, dataAgeMs, 120_000);
  const sourceLabel = formatSourceLabel("indexer", freshness);

  // Issue #131: Derive the discriminated score/history states from the shared
  // data-source helper so the UI can distinguish a verified zero from a failed
  // read, and an empty indexed history from unavailable history.
  const dataSource: ReputationDataSource = {
    score: data.score,
    events: data.events,
    found: data.found,
    updatedAt: data.updatedAt,
    scoreReadFailed: data.scoreReadFailed === true,
    historyUnavailable: data.historyUnavailable === true,
  };
  const scoreState: ScoreState = describeScoreState(dataSource);
  const historyState: HistoryState = describeHistoryState(dataSource);
  const scoreFreshness = classifyFreshness(data.updatedAt, dataAgeMs, 120_000);
  const historyFreshness = scoreFreshness;

=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  return (
    <div className="max-w-xl mx-auto space-y-6">
      {/*
        Screen-reader announcement for manual refresh completion.
      */}
      {refreshCount > 0 && (
        <span
          key={refreshCount}
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {isNoRecord
            ? "Reputation data updated. No reputation record recorded yet."
            : `Reputation data updated. Total score: ${total}.`}
        </span>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reputation</h1>
          <p
            className="font-mono text-sm text-slate-500 mt-1 break-all"
            aria-label={`Member address: ${member}`}
          >
            {member}
          </p>
        </div>

<<<<<<< HEAD
        {/* Refresh button + source/freshness label */}
=======
        {/* Refresh button */}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        <div className="shrink-0 text-right">
          <button
            onClick={() => load(true)}
            disabled={refreshing}
            aria-label="Refresh reputation data"
            className="inline-flex items-center gap-1.5 text-sm text-brand-600 hover:underline disabled:opacity-50"
          >
<<<<<<< HEAD
            {refreshing ? REPUTATION_MSGS.refreshing : REPUTATION_MSGS.refreshLabel}
=======
            {refreshing ? "Refreshing…" : "Refresh"}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </button>
          {lastRefreshed && (
            <p className="text-xs text-slate-400 mt-1">
              Updated {lastRefreshed.toLocaleTimeString()}
            </p>
          )}
<<<<<<< HEAD
          {/* Issue #697: Show data source and freshness so users know this data
              may lag the chain. Missing freshness is shown as "unknown freshness",
              never as "current". */}
          <p
            className="text-xs text-slate-400 mt-0.5"
            title="Where this data comes from and how current it is"
            aria-label={`Data source: Indexed. Freshness: ${freshness}.`}
          >
            {sourceLabel}
          </p>
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        </div>
      </div>

      {/* State display card */}
<<<<<<< HEAD
      {scoreState.kind === "unavailable" ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-center space-y-3">
          <div className="text-3xl" aria-hidden="true">⚠️</div>
          <h2 className="text-lg font-semibold text-red-800">
            Reputation score unavailable
          </h2>
          <p className="text-sm text-red-700 max-w-md mx-auto">
            The on-chain reputation score could not be read. This is not the same
            as a zero score — the value is unknown right now.
          </p>
          <p className="text-xs text-red-600">
            Source: Live (RPC) · Freshness: unavailable
          </p>
        </div>
      ) : scoreState.kind === "zero" ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-3">
          <div className="text-3xl" aria-hidden="true">🌱</div>
          <h2 className="text-lg font-semibold text-slate-800">
            Verified zero score
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            The on-chain reputation contract returned a score of 0 for this
            address. This is a verified zero, not a failed read.
          </p>
          <div className="pt-2 flex justify-center">
            <ReputationBadge score={0} />
          </div>
          <p className="text-xs text-slate-400">
            Source: Live (RPC) · Freshness: {scoreFreshness}
          </p>
        </div>
      ) : isNoRecord ? (
=======
      {isNoRecord ? (
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-3">
          <div className="text-3xl" aria-hidden="true">🌱</div>
          <h2 className="text-lg font-semibold text-slate-800">No Reputation Record Yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {data.detail ??
              "This address has no on-chain reputation record or circle participation history on CircleUp yet."}
          </p>
          <div className="pt-2 flex justify-center">
            <ReputationBadge score={null} />
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center">
<<<<<<< HEAD
          <p className="text-sm text-slate-500">{REPUTATION_MSGS.scoreDescription}</p>
=======
          <p className="text-sm text-slate-500">Total reputation score</p>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          <p
            className="text-4xl font-bold text-slate-900 mt-1"
            aria-label={`Total reputation score: ${total}`}
          >
            {total ?? 0}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {events.length > 0
<<<<<<< HEAD
              ? REPUTATION_MSGS.scoreByEvents
              : REPUTATION_MSGS.scoreByContract}
          </p>
          {/* Issue #131: provenance badge on the score card. The score is an
              on-chain read; freshness reflects the indexer's last processed event. */}
          <p
            className="text-xs text-slate-300 mt-1"
            title="Where this score comes from. Indexed data may lag the chain by one or more ledgers."
          >
            <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700 font-medium mr-1">
              Live (RPC)
            </span>
            <span>Freshness: {scoreFreshness}</span>
=======
              ? "Signed sum of all reputation events."
              : "On-chain reputation score recorded by contract."}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </p>
        </div>
      )}

      {/* Event list */}
      <div>
<<<<<<< HEAD
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-slate-700">
            {REPUTATION_MSGS.eventsHeading}
          </h2>
          {/* Issue #131: provenance badge on the history section. History is
              indexed data, not the contract's authorization source. */}
          <p
            className="text-xs text-slate-400"
            title="History is indexed from on-chain events. It may lag the chain and is not the contract's authorization source."
          >
            <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-sky-700 font-medium mr-1">
              Indexed
            </span>
            <span>Freshness: {historyFreshness}</span>
          </p>
        </div>
        {historyState.kind === "unavailable" ? (
          <p className="text-sm text-red-600">
            History unavailable — the indexer could not be reached. This is not
            the same as having no activity.
          </p>
        ) : historyState.kind === "stale" ? (
          <p className="text-sm text-amber-600">
            History may lag the chain — the indexer has not processed recent
            events. Showing the last known activity.
          </p>
        ) : historyState.kind === "empty" ? (
          <p className="text-sm text-slate-500">{REPUTATION_MSGS.noEvents}</p>
=======
        <h2 className="text-sm font-semibold text-slate-700 mb-2">
          Reputation events
        </h2>
        {events.length === 0 ? (
          <p className="text-sm text-slate-500">No reputation events recorded.</p>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {events.map((event, i) => (
              <li
                key={`${event.type}-${i}`}
                className="flex items-center justify-between px-4 py-3"
              >
                <span className="text-sm text-slate-700">
                  {eventLabel(event.type)}
                </span>
                <span
                  className={
                    event.delta >= 0
                      ? "text-sm font-medium text-emerald-600"
                      : "text-sm font-medium text-red-600"
                  }
                >
                  {event.delta >= 0 ? `+${event.delta}` : event.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Badge + legend */}
      <div className="flex flex-col items-center gap-3">
<<<<<<< HEAD
        {scoreState.kind === "value" && <ReputationBadge score={total} />}
=======
        {!isNoRecord && <ReputationBadge score={total} />}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        <ReputationLegend />
      </div>
    </div>
  );
}
