<<<<<<< HEAD
"use client";
import { indexerFetch } from "@/lib/indexerFetch";
=======
﻿"use client";
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
import { useState, useEffect, useRef, useCallback } from "react";
import { Address, xdr } from "@stellar/stellar-sdk";
import { getWalletAddress, invokeContract, type LocalCancelResult } from "@/lib/stellar";
import { shortAddress, formatUsdc, indexerEndpoint, getExplorerLink, ACTIVE_NETWORK, NETWORK_PASSPHRASE } from "@/lib/config";
<<<<<<< HEAD
import { previewDefaultPenalty, PENALTY_RULE_TEXT } from "@/lib/penalty";
import { leaseKey, tryAcquireLease, releaseLease } from "@/lib/actionLease";
import { subscribeIndexerUpdates } from "@/lib/indexerUpdates";
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
import { parseMemberRows } from "@/lib/members";
import { isSorobanContractId } from "@/lib/address";
import { parseContractError, userMessageForError, type ContractAppError } from "@/lib/contractErrors";
import {
  buildAppSnapshot,
  computeActionEligibility,
<<<<<<< HEAD
  isDeadlinePassedByLedger,
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  isGateBlocked,
  type NetworkCheckState,
} from "@/lib/gating";
import {
  checkNetworkMismatch,
  describeNetworkMismatch,
  type NetworkMismatchResult,
} from "@/lib/walletCapabilities";
import { ReputationBadge } from "@/components/ReputationBadge";
import { DiagnosticsPanel } from "@/components/DiagnosticsPanel";
<<<<<<< HEAD
import { observeWalletChanges } from '@/lib/walletIdentity';
import { useDeploymentVerified, deploymentVerified } from '@/lib/deploymentState';
import clsx from "clsx";
import { classifyFreshness, formatSourceLabel } from "@/lib/fieldSource";
import {
  TX_LOADING,
  TX_SUCCESS,
  txDefaultSuccess,
  invalidCircleAddress,
  DATA_STATE_MSGS,
} from "@/lib/messages";
// GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Shared response contracts (Issue #513) GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
import clsx from "clsx";
// ΓöÇΓöÇΓöÇ Shared response contracts (Issue #513) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
//
// All circle API types and runtime parsers now live in lib/circleTypes.ts,
// which is the single source of truth for the app layer. They mirror the
// canonical Api* types in sdk/src/types.ts.
import {
  type CircleMember,
  type ContributionRecord,
  type DefaultRecord,
  type CircleRound,
  type CircleState,
  type CircleDetailData,
  parseCircleRow,
  parseCircleState,
  parseCircleRound,
  parsePendingDefault,
  parseRoundsResponse,
} from "@/lib/circleTypes";

// Re-export the types that page.tsx and test files import directly from this module.
export type { CircleMember, ContributionRecord, DefaultRecord, CircleRound, CircleState, CircleDetailData };
// CirclePendingDefault was a distinct interface in the old code; it is now
// identical to DefaultRecord (both are { member_address, penalty }) and unified
// under PendingDefault in circleTypes.ts. The alias keeps downstream imports
// building without changes.
export type { PendingDefault as CirclePendingDefault } from "@/lib/circleTypes";
<<<<<<< HEAD

// --- Feature panels (Issues: join intro, timeline, member round summary) ------
import { buildJoinIntroContent } from "@/lib/joinIntro";
import { JoinIntroBanner } from "@/components/JoinIntroBanner";
import { CircleActivityTimeline } from "@/components/CircleActivityTimeline";
import { computeMemberRoundSummary } from "@/lib/memberRoundSummary";
import { MemberRoundSummary } from "@/components/MemberRoundSummary";

// --- Extracted sub-components --------------------------------------------------
import { RoundDeadlineStatus } from "@/components/RoundDeadlineStatus";
import { PartialDataBanner } from "@/components/PartialDataBanner";
import { StaleDataBanner } from "@/components/StaleDataBanner";
import { MemberListFallback } from "@/components/MemberListFallback";
import { RoundCard } from "@/components/RoundCard";
import { ContributionStatusBadge } from "@/components/ContributionStatusBadge";
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

import { WorkflowBanner } from "@/components/WorkflowBanner";
import { useAnnouncer, ANNOUNCEMENTS } from "@/lib/useAnnouncer";
import { CopyControl } from "@/components/CopyControl";
import { getStatusPresentation, isKnownStatus } from "@/lib/circleStatus";
interface Props {
  circleAddress: string;
  circleData: CircleDetailData;
}

<<<<<<< HEAD

import type { ActionKey, SuccessState, RefreshState, WalletLoadState, ContributionReceipt, DefaultConfirmState, CopyState } from "@/lib/circleDetailState";
export type { DataReadiness } from "@/lib/circleDetailState";
export { computeDataReadiness } from "@/lib/circleDetailState";
export { DEADLINE_MAX_DATA_AGE_MS as MAX_DATA_AGE_MS } from "@/lib/deadline";
import { isRetryableError } from "@/lib/circleDetailState";

// GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ WorkflowBanner GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
//
// Issue #497: Inline workflow explanations for join and contribute actions.
//
// The banner contextualises the action buttons so users understand:
//   GÃ¯Â¿Â½Ã¯Â¿Â½ What the action does (semantics, not just the button label)
//   GÃ¯Â¿Â½Ã¯Â¿Â½ What will happen on-chain (collateral, pot pooling, rotation)
//   GÃ¯Â¿Â½Ã¯Â¿Â½ What the outcome will be for them personally
//   GÃ¯Â¿Â½Ã¯Â¿Â½ Any prerequisites they need to be aware of
//
// Each case is distinct and complete. The banners are intentionally verbose GÃ¯Â¿Â½Ã¯Â¿Â½
// a savings-circle user may be new to on-chain protocols and needs more than
// a one-liner to make an informed decision about locking real funds.


// GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ getMemberContributionStatus GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
//
// Issue #498: Improve member contribution state display in rotation order.
//
// The previous implementation relied solely on member.total_contributions,
// a cumulative counter that only updates after the indexer fully processes a
// round. This caused two display bugs:
//
//   1. A member who contributed in round N but whose counter hadn't been
//      incremented yet (indexer lag) showed as "pending" incorrectly.
//   2. A member whose counter overflowed or was reset could show as "pending"
//      for a round they genuinely hadn't contributed to yet.
//
// Fix: when the authoritative currentRound.contributions list is available,
// use it as the primary source of truth. Fall back to the total_contributions
// counter only when currentRound is absent (partial data).
//
// The payout_order === currentRound check is preserved: the current recipient
// is not expected to contribute (they receive the pot) so their row should
// show "waiting" rather than a misleading "pending" badge.


import { getMemberContributionStatus } from "@/lib/circleDetailHelpers";

export async function fetchCircleData(
  circleAddress: string,
  signal?: AbortSignal,
): Promise<RefreshResult> {
  const circleUrl = indexerEndpoint(["circles", circleAddress]);
  const roundsUrl = indexerEndpoint(["circles", circleAddress, "rounds"]);
  if (circleUrl === null || roundsUrl === null) {
    return { ok: false, error: "misconfigured" };
  }

  let circleRes: Response;
  let roundsRes: Response;

  try {
    [circleRes, roundsRes] = await Promise.all([
      indexerFetch(circleUrl, { cache: "no-store", signal }),
      indexerFetch(roundsUrl, { cache: "no-store", signal }),
    ]);
  } catch (err) {
    // AbortError is not a real failure GÃ¯Â¿Â½Ã¯Â¿Â½ the component unmounted during refresh
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "network" };
    }
    return { ok: false, error: "network" };
  }

  if (circleRes.status === 404) return { ok: false, error: "not_found" };
  if (!circleRes.ok) return { ok: false, error: "server" };

  let circleJson: Record<string, unknown>;
  let roundsJson: Record<string, unknown>;

  try {
    circleJson = (await circleRes.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "server" };
  }

  try {
    roundsJson = roundsRes.ok
      ? ((await roundsRes.json()) as Record<string, unknown>)
      : { rounds: [], openRounds: [], pendingDefaults: [], currentRound: null };
  } catch {
    roundsJson = { rounds: [], openRounds: [], pendingDefaults: [], currentRound: null };
  }

  if (typeof circleJson.circle !== "object" || circleJson.circle === null) {
    return { ok: false, error: "server" };
  }

  // Issue #496 / #513: Use type-safe parsers instead of unsafe `as` casts.
  const circleState = parseCircleState(circleJson.circle);
  if (!circleState) {
    return { ok: false, error: "server" };
  }

  // Members go through the shared all-or-nothing parser (lib/circleTypes.ts) that
  // the server page also uses. A per-row filter is wrong here twice over: the
  // indexer's /circles/:address rows carry no total_contributions and a null
  // reputation_score for members without a reputation row, so a strict per-row
  // check drops every real row; and dropping any single row would shift later
  // members into the wrong payout slot.
  const members = parseMemberRows(circleJson.members);

  // parseRoundsResponse handles all four fields (rounds, openRounds,
  // pendingDefaults, currentRound) with the same null-safe, drop-malformed-rows
  // strategy used by every other parser.
  const roundsPayload = parseRoundsResponse(roundsJson);

  return {
    ok: true,
    fetchedAtMs: Date.now(),
    data: {
      circle: circleState,
      members,
      rounds: roundsPayload.rounds,
      openRounds: roundsPayload.openRounds,
      pendingDefaults: roundsPayload.pendingDefaults,
      latestLedger:
        typeof circleJson.latestLedger === "number"
          ? circleJson.latestLedger
          : null,
      // checkpointTime: ISO-8601 timestamp the indexer embeds to indicate when
      // it last durably processed a ledger. Absent from older indexer versions Ã¯Â¿Â½
      // callers must treat null as "unknown freshness", never as healthy.
      checkpointTime:
        typeof circleJson.checkpointTime === "string" && circleJson.checkpointTime.trim() !== ""
          ? circleJson.checkpointTime
          : null,
      currentRound: roundsPayload.currentRound,
    },
  };
}

// GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Main client component GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½

export function CircleDetailClient({ circleAddress, circleData }: Props) {
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Wallet load state GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
// ΓöÇΓöÇΓöÇ Action key type ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

type ActionKey = "join" | "contribute" | "payout" | "default" | "close";
type ReviewAction = Exclude<ActionKey, "default">;

interface ActionReviewState {
  action: ReviewAction;
  args: xdr.ScVal[];
  memberAddress: string;
  circleStatus: string;
  roundIndex: number;
  roundAmount: string;
  memberCount: number;
  payoutAmount: string;
  recipientAddress: string | null;
  remainingCollateral: string;
}

// ΓöÇΓöÇΓöÇ Success state shape ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface SuccessState {
  message: string;
  txHash?: string;
}

// ΓöÇΓöÇΓöÇ Data-refresh state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// "idle"      ΓÇö no refresh in flight.
// "refreshing" ΓÇö post-action background refresh is running.
// "error"     ΓÇö refresh failed after a successful action; data may be stale.

type RefreshState = "idle" | "refreshing" | "error";

// ΓöÇΓöÇΓöÇ Wallet load state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Distinct from walletAddress === null, which conflates "still loading" with
// "genuinely not connected". Action buttons must not render until we know
// definitively which case we're in.
//
// "loading"     ΓÇö getWalletAddress() has not resolved yet.
// "connected"   ΓÇö wallet is installed and an address was returned.
// "disconnected" ΓÇö wallet is installed but no address (not connected).
// "not_installed" ΓÇö Freighter extension is absent.

type WalletLoadState = "loading" | "connected" | "disconnected" | "not_installed";

// ΓöÇΓöÇΓöÇ Data completeness state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Tracks whether the data passed in (or updated via refresh) has all fields
// required for safe action-gating. This is separate from network errors ΓÇö it
// describes the *content* of a successful response.
//
// "ready"     ΓÇö all required fields are present and non-empty.
// "partial"   ΓÇö data is present but some fields are missing (members[], latestLedger,
//               currentRound). Actions are blocked until a refresh fills the gaps.
// "stale"     ΓÇö the data was last fetched more than MAX_DATA_AGE_MS ago.
//               The user sees a banner and must explicitly refresh.
// "refreshing" ΓÇö a manual refresh is in flight (data from prop is kept visible).

export type DataReadiness = "ready" | "partial" | "stale" | "refreshing";

// ΓöÇΓöÇΓöÇ Contribution receipt ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface ContributionReceipt {
  amount: string;
  roundIndex: number;
  txHash: string;
  explorerUrl: string | null;
}

// ΓöÇΓöÇΓöÇ Default confirmation ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface DefaultConfirmState {
  memberAddress: string;
  roundIndex: number;
}

// ΓöÇΓöÇΓöÇ Copy feedback ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

type CopyState = "idle" | "success" | "error";

// ΓöÇΓöÇΓöÇ Constants ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Re-exported from lib/deadline.ts so the page-level staleness threshold and
// the deadline display model share a single source of truth.
export { DEADLINE_MAX_DATA_AGE_MS as MAX_DATA_AGE_MS } from "@/lib/deadline";

// ΓöÇΓöÇΓöÇ Helpers ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

/**
 * Compute the data readiness from the current data snapshot and the timestamp
 * at which data was last successfully fetched.
 *
 * "ready"   ΓÇö members loaded, latestLedger known, currentRound available (or
 *             circle is not Active so currentRound is not required).
 * "partial" ΓÇö members empty OR (circle is Active AND currentRound is null).
 *
 * Staleness is checked separately against fetchedAtMs in the render path.
 */
export function computeDataReadiness(
  data: CircleDetailData,
): "ready" | "partial" {
  // Members are required for all membership-gated actions
  if (data.members.length === 0) return "partial";

  // For an Active circle, currentRound must be present so we can accurately
  // determine who has contributed (avoid the heuristic fallback).
  if (data.circle.status === "Active" && data.currentRound == null) {
    return "partial";
  }

  return "ready";
}

/** Returns true when the error looks like a timeout or network failure worth retrying. */
function isRetryableError(err: string): boolean {
  const lower = err.toLowerCase();
  return (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("connection") ||
    lower.includes("rpc") ||
    lower.includes("temporarily unavailable")
  );
}

// ΓöÇΓöÇΓöÇ Sub-components ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface DeadlineProps {
  deadlineLedger: number | null | undefined;
  latestLedger:   number | null | undefined;
  status: string;
  /** Wall-clock ms when the deadline data was last successfully fetched. */
  fetchedAtMs: number;
  /** ISO-8601 checkpoint timestamp from the indexer. null = absent from response. */
  checkpointTime?: string | null;
}

function RoundDeadlineStatus({
  deadlineLedger,
  latestLedger,
  status,
  fetchedAtMs,
  checkpointTime = null,
}: DeadlineProps) {
  const display = computeDeadlineDisplay({
    deadlineLedger,
    latestLedger,
    status,
    fetchedAtMs,
    checkpointTime,
  });

  // Only tick for fresh data on an Active circle.  Stale or missing data is
  // never presented as a live, precise countdown ΓÇö it stays a static estimate
  // (or is shown as unavailable) so users aren't misled about when a default
  // is permitted.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (status !== "Active" || display.kind !== "fresh") return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [status, display.kind]);

  if (status !== "Active") {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center gap-3">
        <span className="text-xl" aria-hidden="true">ΓÅ▒∩╕Å</span>
        <div>
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">
            Round deadline
          </p>
          <p className="text-sm text-slate-400 mt-0.5">
            {status === "Completed"
              ? "Circle completed"
              : status === "Cancelled"
              ? "Circle cancelled"
              : "Circle not yet active"}
          </p>
        </div>
      </div>
    );
  }

  if (display.kind === "unavailable") {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start gap-3">
        <span className="text-xl mt-0.5" aria-hidden="true">ΓÅ▒∩╕Å</span>
        <div>
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">
            Round deadline
          </p>
          <p className="text-sm text-slate-400 mt-0.5">
            Deadline data not available for this circle
          </p>
          {/* Explicitly report missing checkpoint — absence itself is diagnostic. */}
          <CheckpointAgeRow checkpointTime={display.checkpointTime} />
        </div>
      </div>
    );
  }

  const isStale = display.kind === "stale";
  const { human, isOverdue, urgency, ledgersRemaining } = display;

  const colorMap = {
    green:  "bg-brand-50 border-brand-200 text-brand-800",
    yellow: "bg-amber-50 border-amber-300 text-amber-800",
    red:    "bg-red-50 border-red-300 text-red-800",
  } as const;

  const boxClasses = `border rounded-xl p-4 flex items-start gap-3 ${
    isStale ? "bg-amber-50 border-amber-200 text-amber-800" : colorMap[urgency]
  }`;

  return (
    <div
      className={boxClasses}
      role="status"
      aria-live="polite"
      aria-label={`Round deadline: ${display.label}, ${human}`}
    >
      <span className="text-xl mt-0.5" aria-hidden="true">
        {isOverdue ? "≡ƒöö" : "ΓÅ▒∩╕Å"}
      </span>
      <div className="flex-1">
        <p className="text-xs font-medium uppercase tracking-wide opacity-70">
          {display.label}
        </p>
        <p className="text-lg font-bold mt-0.5 tabular-nums">{human}</p>
        <p className="text-xs opacity-60 mt-0.5">
          Deadline at ledger {deadlineLedger!.toLocaleString()} ┬╖{" "}
          {Math.abs(ledgersRemaining!).toLocaleString()} ledger
          {Math.abs(ledgersRemaining!) !== 1 ? "s" : ""}{" "}
          {isOverdue ? "past deadline" : "remaining"}{" "}
          ┬╖ ~{SECONDS_PER_LEDGER}s per ledger (estimate)
          {isStale
            ? ` ┬╖ indexed data is ${Math.round(
                (display.dataAgeMs ?? 0) / 1000,
              )}s old ΓÇö refresh for an accurate deadline`
            : ""}
        </p>
        {/* Checkpoint age separates ledger distance from approximate processing age.
            Always rendered — if absent the row labels that explicitly. */}
        <CheckpointAgeRow checkpointTime={display.checkpointTime} />
      </div>
    </div>
  );
}

// ─── CheckpointAgeRow ─────────────────────────────────────────────────────────
//
// Shows the indexer processing age alongside the ledger countdown so operators
// can distinguish ledger *distance* from approximate *processing age*.
// When checkpointTime is null the row says so explicitly — absence is a
// diagnostic signal and must never be silently omitted.

function CheckpointAgeRow({ checkpointTime }: { checkpointTime: string | null }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  if (checkpointTime == null) {
    return (
      <p
        className="text-xs opacity-60 mt-1"
        title="The indexer response did not include a checkpointTime field. Processing age is unknown."
      >
        Indexer age: no checkpoint data · source: absent
      </p>
    );
  }

  const parsed = Date.parse(checkpointTime);
  if (isNaN(parsed)) {
    return (
      <p className="text-xs opacity-60 mt-1">
        Indexer age: unparseable timestamp · source: indexer_response
      </p>
    );
  }

  // Clamp to ≥ 0: minor clock skew (indexer clock slightly ahead of client)
  // produces a confusing negative age without this guard.
  const ageSec = Math.max(0, (nowMs - parsed) / 1000);
  const ageStr =
    ageSec < 60
      ? `${Math.round(ageSec)}s ago`
      : ageSec < 3600
      ? `${Math.round(ageSec / 60)}m ago`
      : `${(ageSec / 3600).toFixed(1)}h ago`;

  return (
    <p
      className="text-xs opacity-60 mt-1"
      title={`Checkpoint timestamp: ${checkpointTime}`}
    >
      Indexer age: {ageStr} · source: indexer_response
    </p>
  );
}

// ΓöÇΓöÇΓöÇ Partial data banner ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Shown when data is structurally present but incomplete. Explains why actions
// are locked and provides a Retry button. Distinct from a network/fetch error ΓÇö
// this is "we got a response, but it doesn't have everything we need yet."

interface PartialDataBannerProps {
  data: CircleDetailData;
  onRefresh: () => void;
  isRefreshing: boolean;
}

function PartialDataBanner({ data, onRefresh, isRefreshing }: PartialDataBannerProps) {
  const missing: string[] = [];
  if (data.members.length === 0) missing.push("member list");
  if (data.circle.status === "Active" && data.currentRound == null)
    missing.push("current-round contribution data");

  if (missing.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-amber-50 border border-amber-300 rounded-xl px-5 py-4 flex items-start gap-3 text-sm"
    >
      <span className="text-xl mt-0.5" aria-hidden="true">ΓÅ│</span>
      <div className="flex-1">
        <p className="font-semibold text-amber-800">
          Some data is still loading
        </p>
        <p className="text-amber-700 mt-1">
          The indexer hasn't finished processing this circle yet. Missing:{" "}
          <span className="font-medium">{missing.join(", ")}</span>. Actions are
          disabled until all data is available to prevent unsafe transactions.
        </p>
        <button
          onClick={onRefresh}
          disabled={isRefreshing}
          className="mt-2 text-xs font-medium underline text-amber-800 hover:text-amber-900 disabled:opacity-50"
        >
          {isRefreshing ? "RefreshingΓÇª" : "Refresh now"}
        </button>
      </div>
    </div>
  );
}

// ΓöÇΓöÇΓöÇ Member list fallback ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Rendered inside the Rotation Order card when the indexer returned no usable
// member rows (see parseMemberRows). The indexer writes member rows when the
// circle is created, so an empty list always means "not available", never
// "nobody has joined". One muted placeholder row per expected member keeps
// the card the same height it will have once the rows arrive, and nothing
// here names an address, a payout position, or a contribution status that
// could be mistaken for real data.

/** Upper bound on placeholder rows, whatever member_count the indexer reports. */
const MAX_PLACEHOLDER_ROWS = 20;

function MemberListFallback({ memberCount }: { memberCount: number }) {
  const rows =
    Number.isInteger(memberCount) && memberCount > 0
      ? Math.min(memberCount, MAX_PLACEHOLDER_ROWS)
      : 0;

  return (
    <div>
      <p role="status" className="text-sm text-slate-600 mb-3">
        Member details are not available right now, so the rotation order
        can&apos;t be shown yet.{" "}
        {rows > 0
          ? `This circle has ${memberCount} member${memberCount === 1 ? "" : "s"}; `
          : ""}
        they will appear here once the indexer has them.
      </p>
      {rows > 0 && (
        <ol className="space-y-2" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <li
              key={i}
              className="flex items-center gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-lg border border-dashed border-slate-200"
            >
              <span className="text-slate-300 text-sm w-5 shrink-0 text-right">
                {i + 1}
              </span>
              <span className="text-xs text-slate-400">Member details unavailable</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ΓöÇΓöÇΓöÇ Stale data banner ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Shown when the data is older than MAX_DATA_AGE_MS. Distinct from partial data:
// the data was complete when it arrived, but it's now too old to trust for
// financial operations.

interface StaleDataBannerProps {
  onRefresh: () => void;
  isRefreshing: boolean;
}

function StaleDataBanner({ onRefresh, isRefreshing }: StaleDataBannerProps) {
  return (
    <div
      role="alert"
      className="bg-orange-50 border border-orange-300 rounded-xl px-5 py-4 flex items-start gap-3 text-sm"
    >
      <span className="text-xl mt-0.5" aria-hidden="true">≡ƒòÉ</span>
      <div className="flex-1">
        <p className="font-semibold text-orange-800">Circle data is out of date</p>
        <p className="text-orange-700 mt-1">
          The data on this page is more than 2 minutes old. Actions are disabled
          until you refresh to ensure you're not submitting a transaction based on
          stale state.
        </p>
        <button
          onClick={onRefresh}
          disabled={isRefreshing}
          className="mt-2 text-xs font-medium underline text-orange-800 hover:text-orange-900 disabled:opacity-50"
        >
          {isRefreshing ? "RefreshingΓÇª" : "Refresh now"}
        </button>
      </div>
    </div>
  );
}

// ΓöÇΓöÇΓöÇ WorkflowBanner ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Issue #497: Inline workflow explanations for join and contribute actions.
//
// The banner contextualises the action buttons so users understand:
//   ΓÇó What the action does (semantics, not just the button label)
//   ΓÇó What will happen on-chain (collateral, pot pooling, rotation)
//   ΓÇó What the outcome will be for them personally
//   ΓÇó Any prerequisites they need to be aware of
//
// Each case is distinct and complete. The banners are intentionally verbose ΓÇö
// a savings-circle user may be new to on-chain protocols and needs more than
// a one-liner to make an informed decision about locking real funds.

interface WorkflowBannerProps {
  status: string;
  isMember: boolean;
  walletLoadState: WalletLoadState;
  walletAddress: string | null;
  alreadyContributed: boolean;
  currentRound: number;
  totalRounds: number;
}

function WorkflowBanner({
  status,
  isMember,
  walletLoadState,
  walletAddress,
  alreadyContributed,
  currentRound,
  totalRounds,
}: WorkflowBannerProps) {
  if (status === "Completed" || status === "Cancelled") return null;

  // Don't show a "connect your wallet" banner while still loading ΓÇö it would
  // flash and disappear once the wallet check resolves.
  if (walletLoadState === "loading") return null;

  if (!walletAddress) {
    return (
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">Γä╣∩╕Å</span>
        <div>
          <p className="font-semibold mb-1">Connect your wallet to interact</p>
          <p>
            Use the <strong>Connect Wallet</strong> button in the top-right
            corner to link your Freighter wallet. Once connected, you can join
            this circle (if it is still Pending) or contribute to the current
            round (if it is Active).
          </p>
        </div>
      </div>
    );
  }

  if (status === "Pending" && !isMember) {
    return (
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">≡ƒöÆ</span>
        <div>
          <p className="font-semibold mb-1">How joining works</p>
          <ol className="list-decimal list-inside space-y-1 mt-1">
            <li>
              Click <strong>"Lock Collateral &amp; Join"</strong> below. Your
              Freighter wallet will ask you to sign the transaction.
            </li>
            <li>
              The contract locks{" "}
              <strong>1├ù the round contribution</strong> from your wallet as
              collateral. This secures your spot in the rotation and covers any
              penalty if you miss a round.
            </li>
            <li>
              Your payout order is recorded on-chain at join time and cannot be
              changed later. The circle starts automatically once{" "}
              <strong>all members have joined</strong>.
            </li>
          </ol>
          <p className="mt-2 text-blue-700 text-xs">
            ΓÜá∩╕Å Make sure your wallet has enough USDC to cover the collateral
            before clicking Join.
          </p>
        </div>
      </div>
    );
  }

  if (status === "Pending" && isMember) {
    return (
      <div className="bg-brand-50 border border-brand-200 rounded-xl p-4 text-sm text-brand-800 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">Γ£à</span>
        <div>
          <p className="font-semibold mb-1">You have joined ΓÇö waiting for the circle to start</p>
          <p>
            Your collateral is locked on-chain. The circle will activate
            automatically once all invited members have locked their collateral.
            You will receive the full pot when it is your turn in the rotation ΓÇö
            no further action is needed until the circle goes Active.
          </p>
        </div>
      </div>
    );
  }

  if (status === "Active" && isMember && !alreadyContributed) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">≡ƒÆ░</span>
        <div>
          <p className="font-semibold mb-1">
            Round {currentRound} of {totalRounds} ΓÇö your contribution is due
          </p>
          <ol className="list-decimal list-inside space-y-1 mt-1">
            <li>
              Click <strong>"Contribute Round {currentRound}"</strong> below.
              Your Freighter wallet will ask you to sign the transaction.
            </li>
            <li>
              Your contribution is transferred to the smart contract and pooled
              with the other members&apos; contributions. No individual ΓÇö not
              even the circle organiser ΓÇö can access these funds.
            </li>
            <li>
              Once <strong>all members have contributed</strong>, the full pot
              is automatically paid out to the next member in the rotation. The
              payout is triggered on-chain and does not require any manual step.
            </li>
          </ol>
          <p className="mt-2 text-amber-700 text-xs">
            ΓÜá∩╕Å <strong>Missing a round incurs a penalty</strong> deducted from
            your locked collateral. Contribute before the round deadline shown
            in the countdown below.
          </p>
        </div>
      </div>
    );
  }

  if (status === "Active" && isMember && alreadyContributed) {
    return (
      <div className="bg-brand-50 border border-brand-200 rounded-xl p-4 text-sm text-brand-800 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">Γ£à</span>
        <div>
          <p className="font-semibold mb-1">
            Your round {currentRound} contribution is in
          </p>
          <p>
            Waiting for the remaining members to contribute. Once everyone has
            paid in, the payout will be triggered automatically. You can use the{" "}
            <strong>"Trigger Payout"</strong> button below to initiate it
            manually if all contributions are in but the automatic trigger has
            not fired yet.
          </p>
        </div>
      </div>
    );
  }

  if (status === "Active" && !isMember) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-600 flex gap-3 items-start">
        <span className="text-lg" aria-hidden="true">≡ƒæÇ</span>
        <div>
          <p className="font-semibold mb-1">Observing this circle</p>
          <p>
            This circle is active. You are not a member, but you can watch the
            contribution and payout progress in the Rotation Order section
            below. The <strong>Trigger Payout</strong> button is available to
            anyone ΓÇö member or not ΓÇö once all contributions for the current
            round are in.
          </p>
        </div>
      </div>
    );
  }

  return null;
}

// ΓöÇΓöÇΓöÇ getMemberContributionStatus ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Issue #498: Improve member contribution state display in rotation order.
//
// The previous implementation relied solely on member.total_contributions,
// a cumulative counter that only updates after the indexer fully processes a
// round. This caused two display bugs:
//
//   1. A member who contributed in round N but whose counter hadn't been
//      incremented yet (indexer lag) showed as "pending" incorrectly.
//   2. A member whose counter overflowed or was reset could show as "pending"
//      for a round they genuinely hadn't contributed to yet.
//
// Fix: when the authoritative currentRound.contributions list is available,
// use it as the primary source of truth. Fall back to the total_contributions
// counter only when currentRound is absent (partial data).
//
// The payout_order === currentRound check is preserved: the current recipient
// is not expected to contribute (they receive the pot) so their row should
// show "waiting" rather than a misleading "pending" badge.

function getMemberContributionStatus(
  member: CircleMember,
  currentRound: number,
  status: string,
  /** Authoritative contribution list for the current round (from indexer /rounds endpoint). */
  currentRoundContributions: ContributionRecord[] | null,
): "contributed" | "pending" | "defaulted" | "not_applicable" {
  if (status !== "Active") return "not_applicable";

  // The current recipient receives the pot ΓÇö they are not a contributor this round.
  if (member.payout_order === currentRound) return "not_applicable";

  // Issue #498: prefer the authoritative contributions list when available.
  if (currentRoundContributions !== null) {
    const hasContributed = currentRoundContributions.some(
      (c) => c.member_address === member.member_address,
    );
    if (hasContributed) return "contributed";
    // If they haven't contributed and have at least one default recorded, show
    // "defaulted" so the organiser sees who to mark default against.
    if (member.defaults > 0) return "defaulted";
    return "pending";
  }

  // Fallback when currentRound data is not yet available (partial data state).
  // total_contributions is a cumulative count; a value strictly greater than
  // currentRound means they've contributed at least once in this round.
  if (Number(member.total_contributions) > currentRound) return "contributed";
  if (member.defaults > 0) return "defaulted";
  return "pending";
}

// ΓöÇΓöÇΓöÇ Type-safe parsers for indexer API responses (Issue #496, #513) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// All parsers (parseContributionRecord, parseDefaultRecord, parseCircleRound,
// parsePendingDefault, parseCircleState) have been moved to lib/circleTypes.ts
// and are imported above. This ensures a single implementation is shared by
// both the server page and this client component.

// ΓöÇΓöÇΓöÇ fetchCircleData ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
//
// Shared fetch logic used both by the initial SSR prop and the client-side
// manual refresh. Returns the merged data or an error discriminant.
//
// Error kinds:
//   "not_found" ΓÇö indexer returned 404 (circle does not exist).
//   "network"   ΓÇö fetch threw (offline, DNS failure, CORS).
//   "server"    ΓÇö indexer returned 5xx or non-ok non-404.
//   "misconfigured" ΓÇö NEXT_PUBLIC_INDEXER_URL is unusable; nothing was fetched.
//                 Kept apart from "not_found": a relative URL would otherwise
//                 hit this Next app, 404, and claim the circle was deleted.

export type RefreshError = "not_found" | "network" | "server" | "misconfigured";

export type RefreshResult =
  | { ok: true; data: CircleDetailData; fetchedAtMs: number }
  | { ok: false; error: RefreshError };

export async function fetchCircleData(
  circleAddress: string,
  signal?: AbortSignal,
): Promise<RefreshResult> {
  const circleUrl = indexerEndpoint(["circles", circleAddress]);
  const roundsUrl = indexerEndpoint(["circles", circleAddress, "rounds"]);
  if (circleUrl === null || roundsUrl === null) {
    return { ok: false, error: "misconfigured" };
  }

  let circleRes: Response;
  let roundsRes: Response;

  try {
    [circleRes, roundsRes] = await Promise.all([
      fetch(circleUrl, { cache: "no-store", signal }),
      fetch(roundsUrl, { cache: "no-store", signal }),
    ]);
  } catch (err) {
    // AbortError is not a real failure ΓÇö the component unmounted during refresh
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "network" };
    }
    return { ok: false, error: "network" };
  }

  if (circleRes.status === 404) return { ok: false, error: "not_found" };
  if (!circleRes.ok) return { ok: false, error: "server" };

  let circleJson: Record<string, unknown>;
  let roundsJson: Record<string, unknown>;

  try {
    circleJson = (await circleRes.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "server" };
  }

  try {
    roundsJson = roundsRes.ok
      ? ((await roundsRes.json()) as Record<string, unknown>)
      : { rounds: [], openRounds: [], pendingDefaults: [], currentRound: null };
  } catch {
    roundsJson = { rounds: [], openRounds: [], pendingDefaults: [], currentRound: null };
  }

  if (typeof circleJson.circle !== "object" || circleJson.circle === null) {
    return { ok: false, error: "server" };
  }

  // Issue #496 / #513: Use type-safe parsers instead of unsafe `as` casts.
  const circleState = parseCircleState(circleJson.circle);
  if (!circleState) {
    return { ok: false, error: "server" };
  }

  // Members go through the shared all-or-nothing parser (lib/circleTypes.ts) that
  // the server page also uses. A per-row filter is wrong here twice over: the
  // indexer's /circles/:address rows carry no total_contributions and a null
  // reputation_score for members without a reputation row, so a strict per-row
  // check drops every real row; and dropping any single row would shift later
  // members into the wrong payout slot.
  const members = parseMemberRows(circleJson.members);

  // parseRoundsResponse handles all four fields (rounds, openRounds,
  // pendingDefaults, currentRound) with the same null-safe, drop-malformed-rows
  // strategy used by every other parser.
  const roundsPayload = parseRoundsResponse(roundsJson);

  return {
    ok: true,
    fetchedAtMs: Date.now(),
    data: {
      circle: circleState,
      members,
      rounds: roundsPayload.rounds,
      openRounds: roundsPayload.openRounds,
      pendingDefaults: roundsPayload.pendingDefaults,
      latestLedger:
        typeof circleJson.latestLedger === "number"
          ? circleJson.latestLedger
          : null,
      // checkpointTime: ISO-8601 timestamp the indexer embeds to indicate when
      // it last durably processed a ledger. Absent from older indexer versions —
      // callers must treat null as "unknown freshness", never as healthy.
      checkpointTime:
        typeof circleJson.checkpointTime === "string" && circleJson.checkpointTime.trim() !== ""
          ? circleJson.checkpointTime
          : null,
      currentRound: roundsPayload.currentRound,
    },
  };
}

// ΓöÇΓöÇΓöÇ Main client component ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

export function CircleDetailClient({ circleAddress, circleData }: Props) {
  // ΓöÇΓöÇ Wallet load state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // Distinguishes "still loading" from "not connected" so action buttons don't
  // flash on/off during the async wallet check.
  const [walletLoadState, setWalletLoadState] = useState<WalletLoadState>("loading");
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [networkMismatch, setNetworkMismatch] = useState<NetworkMismatchResult | null>(null);

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Circle data GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // ΓöÇΓöÇ Circle data ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const [data, setData] = useState<CircleDetailData>(circleData);
  useEffect(() => {
    setData(circleData);
  }, [circleData]);

  // Wall-clock timestamp of the last *successful* data fetch.
  // Seeded to Date.now() on mount because circleData comes from a fresh SSR
  // fetch; updated on every successful manual or post-action refresh.
  const [dataFetchedAtMs, setDataFetchedAtMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setData(circleData);
    setDataFetchedAtMs(Date.now());
  }, [circleData]);

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Action state GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  const [loading,      setLoading]      = useState<ActionKey | null>(null);
  const [errorOperation, setErrorOperation] = useState<string | undefined>(undefined);
=======
  // ΓöÇΓöÇ Action state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  const [loading,      setLoading]      = useState<ActionKey | null>(null);
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const [error,        setError]        = useState<string>("");
  // Hash of the transaction that produced the current error (set when the
  // failure happened on-chain after submission) so the banner can link to
  // the explorer for full diagnostics (Issue #479).
  const [errorTxHash,  setErrorTxHash]  = useState<string | null>(null);
<<<<<<< HEAD
  // Typed error from the last failed transaction GÃ¯Â¿Â½Ã¯Â¿Â½ passed to DiagnosticsPanel
=======
  // Typed error from the last failed transaction ΓÇö passed to DiagnosticsPanel
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // so the bundle captures error kind/code without exposing raw internals.
  const [errorTypedError, setErrorTypedError] = useState<ContractAppError | null>(null);
  const [success,      setSuccess]      = useState<SuccessState | null>(null);
  const [retryAction,  setRetryAction]  = useState<(() => void) | null>(null);
  const [refreshState, setRefreshState] = useState<RefreshState>("idle");

  // Issue #499: Guard against concurrent / duplicate submissions.
  // A ref is used (not state) because we need to read it synchronously inside
  // the async action handler without triggering a re-render. When this is true
<<<<<<< HEAD
  // any call to doAction or doDefault is a no-op GÃ¯Â¿Â½Ã¯Â¿Â½ the button's `disabled`
=======
  // any call to doAction or doDefault is a no-op ΓÇö the button's `disabled`
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // attribute should have prevented it, but this is defence-in-depth against
  // rapid double-clicks, keyboard repeats, or automated test runners.
  const submittingRef = useRef(false);

  // Issue #654: AbortController for the in-flight invokeContract call.
  // Aborted on component unmount so the polling loop stops promptly and no
  // setState calls fire on an unmounted tree.  A new controller is created
  // for each doAction / doDefault invocation so signals are never reused
  // across separate transactions.
  const txAbortRef = useRef<AbortController | null>(null);

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ UI state GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // ΓöÇΓöÇ UI state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // inviteUrl is intentionally initialised to null (not "") so that components
  // can distinguish "not yet resolved" from "resolved to an empty string".
  // The value is only ever set inside a useEffect, which never runs during SSR,
<<<<<<< HEAD
  // so window.location is only accessed in the browser GÃ¯Â¿Â½Ã¯Â¿Â½ preventing hydration
=======
  // so window.location is only accessed in the browser ΓÇö preventing hydration
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // mismatches and SSR crashes caused by the window object being absent on the
  // server.  The input placeholder handles the null state visually.
  const [inviteUrl,           setInviteUrl]           = useState<string | null>(null);
  const [contributionReceipt, setContributionReceipt] = useState<ContributionReceipt | null>(null);
  const [defaultConfirm,      setDefaultConfirm]      = useState<DefaultConfirmState | null>(null);
  const [actionReview, setActionReview] = useState<ActionReviewState | null>(null);
  const actionReviewRef = useRef<HTMLDivElement>(null);
  const actionReviewTriggerRef = useRef<HTMLElement | null>(null);
  const dismissActionReview = useCallback(() => {
    setActionReview(null);
    actionReviewTriggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!actionReview) return;
    actionReviewRef.current
      ?.querySelector<HTMLElement>('button:not([disabled])')
      ?.focus();
  }, [actionReview]);
<<<<<<< HEAD
  const defaultConfirmRef = useRef<HTMLDivElement>(null);
  const defaultConfirmTriggerRef = useRef<HTMLElement | null>(null);


  const dismissDefaultConfirm = useCallback(() => {
    setDefaultConfirm(null);
    if (defaultConfirmTriggerRef.current && typeof defaultConfirmTriggerRef.current.focus === "function") {
      defaultConfirmTriggerRef.current.focus();
    }
  }, []);

  // Whether a manual refresh (triggered by Stale or Partial banners) is running
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  // Refresh error message when a manual refresh fails
  const [manualRefreshError, setManualRefreshError] = useState<string>("");

  // Issue #797: tracks whether a confirmed tx is still waiting for the
  // indexer to ingest it. Informational only Ã¯Â¿Â½ never implies confirmation.
  // Cleared on the next successful refresh (manual, post-action, or push).
  const [awaitingIndex, setAwaitingIndex] = useState(false);

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Staleness tracking GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  //
  // Re-evaluated every second so the stale banner appears automatically once
  // data ages past MAX_DATA_AGE_MS, even if the user hasn't interacted.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

=======
  const [inviteCopyState,     setInviteCopyState]     = useState<CopyState>("idle");
  const [receiptCopyState,    setReceiptCopyState]    = useState<CopyState>("idle");

  // Whether a manual refresh (triggered by Stale or Partial banners) is running
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  // Refresh error message when a manual refresh fails
  const [manualRefreshError, setManualRefreshError] = useState<string>("");

  // ΓöÇΓöÇ Staleness tracking ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  //
  // Re-evaluated every second so the stale banner appears automatically once
  // data ages past MAX_DATA_AGE_MS, even if the user hasn't interacted.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  useEffect(() => {
    let cancelled = false;
    if (walletLoadState !== "connected") {
      setNetworkMismatch(null);
      return;
    }

    checkNetworkMismatch(NETWORK_PASSPHRASE)
      .then((result) => {
        if (!cancelled) setNetworkMismatch(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setNetworkMismatch({
            kind: "provider_error",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [walletLoadState, walletAddress]);

  // Ref for aborting any in-flight manual or post-action refresh when the
  // component unmounts, preventing setState calls on an unmounted tree.
  const refreshAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      // Issue #654: abort any in-flight invokeContract call so the polling
      // loop stops and timers are cleaned up when the component unmounts.
      txAbortRef.current?.abort();
    };
  }, []);

  // Focus management refs
  const errorRegionRef   = useRef<HTMLDivElement>(null);
  const successRegionRef = useRef<HTMLDivElement>(null);

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Wallet resolution GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  useEffect(() => {
    let generation = 0;
    let disposed = false;
    const resolve = async () => {
      const current = ++generation;
      // Abort any in-flight transaction or refresh first so their async
      // completion paths do not race with the state we set below.
      txAbortRef.current?.abort();
      refreshAbortRef.current?.abort();
      // Clear submittingRef synchronously here, not just in the doAction/
      // doDefault finally block.  The finally block still runs, but there is
      // an async window between the abort() call above and the finally block
      // settling where submittingRef could stay true and block the new account
      // from triggering any action.  Clearing it here closes that window —
      // the double-clear in finally is harmless.
      submittingRef.current = false;
      // Clear all member-specific UI state immediately.  Circle data (data,
      // dataFetchedAtMs) is identity-independent and intentionally preserved
      // so the page does not blank out between account switches.
      setWalletAddress(null);
      setWalletLoadState('loading');
      setNetworkMismatch(null);
      setDefaultConfirm(null);
      setRetryAction(null);
      setContributionReceipt(null);
      setSuccess(null);
      setLoading(null);
      setError(''); setErrorTypedError(null); setErrorTxHash(null); setErrorOperation(undefined);
      setIsManualRefreshing(false); setRefreshState('idle'); setAwaitingIndex(false);
      try {
        const address = await getWalletAddress();
        if (disposed || current !== generation) return;
        setWalletAddress(address);
        setWalletLoadState(address ? 'connected' : 'disconnected');
        if (address) {
          const a = ANNOUNCEMENTS.walletConnected(address.slice(0, 6) + '…' + address.slice(-4));
          announce(a.message, a.politeness);
        }
      } catch {
        if (!disposed && current === generation) setWalletLoadState('not_installed');
      }
    };
    const stop = observeWalletChanges(() => { void resolve(); });
    void resolve();
    return () => { disposed = true; generation++; stop(); };
  }, []);
  // Build the invite URL client-side only.  useEffect never runs on the server,
  // so window.location is guaranteed to exist here GÃ¯Â¿Â½Ã¯Â¿Â½ no typeof guard needed.
=======
  // ΓöÇΓöÇ Wallet resolution ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  useEffect(() => {
    let cancelled = false;
    getWalletAddress()
      .then((address) => {
        if (cancelled) return;
        if (address) {
          setWalletAddress(address);
          setWalletLoadState("connected");
        } else {
          setWalletLoadState("disconnected");
        }
      })
      .catch(() => {
        if (cancelled) return;
        // WalletError with reason "not_installed" lands here
        setWalletLoadState("not_installed");
      });
    return () => { cancelled = true; };
  }, []);

  // Build the invite URL client-side only.  useEffect never runs on the server,
  // so window.location is guaranteed to exist here ΓÇö no typeof guard needed.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // Keeping this in an effect (rather than useMemo) also means the URL is only
  // computed after hydration, preventing any server/client HTML mismatch.
  //
  // Address guard: circleAddress is validated by isSorobanContractId in both
  // the server page (CircleDetailPage notFound() guard) and in doAction /
  // doDefault before any contract call. We repeat the check here so the invite
<<<<<<< HEAD
  // URL is never constructed from a malformed value GÃ¯Â¿Â½Ã¯Â¿Â½ the prop is typed as
=======
  // URL is never constructed from a malformed value ΓÇö the prop is typed as
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // `string` but a caller outside the normal page render path (tests, Storybook)
  // could pass an arbitrary string.
  useEffect(() => {
    if (!isSorobanContractId(circleAddress)) return;
    setInviteUrl(`${window.location.origin}/circles/${circleAddress}`);
  }, [circleAddress]);

  // Focus management
  useEffect(() => {
    if (error && errorRegionRef.current) {
      errorRegionRef.current.focus();
    }
  }, [error]);

  useEffect(() => {
    if (success && successRegionRef.current) {
      successRegionRef.current.focus();
    }
  }, [success]);

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Derived membership state GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // ΓöÇΓöÇ Derived membership state ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

  const isMember = walletAddress
    ? data.members.some((m) => m.member_address === walletAddress)
    : false;

  const myMember = walletAddress
    ? data.members.find((m) => m.member_address === walletAddress) ?? null
    : null;

  const hasLockedCollateral = myMember
    ? BigInt(myMember.collateral || "0") > BigInt(0)
    : false;

  const currentRound = data.circle.current_round;

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Contribution check GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  //
  // Prefer the authoritative currentRound contributions list when available.
  // When it is absent (partial data), conservatively treat the contribution as
  // unknown (false) GÃ¯Â¿Â½Ã¯Â¿Â½ this means the Contribute button may appear for a member
=======
  // ΓöÇΓöÇ Contribution check ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  //
  // Prefer the authoritative currentRound contributions list when available.
  // When it is absent (partial data), conservatively treat the contribution as
  // unknown (false) ΓÇö this means the Contribute button may appear for a member
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // who already contributed, but the gate will block the double-submit.
  // This is safer than the inverse: treating unknown as "already contributed"
  // would hide the button from a member who genuinely needs to contribute.
  //
  // Note: the heuristic fallback (total_contributions > currentRound) that was
  // present before this refactor has been removed. The fallback could allow a
  // second contribution prompt when the indexer hadn't yet incremented the
  // counter. The partial-data state now covers this case explicitly.
  const myContributedThisRound = walletAddress != null && data.currentRound != null
    ? data.currentRound.contributions.some(
        (c) => c.member_address === walletAddress,
      )
    : false;

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Data readiness GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // ΓöÇΓöÇ Data readiness ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // "stale" is evaluated from the ticker so it flips in real-time.
  const isDataStale = nowMs - dataFetchedAtMs >= MAX_DATA_AGE_MS;
  const contentReadiness = computeDataReadiness(data);
  const dataReadiness: DataReadiness = isManualRefreshing
    ? "refreshing"
    : isDataStale
    ? "stale"
    : contentReadiness;

  // Actions are only allowed when data is fully ready.
  // This is the single authoritative gate for data completeness.
<<<<<<< HEAD
  const deploymentReady = useDeploymentVerified();
  const actionsEnabled = deploymentReady && dataReadiness === "ready" && walletLoadState === "connected";
=======
  const actionsEnabled = dataReadiness === "ready" && walletLoadState !== "loading";
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const networkCheck: NetworkCheckState =
    networkMismatch?.kind === "mismatch"
      ? "mismatch"
      : networkMismatch?.kind === "match"
      ? "match"
      : networkMismatch == null
      ? null
      : "unknown";
  const networkWarning = networkMismatch ? describeNetworkMismatch(networkMismatch) : null;
  const myHasLockedCollateral = hasLockedCollateral;

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Payout gate (for disabled-state display) GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  //
  // Pre-computed with maxSnapshotAgeMs: Infinity so the "round not complete"
  // reason shows up in the button caption even when we're not about to submit.
  // The staleness check is intentionally skipped here GÃ¯Â¿Â½Ã¯Â¿Â½ it's handled by the
=======
  // ΓöÇΓöÇ Payout gate (for disabled-state display) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  //
  // Pre-computed with maxSnapshotAgeMs: Infinity so the "round not complete"
  // reason shows up in the button caption even when we're not about to submit.
  // The staleness check is intentionally skipped here ΓÇö it's handled by the
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // actionsEnabled gate above.
  //
  // Guard: when members[] is empty, 0 contributions >= 0 members is
  // mathematically true but semantically wrong. We force block in that case.
  const payoutGate = (() => {
    if (data.members.length === 0) {
      return {
        allowed: false as const,
        reason: "round_not_complete" as const,
        message: "Member data is not yet available. Payout cannot be triggered.",
      };
    }
    return computeActionEligibility(
      "payout",
      buildAppSnapshot(
        data.circle.status,
        currentRound,
        data.circle.deadline_ledger,
        data.latestLedger,
        data.members.map((m) => m.member_address),
        myHasLockedCollateral,
        myContributedThisRound,
        data.currentRound?.contributions.length ?? 0,
        networkCheck,
        dataFetchedAtMs, // use data fetch time, not snapshot build time
      ),
      { maxSnapshotAgeMs: Infinity },
    );
  })();

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Contribute gate (for disabled-state display) GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // ΓöÇΓöÇ Contribute gate (for disabled-state display) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // Pre-computed with maxSnapshotAgeMs: Infinity so the "round already
  // contributed" / "deadline passed" reason shows up under the Contribute
  // button even when we're not about to submit. The staleness check is
<<<<<<< HEAD
  // intentionally skipped here GÃ¯Â¿Â½Ã¯Â¿Â½ it's handled by the actionsEnabled gate above.
=======
  // intentionally skipped here ΓÇö it's handled by the actionsEnabled gate above.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const contributeGate = computeActionEligibility(
    "contribute",
    buildAppSnapshot(
      data.circle.status,
      currentRound,
      data.circle.deadline_ledger,
      data.latestLedger,
      data.members.map((m) => m.member_address),
      myHasLockedCollateral,
      myContributedThisRound,
      data.currentRound?.contributions.length ?? 0,
      networkCheck,
      dataFetchedAtMs, // use data fetch time, not snapshot build time
    ),
    { maxSnapshotAgeMs: Infinity },
  );
  const joinGate = computeActionEligibility(
    "join",
    buildAppSnapshot(
      data.circle.status,
      currentRound,
      data.circle.deadline_ledger,
      data.latestLedger,
      data.members.map((m) => m.member_address),
      myHasLockedCollateral,
      myContributedThisRound,
      data.currentRound?.contributions.length ?? 0,
      networkCheck,
      dataFetchedAtMs,
    ),
    { maxSnapshotAgeMs: Infinity },
  );
  const closeGate = computeActionEligibility(
    "close",
    buildAppSnapshot(
      data.circle.status,
      currentRound,
      data.circle.deadline_ledger,
      data.latestLedger,
      data.members.map((m) => m.member_address),
      myHasLockedCollateral,
      myContributedThisRound,
      data.currentRound?.contributions.length ?? 0,
      networkCheck,
      dataFetchedAtMs,
    ),
    { maxSnapshotAgeMs: Infinity },
  );

<<<<<<< HEAD
  // True only when the indexed latest ledger is strictly past the round
  // deadline ledger. Ledger state is authoritative: no wall-clock estimate
  // (lib/deadline.ts) is consulted, and missing ledger data is never "passed".
  const deadlinePassed = isDeadlinePassedByLedger(
    data.circle.deadline_ledger,
    data.latestLedger,
  );

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Manual refresh GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
  // True when the indexed latest ledger is past the round deadline
  const deadlinePassed =
    data.circle.deadline_ledger != null &&
    data.latestLedger != null &&
    data.latestLedger > data.circle.deadline_ledger;

  // ΓöÇΓöÇ Manual refresh ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // Used by the Stale and Partial data banners. Updates data in place without
  // a full page reload. On success: updates data + resets fetchedAtMs.
  // On failure: shows a contextual message; existing (stale/partial) data kept
  // visible so the user can still read the page.

  const handleManualRefresh = useCallback(async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    setManualRefreshError("");
<<<<<<< HEAD
    announce(ANNOUNCEMENTS.refreshing.message, ANNOUNCEMENTS.refreshing.politeness);
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

    const ctrl = new AbortController();
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = ctrl;

<<<<<<< HEAD
    const prevStatus = data.circle.status;
    const prevRound  = data.circle.current_round;
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    const result = await fetchCircleData(circleAddress, ctrl.signal);

    if (ctrl.signal.aborted) return; // unmounted during fetch

    if (result.ok) {
      setData(result.data);
      setDataFetchedAtMs(result.fetchedAtMs);
      setManualRefreshError("");
<<<<<<< HEAD
      // Only announce when something the user cares about actually changed.
      const statusChanged = result.data.circle.status !== prevStatus;
      const roundChanged  = result.data.circle.current_round !== prevRound;
      if (statusChanged || roundChanged) {
        const what = statusChanged
          ? `status is now ${result.data.circle.status}`
          : `now on round ${result.data.circle.current_round}`;
        const a = ANNOUNCEMENTS.refreshedChanged(what);
        announce(a.message, a.politeness);
      }
    } else {
      setManualRefreshError(
        DATA_STATE_MSGS.refreshErrors[result.error] ?? DATA_STATE_MSGS.refreshErrors.server,
      );
      announce(ANNOUNCEMENTS.refreshError.message, ANNOUNCEMENTS.refreshError.politeness);
    }

    setIsManualRefreshing(false);
    setAwaitingIndex(false);
  }, [circleAddress, isManualRefreshing, data, announce]);

  // Issue #797: bounded push-style discovery of indexed changes. Prefers SSE
  // when NEXT_PUBLIC_INDEXER_EVENTS_URL is set, else bounded polling; both
  // are cancelled on route change/unmount and fall back to manual refresh.
  useEffect(() => {
    if (!awaitingIndex) return;
    const ctrl = new AbortController();
    const streamUrl =
      typeof process.env.NEXT_PUBLIC_INDEXER_EVENTS_URL === "string" &&
      process.env.NEXT_PUBLIC_INDEXER_EVENTS_URL !== ""
        ? `${process.env.NEXT_PUBLIC_INDEXER_EVENTS_URL}?circle=${encodeURIComponent(circleAddress)}`
        : null;
    const sub = subscribeIndexerUpdates({
      circleAddress,
      streamUrl,
      fetchLedger: async () => {
        const r = await fetchCircleData(circleAddress, ctrl.signal);
        return r.ok ? r.data.latestLedger : null;
      },
      onUpdate: () => {
        setAwaitingIndex(false);
        void handleManualRefresh();
      },
      signal: ctrl.signal,
    });
    return () => {
      ctrl.abort();
      sub.stop();
    };
  }, [awaitingIndex, circleAddress, handleManualRefresh]);

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Post-action refresh GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
  //
  // Called after every successful contract write. Uses the shared fetchCircleData
  // helper so merging is always safe GÃ¯Â¿Â½Ã¯Â¿Â½ we replace the whole data object rather
=======
    } else {
      const messages: Record<typeof result.error, string> = {
        not_found:
          "This circle no longer exists on the indexer. The page may be out of date.",
        network:
          "Could not reach the indexer. Check your connection and try again.",
        server:
          "The indexer returned an error. This is likely temporary ΓÇö try again.",
        misconfigured:
          "NEXT_PUBLIC_INDEXER_URL is not set or is not a valid URL, so the page cannot refresh. " +
          "Set a valid indexer URL in app/.env.local and restart the server.",
      };
      setManualRefreshError(messages[result.error]);
    }

    setIsManualRefreshing(false);
  }, [circleAddress, isManualRefreshing]);

  // ΓöÇΓöÇ Post-action refresh ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
  //
  // Called after every successful contract write. Uses the shared fetchCircleData
  // helper so merging is always safe ΓÇö we replace the whole data object rather
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  // than patching fields, preventing stale sub-object leaks.

  async function postActionRefresh(ctrl: AbortController) {
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = ctrl;
    setRefreshState("refreshing");
    const result = await fetchCircleData(circleAddress, ctrl.signal);

    if (ctrl.signal.aborted) return; // unmounted during refresh

    if (result.ok) {
      setData(result.data);
      setDataFetchedAtMs(result.fetchedAtMs);
      setRefreshState("idle");
<<<<<<< HEAD
      // The immediate re-fetch may predate indexer ingestion; keep watching
      // (bounded) so the page discovers the indexed change without a manual refresh.
      setAwaitingIndex(true);
    } else if (result.error === "network") {
      // Genuine network failure after action GÃ¯Â¿Â½Ã¯Â¿Â½ show warning
=======
    } else if (result.error === "network") {
      // Genuine network failure after action ΓÇö show warning
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      setRefreshState("error");
    } else {
      // Non-fatal: the action succeeded, refresh just failed
      setRefreshState("error");
    }
  }

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Action handler GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½

  // Issue #698: Action messages now sourced from the centralized catalog so all
  // user-facing copy is maintained in one place.
  const ACTION_SUCCESS_MESSAGES = TX_SUCCESS;
  const ACTION_LOADING_LABELS   = TX_LOADING;

  async function doAction(action: ActionKey, args: xdr.ScVal[] = []) {
    setErrorOperation(action);
    if (!deploymentVerified() || walletLoadState !== 'connected') { setError('Verify deployment and reconnect your wallet before reviewing this action.'); return; }
=======
  // ΓöÇΓöÇ Action handler ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

  const ACTION_SUCCESS_MESSAGES: Record<ActionKey, string> = {
    join:       "Collateral locked ΓÇö you have joined the circle!",
    contribute: "Contribution submitted successfully.",
    payout:     "Payout triggered successfully.",
    default:    "Member marked as defaulted.",
    close:      "Collateral released successfully.",
  };

  // Issue #499: Per-action loading labels surfaced in the spinner and aria-label.
  // These are distinct from the button labels so the spinner text is always
  // accurate regardless of which action is in flight.
  const ACTION_LOADING_LABELS: Record<ActionKey, string> = {
    join:       "Locking collateralΓÇª",
    contribute: "Submitting contributionΓÇª",
    payout:     "Triggering payoutΓÇª",
    default:    "Marking defaultΓÇª",
    close:      "Releasing collateralΓÇª",
  };

  async function doAction(action: ActionKey, args: xdr.ScVal[] = []) {
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    if (!walletAddress) {
      setError("Connect your wallet first.");
      return;
    }

    // Issue #499: Prevent duplicate / concurrent submissions.
    // The buttons are disabled while loading !== null, but this ref guard
    // is a defence-in-depth measure against rapid double-clicks or race
    // conditions where a second invocation begins before the first has
    // flushed the loading state.
    if (submittingRef.current) return;

<<<<<<< HEAD
    // Issue #800: cross-tab UX guard Ã¯Â¿Â½ same network/circle/member/action in
    // another tab shows a notice instead of a second wallet prompt. Contract
    // validation remains authoritative; this never blocks on-chain truth.
    const actionLease = walletAddress
      ? leaseKey({ network: NETWORK_PASSPHRASE, circle: circleAddress, member: walletAddress, action })
      : null;
    if (actionLease && !tryAcquireLease(actionLease)) {
      setError(
        "The same action appears to be in progress in another tab. " +
          "Finish or cancel it there first Ã¯Â¿Â½ this guard expires automatically.",
=======
    if (!isSorobanContractId(circleAddress)) {
      setError(
        `Invalid circle address "${shortAddress(circleAddress)}". ` +
          "Expected a C-prefixed 56-character Soroban contract ID.",
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      );
      return;
    }

<<<<<<< HEAD
    if (!isSorobanContractId(circleAddress)) {
      setError(invalidCircleAddress(shortAddress(circleAddress)));
      return;
    }

    // --- Data completeness guard ----------------------------------------------
=======
    // ΓöÇΓöÇ Data completeness guard ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    //
    // Even though the buttons are disabled when dataReadiness !== "ready",
    // re-check here as a defence-in-depth measure in case the UI guard is
    // bypassed (e.g. by automated tests, accessibility tools, or race conditions).
    if (dataReadiness !== "ready") {
      setError(
        dataReadiness === "stale"
<<<<<<< HEAD
          ? DATA_STATE_MSGS.staleGuard
          : DATA_STATE_MSGS.partialGuard,
=======
          ? "Circle data is out of date. Please refresh the page before submitting a transaction."
          : "Circle data is still loading. Please wait a moment and try again.",
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      );
      return;
    }

    setError("");
    setSuccess(null);
    setRetryAction(null);
    setErrorTypedError(null);
    if (action === "contribute") setContributionReceipt(null);

    submittingRef.current = true;
    setLoading(action);
<<<<<<< HEAD
    announce(ANNOUNCEMENTS.txSubmitting.message, ANNOUNCEMENTS.txSubmitting.politeness);
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

    // Issue #654: create a fresh AbortController for this invocation and
    // store it so the unmount effect can abort it if the component is torn
    // down while signing or polling is in flight.
    const txCtrl = new AbortController();
    txAbortRef.current = txCtrl;

    try {
<<<<<<< HEAD
      // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Stale-state gate GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
      //
      // Build the snapshot using dataFetchedAtMs GÃ¯Â¿Â½Ã¯Â¿Â½ the timestamp when the
=======
      // ΓöÇΓöÇ Stale-state gate ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
      //
      // Build the snapshot using dataFetchedAtMs ΓÇö the timestamp when the
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      // data was actually loaded, NOT Date.now(). This is the fix for the
      // critical bug where the old code passed nowMs=Date.now() into
      // buildAppSnapshot, making fetchedAtMs === nowMs and the stale check
      // always pass regardless of how old the data was.
      const currentRoundContributions =
        data.currentRound?.contributions.length ?? 0;

      const snapshot = buildAppSnapshot(
        data.circle.status,
        data.circle.current_round,
        data.circle.deadline_ledger,
        data.latestLedger,
        data.members.map((m) => m.member_address),
        myHasLockedCollateral,
        myContributedThisRound,
        currentRoundContributions,
        networkCheck,
<<<<<<< HEAD
        dataFetchedAtMs, // GÃ¯Â¿Â½Ã¯Â¿Â½ correct: when the data was fetched, not now
=======
        dataFetchedAtMs, // ΓåÉ correct: when the data was fetched, not now
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      );

      const gate = computeActionEligibility(action, snapshot);
      if (isGateBlocked(gate)) {
        setError(gate.message);
        if (gate.reason === "stale_snapshot") {
          setRetryAction(() => () => doAction(action, args));
        }
        return;
      }

<<<<<<< HEAD
      // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Submit transaction GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
      // ΓöÇΓöÇ Submit transaction ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      // Pass txCtrl.signal so the polling loop can be stopped promptly when
      // the component unmounts or the user navigates away.
      const result = await invokeContract(
        circleAddress,
        action,
        args,
        walletAddress,
        txCtrl.signal,
      );

<<<<<<< HEAD
      if (txCtrl.signal.aborted) return;
      if (!result.success) {
        const errMsg = result.typedError ? userMessageForError(result.typedError) : userMessageForError(parseContractError(result.error));
        setError(errMsg);
        setErrorTypedError(result.typedError ?? null);
        setErrorTxHash(result.txHash || null);
        const fa = ANNOUNCEMENTS.txFailed(errMsg);
        announce(fa.message, fa.politeness);
        if (!result.txHash && isRetryableError(errMsg)) {
          setRetryAction(() => () => doAction(action, args));
        }
      } else {
        const successMsg = ACTION_SUCCESS_MESSAGES[action];
        setSuccess({
          message: successMsg,
          txHash: result.txHash,
        });
        const ca = ANNOUNCEMENTS.txConfirmed(successMsg);
        announce(ca.message, ca.politeness);
=======
      if (!result.success) {
        const errMsg = result.typedError?.message || result.error || "Transaction failed";
        setError(errMsg);
        setErrorTypedError(result.typedError ?? null);
        if (isRetryableError(errMsg)) {
          setRetryAction(() => () => doAction(action, args));
        }
      } else {
        setSuccess({
          message: ACTION_SUCCESS_MESSAGES[action],
          txHash: result.txHash,
        });
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        if (action === "contribute") {
          setContributionReceipt({
            amount: data.circle.round_amount,
            roundIndex: data.circle.current_round,
            txHash: result.txHash ?? "",
            explorerUrl: result.txHash
              ? getExplorerLink(ACTIVE_NETWORK, "tx", result.txHash)
              : null,
          });
        }

        const ctrl = new AbortController();
        await postActionRefresh(ctrl);
<<<<<<< HEAD
      }
    } catch (err: unknown) {
      if (txCtrl.signal.aborted) return;
      // Issue #654: handle LocalCancelResult throws from invokeContract.
      // These are not transaction failures GÃ¯Â¿Â½Ã¯Â¿Â½ they mean the caller stopped
      // waiting.  Silently swallow them when the component is unmounting
      // (txCtrl.signal.aborted); surface a non-blocking advisory when the
      // signal fired *after* the tx was already broadcast.
      if (
        err instanceof Error &&
        err.cause != null &&
        typeof err.cause === "object" &&
        (err.cause as LocalCancelResult).kind === "local_cancel"
      ) {
        const cancelInfo = err.cause as LocalCancelResult;
        if (cancelInfo.submittedBeforeAbort) {
          // Tx may still confirm GÃ¯Â¿Â½Ã¯Â¿Â½ show an advisory so the user knows to
          // check the explorer rather than re-submitting immediately.
          const cancelMsg =
            "You stopped waiting, but the transaction may still confirm on-chain. " +
              "Check the explorer before retrying to avoid a duplicate submission.";
          setError(cancelMsg);
          announce(ANNOUNCEMENTS.txCancelled.message, ANNOUNCEMENTS.txCancelled.politeness);
        }
        // submittedBeforeAbort=false means we cancelled cleanly before
        // broadcast GÃ¯Â¿Â½Ã¯Â¿Â½ no message needed, just let the UI reset below.
        return;
      }
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(userMessageForError(parseContractError(message)));
      setErrorTypedError(parseContractError(message));
      const fa = ANNOUNCEMENTS.txFailed(userMessageForError(parseContractError(message)));
      announce(fa.message, fa.politeness);
      if (isRetryableError(message)) {
        setRetryAction(() => () => doAction(action, args));
      }
    } finally {
      setLoading(null);
      submittingRef.current = false;
      // Issue #800: always release the cross-tab lease so stale locks recover.
      if (actionLease) releaseLease(actionLease);
      // Clear the ref so a stale controller doesn't block future actions.
      if (txAbortRef.current === txCtrl) txAbortRef.current = null;
    }
  }

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Action shortcuts GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½

  function reviewAction(action: ReviewAction) {
    if (!walletAddress) {
      setError("Connect your wallet first.");
      return;
    }
    if (typeof document !== "undefined") {
      actionReviewTriggerRef.current = document.activeElement as HTMLElement | null;
    }

    const roundAmount = data.circle.round_amount;
    const args = action === "payout"
      ? []
      : [new Address(walletAddress).toScVal()];
    const recipientAddress = action === "payout"
      ? data.members.find((member) => member.payout_order === currentRound)?.member_address ?? null
      : null;
    if (action === "payout" && recipientAddress === null) {
      setError("The scheduled payout recipient is unavailable. Refresh the circle data before reviewing the payout.");
      return;
    }
    const remainingCollateral = action === "close"
      ? data.members.reduce(
          (total, member) => total + BigInt(member.collateral || "0"),
          0n,
        ).toString()
      : "0";

    setActionReview({
      action,
      args,
      memberAddress: walletAddress,
      circleStatus: data.circle.status,
      roundIndex: currentRound,
      roundAmount,
      memberCount: data.circle.member_count,
      payoutAmount: (BigInt(roundAmount) * BigInt(data.circle.member_count)).toString(),
      recipientAddress,
      remainingCollateral,
    });
  }

  function confirmActionReview() {
    if (!actionReview) return;
    if (walletAddress !== actionReview.memberAddress) {
      dismissActionReview();
      setError("Wallet changed since this review. Reopen the review with the connected account.");
      return;
    }

    const currentRecipient = data.members.find(
      (member) => member.payout_order === currentRound,
    )?.member_address ?? null;
    const currentRemainingCollateral = actionReview.action === "close"
      ? data.members.reduce(
          (total, member) => total + BigInt(member.collateral || "0"),
          0n,
        ).toString()
      : actionReview.remainingCollateral;
    const reviewChanged =
      actionReview.circleStatus !== data.circle.status ||
      actionReview.roundAmount !== data.circle.round_amount ||
      (actionReview.action !== "join" && actionReview.roundIndex !== currentRound) ||
      (actionReview.action === "payout" &&
        (actionReview.memberCount !== data.circle.member_count ||
          actionReview.payoutAmount !==
            (BigInt(data.circle.round_amount) * BigInt(data.circle.member_count)).toString() ||
          actionReview.recipientAddress !== currentRecipient)) ||
      (actionReview.action === "close" &&
        actionReview.remainingCollateral !== currentRemainingCollateral);
    if (reviewChanged) {
      dismissActionReview();
      setError("Circle details changed since this review. Review the updated action before continuing.");
      return;
    }

    const { action, args } = actionReview;
    setActionReview(null);
    void doAction(action, args);
  }

  const handleJoin       = () => reviewAction("join");
  const handleContribute = () => reviewAction("contribute");
  const handlePayout     = () => reviewAction("payout");
  const handleClose      = () => reviewAction("close");

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Copy helpers GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½

  async function handleCopyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopyState("success");
      setTimeout(() => setInviteCopyState("idle"), 2500);
    } catch {
      setInviteCopyState("error");
      setTimeout(() => setInviteCopyState("idle"), 3000);
    }
  }

  async function handleCopyReceiptHash() {
    if (!contributionReceipt?.txHash) return;
    try {
      await navigator.clipboard.writeText(contributionReceipt.txHash);
      setReceiptCopyState("success");
      setTimeout(() => setReceiptCopyState("idle"), 2500);
    } catch {
      setReceiptCopyState("error");
      setTimeout(() => setReceiptCopyState("idle"), 3000);
    }
  }

  // -- Default flow ----------------------------------------------------------

  function handleMarkDefault(memberAddress: string) {
    if (typeof document !== "undefined") {
      defaultConfirmTriggerRef.current = document.activeElement as HTMLElement | null;
    }
    setDefaultConfirm({ memberAddress, roundIndex: currentRound });
  }

  useEffect(() => {
    if (!defaultConfirm) return;

    const dialog = defaultConfirmRef.current;
    if (dialog) {
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        dismissDefaultConfirm();
        return;
      }

      if (e.key === "Tab" && dialog) {
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [defaultConfirm, dismissDefaultConfirm]);

  async function doDefault(memberAddress: string) {
    setErrorOperation("mark_default");
    if (!deploymentVerified() || walletLoadState !== 'connected') { setError('Verify deployment and reconnect your wallet before reviewing this action.'); return; }
    if (!walletAddress) {
      setError("Connect your wallet first.");
      return;
    }

    // Issue #499: Same duplicate-submission guard as doAction.
    if (submittingRef.current) return;

    if (!isSorobanContractId(circleAddress)) {
      setError(invalidCircleAddress(shortAddress(circleAddress)));
      return;
    }

    // Data completeness guard Ã¯Â¿Â½ same defence-in-depth as doAction
    if (dataReadiness !== "ready") {
      setError(
        dataReadiness === "stale"
          ? DATA_STATE_MSGS.staleDefaultGuard
          : DATA_STATE_MSGS.partialDefaultGuard,
      );
      return;
    }

    // Clear stale action state before the gate check so the user always sees
    // fresh output for this attempt.
    setError("");
    setSuccess(null);
    setRetryAction(null);
    setErrorTypedError(null);

    // Build snapshot for the TARGET member's contribution status
    const targetContributed =
      data.currentRound != null
        ? data.currentRound.contributions.some(
            (c) => c.member_address === memberAddress,
          )
        : false; // when currentRound is null, fail safe: assume not contributed

    const snapshot = buildAppSnapshot(
      data.circle.status,
      currentRound,
      data.circle.deadline_ledger,
      data.latestLedger,
      data.members.map((m) => m.member_address),
      false,
      targetContributed,
      data.currentRound?.contributions.length ?? 0,
      networkCheck,
      dataFetchedAtMs, // GÃ¯Â¿Â½Ã¯Â¿Â½ correct: use data fetch time
    );

    const gate = computeActionEligibility("default", snapshot);
    if (isGateBlocked(gate)) {
      setError(gate.message);
      if (gate.reason === "stale_snapshot") {
        setRetryAction(() => () => doDefault(memberAddress));
      }
      return;
    }

    submittingRef.current = true;
    setLoading("default");
    announce(ANNOUNCEMENTS.txSubmitting.message, ANNOUNCEMENTS.txSubmitting.politeness);

    const txCtrl = new AbortController();
    txAbortRef.current = txCtrl;
    try {
      const result = await invokeContract(
        circleAddress,
        "mark_default",
        [new Address(memberAddress).toScVal()],
        walletAddress,
        txCtrl.signal,
      );
      if (txCtrl.signal.aborted) return;
      if (!result.success) {
        const errMsg = result.typedError ? userMessageForError(result.typedError) : userMessageForError(parseContractError(result.error));
        setError(errMsg);
        setErrorTypedError(result.typedError ?? null);
        setErrorTxHash(result.txHash || null);
        const fa = ANNOUNCEMENTS.txFailed(errMsg);
        announce(fa.message, fa.politeness);
        if (!result.txHash && isRetryableError(errMsg)) {
          setRetryAction(() => () => doDefault(memberAddress));
        }
      } else {
        const successMsg = txDefaultSuccess(shortAddress(memberAddress), currentRound);
        setSuccess({
          message: successMsg,
          txHash: result.txHash,
        });
        const ca = ANNOUNCEMENTS.txConfirmed(successMsg);
        announce(ca.message, ca.politeness);
        const ctrl = new AbortController();
        await postActionRefresh(ctrl);
      }
    } catch (err: unknown) {
      if (txCtrl.signal.aborted) return;
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(userMessageForError(parseContractError(message)));
      setErrorTypedError(parseContractError(message));
      const fa = ANNOUNCEMENTS.txFailed(userMessageForError(parseContractError(message)));
      announce(fa.message, fa.politeness);
      if (isRetryableError(message)) {
        setRetryAction(() => () => doDefault(memberAddress));
      }
    } finally {
      setLoading(null);
      submittingRef.current = false;
    }
  }

  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Accessibility GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½
=======
      }
    } catch (err: unknown) {
      // Issue #654: handle LocalCancelResult throws from invokeContract.
      // These are not transaction failures ΓÇö they mean the caller stopped
      // waiting.  Silently swallow them when the component is unmounting
      // (txCtrl.signal.aborted); surface a non-blocking advisory when the
      // signal fired *after* the tx was already broadcast.
      if (
        err instanceof Error &&
        err.cause != null &&
        typeof err.cause === "object" &&
        (err.cause as LocalCancelResult).kind === "local_cancel"
      ) {
        const cancelInfo = err.cause as LocalCancelResult;
        if (cancelInfo.submittedBeforeAbort) {
          // Tx may still confirm ΓÇö show an advisory so the user knows to
          // check the explorer rather than re-submitting immediately.
          setError(
            "You stopped waiting, but the transaction may still confirm on-chain. " +
              "Check the explorer before retrying to avoid a duplicate submission.",
          );
        }
        // submittedBeforeAbort=false means we cancelled cleanly before
        // broadcast ΓÇö no message needed, just let the UI reset below.
        return;
      }
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      setErrorTypedError(parseContractError(message));
      if (isRetryableError(message)) {
        setRetryAction(() => () => doAction(action, args));
      }
    } finally {
      setLoading(null);
      submittingRef.current = false;
      // Clear the ref so a stale controller doesn't block future actions.
      if (txAbortRef.current === txCtrl) txAbortRef.current = null;
    }
  }

  // ΓöÇΓöÇ Action shortcuts ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

  const handleJoin       = () => reviewAction("join");
  const handleContribute = () => reviewAction("contribute");
  const handlePayout     = () => reviewAction("payout");
  const handleClose      = () => reviewAction("close");

  // ΓöÇΓöÇ Copy helpers ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

  async function handleCopyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopyState("success");
      setTimeout(() => setInviteCopyState("idle"), 2500);
    } catch {
      setInviteCopyState("error");
      setTimeout(() => setInviteCopyState("idle"), 3000);
    }
  }

  async function handleCopyReceiptHash() {
    if (!contributionReceipt?.txHash) return;
    try {
      await navigator.clipboard.writeText(contributionReceipt.txHash);
      setReceiptCopyState("success");
      setTimeout(() => setReceiptCopyState("idle"), 2500);
    } catch {
      setReceiptCopyState("error");
      setTimeout(() => setReceiptCopyState("idle"), 3000);
    }
  }

  // ΓöÇΓöÇ Default flow ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

  function handleMarkDefault(memberAddress: string) {
    setDefaultConfirm({ memberAddress, roundIndex: currentRound });
  }

  async function doDefault(memberAddress: string) {
    if (!walletAddress) {
      setError("Connect your wallet first.");
      return;
    }

    // Issue #499: Same duplicate-submission guard as doAction.
    if (submittingRef.current) return;

    if (!isSorobanContractId(circleAddress)) {
      setError(
        `Invalid circle address "${shortAddress(circleAddress)}". ` +
          "Expected a C-prefixed 56-character Soroban contract ID.",
      );
      return;
    }

    // Data completeness guard ΓÇö same defence-in-depth as doAction
    if (dataReadiness !== "ready") {
      setError(
        dataReadiness === "stale"
          ? "Circle data is out of date. Please refresh before marking a default."
          : "Circle data is still loading. Wait a moment and try again.",
      );
      return;
    }

    // Clear stale action state before the gate check so the user always sees
    // fresh output for this attempt.
    setError("");
    setSuccess(null);
    setRetryAction(null);
    setErrorTypedError(null);

    // Build snapshot for the TARGET member's contribution status
    const targetContributed =
      data.currentRound != null
        ? data.currentRound.contributions.some(
            (c) => c.member_address === memberAddress,
          )
        : false; // when currentRound is null, fail safe: assume not contributed

    const snapshot = buildAppSnapshot(
      data.circle.status,
      currentRound,
      data.circle.deadline_ledger,
      data.latestLedger,
      data.members.map((m) => m.member_address),
      false,
      targetContributed,
      data.currentRound?.contributions.length ?? 0,
      networkCheck,
      dataFetchedAtMs, // ΓåÉ correct: use data fetch time
    );

    const gate = computeActionEligibility("default", snapshot);
    if (isGateBlocked(gate)) {
      setError(gate.message);
      if (gate.reason === "stale_snapshot") {
        setRetryAction(() => () => doDefault(memberAddress));
      }
      return;
    }

    submittingRef.current = true;
    setLoading("default");

    try {
      const result = await invokeContract(
        circleAddress,
        "mark_default",
        [new Address(memberAddress).toScVal()],
        walletAddress,
      );
      if (!result.success) {
        const errMsg = result.typedError?.message || result.error || "Transaction failed";
        setError(errMsg);
        setErrorTypedError(result.typedError ?? null);
        if (isRetryableError(errMsg)) {
          setRetryAction(() => () => doDefault(memberAddress));
        }
      } else {
        setSuccess({
          message: `${shortAddress(memberAddress)} marked as defaulted for round ${currentRound}.`,
          txHash: result.txHash,
        });
        const ctrl = new AbortController();
        await postActionRefresh(ctrl);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      setErrorTypedError(parseContractError(message));
      if (isRetryableError(message)) {
        setRetryAction(() => () => doDefault(memberAddress));
      }
    } finally {
      setLoading(null);
      submittingRef.current = false;
    }
  }

  // ΓöÇΓöÇ Accessibility ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  //
  // The progressAnnouncement feeds a sr-only live region. When status or round
  // changes after a post-action refresh the region content changes, but a
  // static node doesn't guarantee re-announcement in all screen readers.
  // Using the announcement string as the element's `key` remounts the node on
  // every change, which reliably triggers the live region in NVDA, JAWS, and
  // VoiceOver without an extra useEffect.

  const totalRounds = data.circle.total_rounds;
  const progressAnnouncement =
    `Circle status: ${data.circle.status}.` +
    (Number.isFinite(totalRounds) && totalRounds > 0
      ? ` Round ${Math.max(0, currentRound)} of ${totalRounds}.`
      : "");

  const successTxUrl = success?.txHash
    ? getExplorerLink(ACTIVE_NETWORK, "tx", success.txHash)
    : null;

<<<<<<< HEAD
  // GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½ Render GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½GÃ¯Â¿Â½Ã¯Â¿Â½

  return (
    <div className="space-y-8">
      {/*
        Accessible live-region portal — visually hidden, always in the DOM.
        Renders two sr-only <span> elements (polite + assertive) that screen
        readers watch for state-change announcements. Must appear before any
        content so it is in the accessibility tree when subsequent state changes
        trigger announcements.
      */}
      <AnnouncerPortal />

      <a href="/transactions" className="text-sm underline">Reopen recent transaction status</a>
=======
  // ΓöÇΓöÇ Render ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

  return (
    <div className="space-y-8">
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

      {/*
        Live announcement of status / round changes.
        `key={progressAnnouncement}` remounts the element whenever the text
        changes (e.g. after a post-action refresh updates the status or round),
        ensuring screen readers re-announce the new state reliably across NVDA,
<<<<<<< HEAD
        JAWS, and VoiceOver GÃ¯Â¿Â½Ã¯Â¿Â½ all of which require the DOM node to be (re)inserted
=======
        JAWS, and VoiceOver ΓÇö all of which require the DOM node to be (re)inserted
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        into a live region for the announcement to fire.
      */}
      <p
        key={progressAnnouncement}
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {progressAnnouncement}
      </p>

<<<<<<< HEAD
      {/* Data state banners GÃ¯Â¿Â½Ã¯Â¿Â½ shown above the action panel so the user
=======
      {/* Data state banners ΓÇö shown above the action panel so the user
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          understands why actions are locked before they try to click */}
      {dataReadiness === "stale" && (
        <StaleDataBanner
          onRefresh={handleManualRefresh}
          isRefreshing={isManualRefreshing}
        />
      )}

      {dataReadiness === "partial" && (
        <PartialDataBanner
          data={data}
          onRefresh={handleManualRefresh}
          isRefreshing={isManualRefreshing}
        />
      )}

      {dataReadiness === "refreshing" && (
        <div
          role="status"
          aria-live="polite"
          className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-4 flex items-center gap-3 text-sm text-slate-600"
        >
          <span
            className="inline-block w-4 h-4 border-2 border-slate-300 border-t-brand-600 rounded-full animate-spin"
            aria-hidden="true"
          />
<<<<<<< HEAD
          Refreshing circle dataGÃ‡Âª
=======
          Refreshing circle dataΓÇª
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        </div>
      )}

      {networkWarning && (
        <div
          role={networkMismatch?.kind === "mismatch" ? "alert" : "status"}
          aria-live="polite"
          className={clsx(
            "border rounded-xl px-5 py-4 flex items-start gap-3 text-sm",
            networkMismatch?.kind === "mismatch"
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-amber-50 border-amber-200 text-amber-800",
          )}
        >
          <span className="text-xl mt-0.5" aria-hidden="true">!</span>
          <div>
            <p className="font-semibold">
              {networkMismatch?.kind === "mismatch"
                ? "Wrong wallet network"
                : "Wallet network not verified"}
            </p>
            <p className="mt-1">{networkWarning}</p>
          </div>
        </div>
      )}

      {manualRefreshError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 flex items-start gap-3 text-sm text-red-700"
        >
<<<<<<< HEAD
          <span className="text-xl mt-0.5" aria-hidden="true">GÃ¯Â¿Â½Ã¯Â¿Â½n+Ã¯Â¿Â½</span>
=======
          <span className="text-xl mt-0.5" aria-hidden="true">ΓÜá∩╕Å</span>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          <div>
            <p className="font-semibold">Refresh failed</p>
            <p className="mt-1">{manualRefreshError}</p>
            <button
              onClick={handleManualRefresh}
              disabled={isManualRefreshing}
              className="mt-2 text-xs font-medium underline hover:text-red-900 disabled:opacity-50"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Workflow explanation */}
      <WorkflowBanner
        status={data.circle.status}
        isMember={isMember}
        walletLoadState={walletLoadState}
        walletAddress={walletAddress}
        alreadyContributed={myContributedThisRound}
        currentRound={currentRound}
        totalRounds={data.circle.total_rounds}
      />

<<<<<<< HEAD
      {/* Join introduction panel Ã¯Â¿Â½ advisory only, shown to non-members */}
      {!isMember && walletLoadState !== "loading" && (
        <JoinIntroBanner
          content={buildJoinIntroContent({
            status: data.circle.status,
            joinedCount: data.members.filter(
              (m) => BigInt(m.collateral || "0") > 0n,
            ).length,
            memberCount: data.circle.member_count,
            roundAmountStroops: data.circle.round_amount,
            isMember: false,
            walletState: walletLoadState as "not_installed" | "disconnected" | "connected",
            networkName: ACTIVE_NETWORK,
            networkMismatch: networkMismatch?.kind === "mismatch",
          })}
        />
      )}

=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
      {/* Action panel */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="font-semibold text-slate-800 mb-4">Actions</h2>

        {error && (
          <div
            role="alert"
            ref={errorRegionRef}
            tabIndex={-1}
            className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 mb-3 focus:outline-none focus:ring-2 focus:ring-red-400"
          >
            {error}
            {retryAction && (
              <button
                onClick={retryAction}
                className="ml-3 underline font-medium hover:text-red-900"
              >
                Retry
              </button>
            )}
          </div>
        )}

<<<<<<< HEAD
        {/* Diagnostics panel GÃ¯Â¿Â½Ã¯Â¿Â½ shown when there is an active transaction error.
=======
        {/* Diagnostics panel ΓÇö shown when there is an active transaction error.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            Collapsed by default; user must explicitly expand and generate the
            bundle. Nothing is sent to a server automatically. */}
        {error && (
          <div className="mb-3">
            <DiagnosticsPanel
<<<<<<< HEAD
              operation={errorOperation}
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              typedError={errorTypedError}
              txHash={errorTxHash}
            />
          </div>
        )}

        {success && (
          <div
            className="bg-brand-50 border border-brand-200 rounded-lg p-3 text-sm text-brand-700 mb-3 space-y-2 focus:outline-none"
            role="status"
            aria-live="polite"
            ref={successRegionRef}
            tabIndex={-1}
          >
            <p>
<<<<<<< HEAD
              <span aria-hidden="true">GÃ¯Â¿Â½Ã¯Â¿Â½ </span>
=======
              <span aria-hidden="true">Γ£à </span>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              {success.message}
            </p>
            {success.txHash && (
              <p className="text-xs">
                Tx:{" "}
                {successTxUrl ? (
                  <a
                    href={successTxUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono underline hover:text-brand-900"
                    title={success.txHash}
                  >
                    {shortAddress(success.txHash)}
                  </a>
                ) : (
                  <span className="font-mono" title={success.txHash}>
                    {shortAddress(success.txHash)}
                  </span>
                )}
              </p>
            )}
            {refreshState === "refreshing" && (
              <p className="flex items-center gap-1.5 text-xs text-brand-600">
                <span
                  className="inline-block w-3 h-3 border-2 border-brand-300 border-t-brand-600 rounded-full animate-spin"
                  aria-hidden="true"
                />
<<<<<<< HEAD
                Refreshing circle dataGÃ‡Âª
              </p>
            )}
            {awaitingIndex && refreshState !== "refreshing" && (
              <p className="text-xs text-slate-500" role="status">
                Transaction confirmed on-chain. Waiting for the indexer to
                show it Ã¯Â¿Â½ this page will update automatically, or{" "}
                <button
                  onClick={handleManualRefresh}
                  disabled={isManualRefreshing}
                  className="underline font-medium hover:text-slate-700 disabled:opacity-50"
                >
                  refresh manually
                </button>
                .
              </p>
            )}
            {refreshState === "error" && (
              <p className="text-xs text-amber-700">
                GÃ¯Â¿Â½Ã¯Â¿Â½n+Ã¯Â¿Â½ Could not refresh data automatically GÃ¯Â¿Â½Ã¯Â¿Â½{" "}
                <button
                  onClick={handleManualRefresh}
                  disabled={isManualRefreshing}
                  className="underline font-medium hover:text-amber-900 disabled:opacity-50"
                >
                  refresh manually
=======
                Refreshing circle dataΓÇª
              </p>
            )}
            {refreshState === "error" && (
              <p className="text-xs text-amber-700">
                ΓÜá∩╕Å Could not refresh data automatically ΓÇö{" "}
                <button
                  onClick={handleManualRefresh}
                  disabled={isManualRefreshing}
                  className="underline font-medium hover:text-amber-900 disabled:opacity-50"
                >
                  refresh manually
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                </button>{" "}
                to see the latest state.
              </p>
            )}
          </div>
        )}

        {actionReview && (
          <div
            ref={actionReviewRef}
            role="alertdialog"
            aria-modal="false"
            aria-labelledby="action-review-title"
            className="bg-blue-50 border border-blue-300 rounded-lg p-4 mb-3 space-y-3"
          >
            <h3 id="action-review-title" className="font-semibold text-blue-900 text-sm">
              Review {actionReview.action === "join"
                ? "joining this circle"
                : actionReview.action === "contribute"
                ? "your contribution"
                : actionReview.action === "payout"
                ? "this payout"
                : "closing this circle"}
            </h3>
            <dl className="text-sm space-y-1 text-blue-800">
              <div className="flex gap-2">
                <dt className="font-medium w-24 shrink-0">Circle</dt>
                <dd className="font-mono text-xs break-all">{circleAddress}</dd>
              </div>
              {actionReview.action !== "payout" && (
                <div className="flex gap-2">
                  <dt className="font-medium w-24 shrink-0">Member</dt>
                  <dd className="font-mono text-xs break-all">{actionReview.memberAddress}</dd>
                </div>
              )}
              {(actionReview.action === "contribute" || actionReview.action === "payout") && (
                <div className="flex gap-2">
                  <dt className="font-medium w-24 shrink-0">Round</dt>
                  <dd>{actionReview.roundIndex}</dd>
                </div>
              )}
              {(actionReview.action === "join" || actionReview.action === "contribute") && (
                <div className="flex gap-2">
                  <dt className="font-medium w-24 shrink-0">
                    {actionReview.action === "join" ? "Collateral" : "Contribution"}
                  </dt>
                  <dd>{formatUsdc(actionReview.roundAmount)} USDC</dd>
                </div>
              )}
              {actionReview.action === "payout" && (
                <>
                  <div className="flex gap-2">
                    <dt className="font-medium w-24 shrink-0">Pot</dt>
                    <dd>{formatUsdc(actionReview.payoutAmount)} USDC</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="font-medium w-24 shrink-0">Recipient</dt>
                    <dd className="font-mono text-xs break-all">
                      {actionReview.recipientAddress ?? "Scheduled recipient not available"}
                    </dd>
                  </div>
                </>
              )}
              {actionReview.action === "close" && (
                <>
                  <div className="flex gap-2">
                    <dt className="font-medium w-24 shrink-0">Circle status</dt>
                    <dd>{data.circle.status}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="font-medium w-24 shrink-0">Members</dt>
                    <dd>{data.members.length}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="font-medium w-24 shrink-0">Est. return</dt>
                    <dd>{formatUsdc(actionReview.remainingCollateral)} USDC</dd>
                  </div>
                </>
              )}
              <div className="flex gap-2">
                <dt className="font-medium w-24 shrink-0">Network</dt>
                <dd>{ACTIVE_NETWORK}</dd>
              </div>
            </dl>
            <p className="text-xs text-blue-800">
              {actionReview.action === "join"
                ? "Joining transfers this collateral from your wallet to the circle contract and records your place in the rotation."
                : actionReview.action === "contribute"
                ? "This submits your round contribution to the circle contract to be pooled with other members."
                : actionReview.action === "payout"
                ? `If confirmed on-chain, this transfers the round pot to the scheduled recipient${actionReview.recipientAddress ? ` ${actionReview.recipientAddress}` : ""}.`
                : "Closing settles the circle-wide collateral: each member's remaining balance is returned to that member, and the circle cannot be closed again."}
            </p>
            {actionReview.action === "close" && (
              <p className="text-xs text-blue-700">
                Estimated return is based on currently indexed collateral balances.
              </p>
            )}
            <p className="text-xs text-blue-700">
              Continuing runs the existing transaction checks before requesting wallet approval; it does not guarantee on-chain confirmation.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={dismissActionReview}
                className="px-3 py-2 text-sm rounded-lg border border-blue-400 text-blue-800 hover:bg-blue-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmActionReview}
                disabled={loading !== null || !actionsEnabled}
                className="px-3 py-2 text-sm rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Continue to wallet
              </button>
            </div>
          </div>
        )}

        {defaultConfirm && (
          <div
<<<<<<< HEAD
            ref={defaultConfirmRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="default-confirm-title"
            tabIndex={-1}
            className="bg-amber-50 border border-amber-300 rounded-lg p-4 mb-3 space-y-3 outline-none"
=======
            role="alertdialog"
            aria-modal="false"
            aria-labelledby="default-confirm-title"
            className="bg-amber-50 border border-amber-300 rounded-lg p-4 mb-3 space-y-3"
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          >
            <h3
              id="default-confirm-title"
              className="font-semibold text-amber-900 text-sm"
            >
<<<<<<< HEAD
              ?? Confirm Default
=======
              ΓÜá∩╕Å Confirm Default
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            </h3>
            <dl className="text-sm space-y-1 text-amber-800">
              <div className="flex gap-2">
                <dt className="font-medium w-16 shrink-0">Member</dt>
                <dd className="font-mono text-xs break-all">
                  {defaultConfirm.memberAddress}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="font-medium w-16 shrink-0">Round</dt>
                <dd>{defaultConfirm.roundIndex}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="font-medium w-16 shrink-0">Network</dt>
                <dd>{ACTIVE_NETWORK}</dd>
              </div>
<<<<<<< HEAD
              {(() => {
                const preview = previewDefaultPenalty(
                  data.members.find((m) => m.member_address === defaultConfirm.memberAddress)?.collateral,
                );
                if (!preview) return null;
                return (
                  <div className="flex gap-2">
                    <dt className="font-medium w-16 shrink-0">Penalty</dt>
                    <dd>
                      {formatUsdc(preview.penalty)} USDC ({preview.penalty.toString()} stroops) —
                      collateral {formatUsdc(preview.remaining)} USDC afterwards (indexed estimate)
                    </dd>
                  </div>
                );
              })()}
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              {data.circle.deadline_ledger != null && (
                <div className="flex gap-2">
                  <dt className="font-medium w-16 shrink-0">Deadline</dt>
                  <dd>
                    Ledger {data.circle.deadline_ledger.toLocaleString()}
                    {deadlinePassed && (
                      <span className="ml-1 text-red-700 font-medium">
                        (overdue)
                      </span>
                    )}
                  </dd>
                </div>
              )}
            </dl>
            <p className="text-xs text-amber-700">
<<<<<<< HEAD
              The contract deducts {PENALTY_RULE_TEXT} The forfeited amount stays
              in the circle contract. If confirmed on {ACTIVE_NETWORK}, this
              action is irreversible. Cancel if you
=======
              A penalty will be deducted from this member&apos;s locked collateral.
              This action is irreversible once confirmed on-chain. Cancel if you
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              are not certain the contribution window has closed.
            </p>
            <div className="flex gap-2">
              <button
<<<<<<< HEAD
                type="button"
                onClick={dismissDefaultConfirm}
                className="px-3 py-2 text-sm rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-100 transition-colors focus:ring-2 focus:ring-amber-500 focus:outline-none"
=======
                onClick={() => setDefaultConfirm(null)}
                className="px-3 py-2 text-sm rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-100 transition-colors"
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              >
                Cancel
              </button>
              <button
<<<<<<< HEAD
                type="button"
                onClick={() => {
                  const addr = defaultConfirm.memberAddress;
                  dismissDefaultConfirm();
                  doDefault(addr);
                }}
                disabled={loading !== null || !actionsEnabled}
                className="px-3 py-2 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus:ring-2 focus:ring-red-500 focus:outline-none"
=======
                onClick={() => {
                  const addr = defaultConfirm.memberAddress;
                  setDefaultConfirm(null);
                  doDefault(addr);
                }}
                disabled={loading !== null || !actionsEnabled}
                className="px-3 py-2 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              >
                Confirm &amp; Sign
              </button>
            </div>
          </div>
        )}

        <div className="action-group">
<<<<<<< HEAD
          {/* Wallet loading placeholder GÃ¯Â¿Â½Ã¯Â¿Â½ prevents layout shift while wallet check is in flight */}
=======
          {/* Wallet loading placeholder ΓÇö prevents layout shift while wallet check is in flight */}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          {walletLoadState === "loading" && (
            <span
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 text-sm text-slate-400"
            >
              <span
                className="inline-block w-4 h-4 border-2 border-slate-200 border-t-slate-400 rounded-full animate-spin"
                aria-hidden="true"
              />
<<<<<<< HEAD
              Checking walletGÃ‡Âª
=======
              Checking walletΓÇª
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            </span>
          )}

          {data.circle.status === "Pending" && isMember && !hasLockedCollateral && (
<<<<<<< HEAD
            <>
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            <button
              onClick={handleJoin}
              disabled={loading !== null || !actionsEnabled || !joinGate.allowed}
              aria-busy={loading === "join" ? "true" : "false"}
              aria-disabled={!actionsEnabled || !joinGate.allowed}
              aria-describedby={!joinGate.allowed ? "join-gate-reason" : undefined}
              title={
                !actionsEnabled
                  ? "Actions unavailable until circle data is fully loaded"
                  : !joinGate.allowed
                  ? joinGate.message
                  : undefined
              }
              className="bg-brand-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
            >
<<<<<<< HEAD
              {loading === "join" ? "JoiningGÃ‡Âª" : "=Ã¯Â¿Â½Ã¯Â¿Â½Ã¯Â¿Â½ Lock Collateral & Join"}
=======
              {loading === "join" ? "JoiningΓÇª" : "≡ƒöÆ Lock Collateral & Join"}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            </button>
            {!joinGate.allowed && actionsEnabled && (
              <p id="join-gate-reason" className="text-xs text-slate-500" role="note">
                {joinGate.message}
              </p>
            )}
<<<<<<< HEAD
            </>
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          )}

          {data.circle.status === "Active" &&
            isMember &&
            !myContributedThisRound && (
              <div className="flex flex-col gap-1">
                <button
                  onClick={handleContribute}
                  disabled={loading !== null || !contributeGate.allowed || !actionsEnabled}
                  aria-busy={loading === "contribute" ? "true" : "false"}
                  aria-describedby={!contributeGate.allowed ? "contribute-gate-reason" : undefined}
                  aria-disabled={!actionsEnabled || !contributeGate.allowed}
                  title={
                    !actionsEnabled
                      ? "Actions unavailable until circle data is fully loaded"
                      : !contributeGate.allowed
                      ? contributeGate.message
                      : undefined
                  }
                  className="bg-brand-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
                >
                  {loading === "contribute"
<<<<<<< HEAD
                    ? "ContributingGÃ‡Âª"
                    : `=Ã¯Â¿Â½Ã†Â¦ Contribute Round ${currentRound}`}
=======
                    ? "ContributingΓÇª"
                    : `≡ƒÆ░ Contribute Round ${currentRound}`}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                </button>
                {!contributeGate.allowed && actionsEnabled && (
                  <p
                    id="contribute-gate-reason"
                    className="text-xs text-slate-500"
                    role="note"
                  >
                    {contributeGate.message}
                  </p>
                )}
              </div>
            )}

          {data.circle.status === "Active" && (
            <div className="flex flex-col gap-1">
              <button
                onClick={handlePayout}
                disabled={loading !== null || !payoutGate.allowed || !actionsEnabled}
                aria-busy={loading === "payout" ? "true" : "false"}
                aria-describedby={!payoutGate.allowed ? "payout-gate-reason" : undefined}
                aria-disabled={!actionsEnabled || !payoutGate.allowed}
                title={
                  !actionsEnabled
                    ? "Actions unavailable until circle data is fully loaded"
                    : !payoutGate.allowed
                    ? payoutGate.message
                    : undefined
                }
                className="bg-blue-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
              >
<<<<<<< HEAD
                {loading === "payout" ? "Paying outGÃ‡Âª" : "=Ã¯Â¿Â½Ã„Â» Trigger Payout"}
=======
                {loading === "payout" ? "Paying outΓÇª" : "≡ƒÄ» Trigger Payout"}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
              </button>
              {!payoutGate.allowed && actionsEnabled && (
                <p
                  id="payout-gate-reason"
                  className="text-xs text-slate-500"
                  role="note"
                >
                  {payoutGate.message}
                </p>
              )}
            </div>
          )}

          {(data.circle.status === "Completed" ||
            data.circle.status === "Cancelled") && (
            <>
            <button
              onClick={handleClose}
              disabled={loading !== null || !actionsEnabled || !closeGate.allowed}
              aria-busy={loading === "close" ? "true" : "false"}
              aria-disabled={!actionsEnabled || !closeGate.allowed}
              aria-describedby={!closeGate.allowed ? "close-gate-reason" : undefined}
              title={
                !actionsEnabled
                  ? "Actions unavailable until circle data is fully loaded"
                  : !closeGate.allowed
                  ? closeGate.message
                  : undefined
              }
              className="bg-slate-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-h-[44px]"
            >
<<<<<<< HEAD
              {loading === "close" ? "ClosingGÃ‡Âª" : "=Ã¯Â¿Â½Ã¯Â¿Â½Ã¯Â¿Â½ Release Collateral"}
=======
              {loading === "close" ? "ClosingΓÇª" : "≡ƒöô Release Collateral"}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
            </button>
            {!closeGate.allowed && actionsEnabled && (
              <p id="close-gate-reason" className="text-xs text-slate-500" role="note">
                {closeGate.message}
              </p>
            )}
<<<<<<< HEAD
            </>
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          )}

          {loading !== null && (
            <span
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 text-sm text-slate-500 self-center"
            >
              <span
                className="inline-block w-4 h-4 border-2 border-slate-300 border-t-brand-600 rounded-full animate-spin"
                aria-hidden="true"
              />
              {/* Issue #499: show the specific action in progress, not a generic message */}
              {ACTION_LOADING_LABELS[loading]}
            </span>
          )}
        </div>
      </div>

      {/* Contribution receipt */}
      {contributionReceipt && (
        <div
          role="region"
          aria-label="Contribution receipt"
          className="bg-white rounded-xl border border-brand-200 p-5"
        >
          <h2 className="font-semibold text-slate-800 mb-3">
<<<<<<< HEAD
            <span aria-hidden="true">=Ã¯Â¿Â½Ã†Â¦ </span>Contribution Receipt
=======
            <span aria-hidden="true">≡ƒÆ│ </span>Contribution Receipt
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Round</dt>
              <dd className="font-medium text-slate-800">
                {contributionReceipt.roundIndex}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Amount contributed</dt>
              <dd className="font-medium text-slate-800">
                ${formatUsdc(contributionReceipt.amount)}
              </dd>
            </div>
            {contributionReceipt.txHash && (
              <div className="flex justify-between items-center gap-2">
                <dt className="text-slate-500 shrink-0">Transaction</dt>
                <dd className="flex items-center gap-1.5 min-w-0">
                  {contributionReceipt.explorerUrl ? (
                    <a
                      href={contributionReceipt.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-xs text-brand-600 hover:underline truncate"
                      title={contributionReceipt.txHash}
                    >
                      {shortAddress(contributionReceipt.txHash)}
                    </a>
                  ) : (
                    <span
                      className="font-mono text-xs text-slate-600 truncate"
                      title={contributionReceipt.txHash}
                    >
                      {shortAddress(contributionReceipt.txHash)}
                    </span>
                  )}
                  <button
                    onClick={handleCopyReceiptHash}
                    className="shrink-0 text-xs text-slate-400 hover:text-slate-700 px-1.5 py-0.5 rounded border border-slate-200 hover:border-slate-400 transition-colors"
                    title="Copy full transaction hash"
                    aria-label="Copy transaction hash"
                  >
                    {receiptCopyState === "success"
                      ? "Copied!"
                      : receiptCopyState === "error"
                      ? "Failed"
                      : "Copy"}
                  </button>
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* Round deadline countdown */}
      <RoundDeadlineStatus
        deadlineLedger={data.circle.deadline_ledger}
        latestLedger={data.latestLedger}
        status={data.circle.status}
        fetchedAtMs={dataFetchedAtMs}
        checkpointTime={data.checkpointTime ?? null}
      />

      {/* Rotation view */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
<<<<<<< HEAD
        {/* Issue #697: Show data source and freshness on the member list section.
            The freshness state is derived from the indexer checkpoint timestamp.
            "unknown freshness" is shown explicitly when checkpointTime is absent
            Ã¯Â¿Â½ it is never silently mapped to "current". */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-slate-800">=Ã¯Â¿Â½Ã¯Â¿Â½Ã¯Â¿Â½ Rotation Order</h2>
          <span
            className="text-xs text-slate-400"
            title="Where this member data comes from and how current it is. Indexed data may lag the chain by one or more ledgers."
            aria-label={`Member list data source: Indexed. Freshness: ${classifyFreshness(data.checkpointTime)}.`}
          >
            {formatSourceLabel("indexer", classifyFreshness(data.checkpointTime))}
          </span>
        </div>
=======
        <h2 className="font-semibold text-slate-800 mb-4">≡ƒöä Rotation Order</h2>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        {data.members.length === 0 ? (
          <MemberListFallback memberCount={data.circle.member_count} />
        ) : (
        <>
        <div className="space-y-2">
          {data.members.map((member, i) => {
            const isPaid = i < currentRound;
            const isNext =
              i === currentRound && data.circle.status === "Active";
            const roundForMember = data.rounds.find(
              (r) => r.roundIndex === i && r.status === "completed",
            );

            const contribStatus = getMemberContributionStatus(
              member,
              currentRound,
              data.circle.status,
              // Issue #498: pass the authoritative contribution list when available
              // so the badge reflects real-time on-chain state rather than the
              // potentially-lagged total_contributions counter.
              data.currentRound?.contributions ?? null,
            );

            return (
              <div
                key={member.member_address}
                className={clsx(
                  "flex items-center gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-lg border transition-all",
                  isNext
                    ? "border-brand-400 bg-brand-50"
                    : isPaid
                    ? "border-slate-200 bg-slate-50 opacity-75"
                    : "border-slate-200 bg-white",
                )}
              >
                <span className="text-slate-400 text-sm w-5 shrink-0 text-right">
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-mono text-xs text-slate-600 truncate">
                    {member.member_address}
                    {member.member_address === walletAddress && (
                      <span className="ml-1 text-brand-600 font-sans font-medium">
                        (you)
                      </span>
                    )}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <ReputationBadge
                      score={member.reputation_score}
                      size="sm"
                    />
                    {member.defaults > 0 && (
                      <span className="text-xs text-red-600 font-medium">
<<<<<<< HEAD
                        <span aria-hidden="true">GÃ¯Â¿Â½Ã¯Â¿Â½n+Ã¯Â¿Â½ </span>
=======
                        <span aria-hidden="true">ΓÜá∩╕Å </span>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                        {member.defaults} default
                        {member.defaults > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right text-sm shrink-0 max-w-[45%] sm:max-w-none">
                  {isPaid ? (
                    <span className="text-slate-500 text-xs sm:text-sm">
<<<<<<< HEAD
                      <span aria-hidden="true">GÃ¯Â¿Â½Ã¯Â¿Â½ </span>
=======
                      <span aria-hidden="true">Γ£à </span>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                      received ${formatUsdc(roundForMember?.amount ?? "0")}
                    </span>
                  ) : isNext ? (
                    <span className="text-brand-700 font-semibold text-xs sm:text-sm">
<<<<<<< HEAD
                      <span aria-hidden="true">GÃ¯Â¿Â½Ã¯Â¿Â½ </span>
=======
                      <span aria-hidden="true">ΓåÉ </span>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                      next payout
                    </span>
                  ) : (
                    <div className="flex flex-col items-end gap-1">
                      <ContributionStatusBadge status={contribStatus} />
                      {contribStatus === "pending" &&
                        data.circle.status === "Active" &&
                        deadlinePassed &&
                        actionsEnabled && (
                          <button
                            onClick={() => handleMarkDefault(member.member_address)}
<<<<<<< HEAD
                            disabled={loading !== null || !actionsEnabled}
=======
                            disabled={loading !== null}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                            className="text-xs text-red-600 hover:text-red-800 underline disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Mark Default
                          </button>
                        )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {data.circle.status === "Active" && (
          <p className="text-xs text-slate-400 mt-3">
<<<<<<< HEAD
            Round {currentRound} -+ contributions shown for the current round only
=======
            Round {currentRound} ┬╖ contributions shown for the current round only
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </p>
        )}
        </>
        )}
      </div>

      {/* Round history */}
      {data.rounds.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
<<<<<<< HEAD
          <h2 className="font-semibold text-slate-800 mb-4">=Ã¯Â¿Â½Ã¯Â¿Â½Ã¯Â¿Â½ Round History</h2>
=======
          <h2 className="font-semibold text-slate-800 mb-4">≡ƒôï Round History</h2>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          <div className="space-y-4">
            {data.rounds.map((round) => (
              <RoundCard key={round.roundIndex} round={round} />
            ))}
          </div>
        </div>
      )}

      {/* Open rounds */}
      {data.openRounds.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
          <h2 className="font-semibold text-amber-800 mb-1">
<<<<<<< HEAD
            GÃ…Â¦ Open Rounds
=======
            ΓÅ│ Open Rounds
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </h2>
          <p className="text-xs text-amber-700 mb-3">
            These rounds have recorded contributions or defaults but have not
            been paid out yet and are not the current round. They may be the
            result of a partial ingest or a reorg; they will move to Round
            History once a payout is confirmed on-chain.
          </p>
          <div className="space-y-3">
            {data.openRounds.map((round) => (
              <RoundCard key={round.roundIndex} round={round} />
            ))}
          </div>
        </div>
      )}

      {/* Pending defaults */}
      {data.pendingDefaults.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-5">
          <h2 className="font-semibold text-red-800 mb-3">
<<<<<<< HEAD
            GÃ¯Â¿Â½Ã¯Â¿Â½n+Ã¯Â¿Â½ Defaults (current round)
=======
            ΓÜá∩╕Å Defaults (current round)
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          </h2>
          <div className="space-y-2">
            {data.pendingDefaults.map((d) => (
              <div
                key={d.member_address}
                className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-700 bg-red-100 rounded-lg px-3 py-2"
              >
                <span className="font-mono text-xs">{shortAddress(d.member_address)}</span>
                <span>Penalty: ${formatUsdc(d.penalty)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <CircleActivityTimeline circleAddress={circleAddress} />
      </div>

      {/* Per-member round summary Ã¯Â¿Â½ shown for the connected wallet member */}
      {isMember && myMember && (data.rounds.length > 0 || data.openRounds.length > 0) && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <MemberRoundSummary
            summary={computeMemberRoundSummary(
              myMember.member_address,
              [...data.rounds, ...data.openRounds, ...(data.currentRound ? [data.currentRound] : [])],
              data.circle.status as import("@/lib/circleTypes").CircleApiStatus,
            )}
          />
        </div>
      )}

      {/* Invite link */}
<<<<<<< HEAD
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-5">        <h2 className="font-semibold text-slate-700 mb-2">=Ã¯Â¿Â½Ã¯Â¿Â½Ã¯Â¿Â½ Invite link</h2>
=======
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-5">
        <h2 className="font-semibold text-slate-700 mb-2">≡ƒöù Invite link</h2>
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
        <p className="text-xs text-slate-500 mb-2">
          Share this link so members can find and join this circle:
        </p>
        <div className="flex gap-2">
          <input
            readOnly
            value={inviteUrl ?? ""}
            className="flex-1 min-w-0 font-mono text-xs bg-white border border-slate-300 rounded px-3 py-2 text-slate-600 placeholder:text-slate-400"
            onClick={(e) => (e.target as HTMLInputElement).select()}
            aria-label="Invite link for this circle"
            aria-busy={inviteUrl === null}
<<<<<<< HEAD
            placeholder="Loading invite linkGÃ‡Âª"
=======
            placeholder="Loading invite linkΓÇª"
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
          />
          <button
            onClick={handleCopyInvite}
            disabled={!inviteUrl}
            className="shrink-0 text-xs font-medium px-3 py-2 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label={
              inviteCopyState === "success"
                ? "Link copied!"
                : inviteCopyState === "error"
<<<<<<< HEAD
                ? "Copy failed GÃ¯Â¿Â½Ã¯Â¿Â½ try selecting and copying manually"
=======
                ? "Copy failed ΓÇö try selecting and copying manually"
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
                : "Copy invite link"
            }
          >
            {inviteCopyState === "success"
              ? "Copied!"
              : inviteCopyState === "error"
              ? "Failed"
              : "Copy"}
          </button>
        </div>
        {inviteCopyState === "error" && (
          <p className="text-xs text-red-600 mt-1" role="alert">
            Copy failed. Please select the link and copy it manually.
          </p>
        )}
      </div>
    </div>
  );
}
<<<<<<< HEAD
=======

// ΓöÇΓöÇΓöÇ RoundCard ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface RoundCardProps {
  round: CircleRound;
}

function RoundCard({ round }: RoundCardProps) {
  const statusLabel: Record<CircleRound["status"], string> = {
    completed: "",
    current:   "in progress",
    cancelled: "cancelled",
    open:      "open",
  };

  const statusColor: Record<CircleRound["status"], string> = {
    completed: "",
    current:   "text-amber-700 bg-amber-50 border-amber-200",
    cancelled: "text-slate-600 bg-slate-100 border-slate-300",
    open:      "text-amber-700 bg-amber-50 border-amber-200",
  };

  const txUrl = round.txHash
    ? getExplorerLink(ACTIVE_NETWORK, "tx", round.txHash)
    : null;

  return (
    <div className="border border-slate-100 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <h3 className="font-medium text-slate-800">
            Round {round.roundIndex}
          </h3>
          {round.status !== "completed" && (
            <span
              className={`text-xs font-medium border rounded-full px-2 py-0.5 ${statusColor[round.status]}`}
              aria-label={`Round status: ${statusLabel[round.status]}`}
            >
              {statusLabel[round.status]}
            </span>
          )}
        </div>

        {round.txHash ? (
          txUrl ? (
            <a
              href={txUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-brand-600 hover:underline font-mono"
              title={round.txHash}
            >
              {shortAddress(round.txHash)}
            </a>
          ) : (
            <span className="text-xs text-slate-500 font-mono" title={round.txHash}>
              {shortAddress(round.txHash)}
            </span>
          )
        ) : (
          <span className="text-xs text-slate-400 italic">awaiting payout</span>
        )}
      </div>

      {round.status === "completed" &&
        round.amount != null &&
        round.recipient != null ? (
        <p className="text-sm text-slate-600">
          <span aria-hidden="true">≡ƒÄ» </span>
          ${formatUsdc(round.amount)} paid to{" "}
          <span className="font-mono">{shortAddress(round.recipient)}</span>
        </p>
      ) : (
        <p className="text-sm text-slate-500 italic">Payout not yet triggered</p>
      )}

      <p className="text-xs text-slate-400 mt-1">
        {round.contributions.length} contribution
        {round.contributions.length !== 1 ? "s" : ""}
        {round.defaults.length > 0 && (
          <span className="text-red-500 ml-2">
            ┬╖ {round.defaults.length} default
            {round.defaults.length > 1 ? "s" : ""}
          </span>
        )}
      </p>
    </div>
  );
}

// ΓöÇΓöÇΓöÇ ContributionStatusBadge ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface ContributionStatusBadgeProps {
  status: "contributed" | "pending" | "defaulted" | "not_applicable";
}

function ContributionStatusBadge({ status }: ContributionStatusBadgeProps) {
  switch (status) {
    case "contributed":
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded-full px-2 py-0.5">
          <span aria-hidden="true">Γ£ô</span>
          <span className="sr-only">Contribution status: </span>
          contributed
        </span>
      );
    case "pending":
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
          <span aria-hidden="true">ΓÅ│</span>
          <span className="sr-only">Contribution status: </span>
          pending
        </span>
      );
    case "defaulted":
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-full px-2 py-0.5">
          <span aria-hidden="true">Γ£ù</span>
          <span className="sr-only">Contribution status: </span>
          defaulted
        </span>
      );
    case "not_applicable":
    default:
      return (
        <span className="text-slate-400 text-xs">
          <span className="sr-only">Contribution status: </span>
          waiting
        </span>
      );
  }
}
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
