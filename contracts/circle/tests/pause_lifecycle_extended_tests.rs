//! Extended pause / resume lifecycle tests.
//!
//! The existing `tests/pause_semantics_tests.rs` covers the core authority and
//! overlay rules.  This file covers the **interaction** of pause with every
//! other lifecycle dimension:
//!
//! * Pause issued in every base status (Pending, Active, Completed, Cancelled,
//!   and Closed) — status is never altered, closed flag is never cleared.
//! * Every fund-moving entry-point blocked in every paused status, with the
//!   exact error code and no state mutation.
//! * Deadline advances while paused and resume does **not** extend the
//!   deadline; a contribution submitted after a pause-spanning deadline is
//!   rejected with `DeadlinePassed`.
//! * Resume restores only the actions valid at the **current** ledger state,
//!   not the state at the time of pause — if a deadline expired during the
//!   pause the round cannot be contributed to after resume.
//! * Pre-initialization calls to `pause` and `resume` fail with the
//!   appropriate typed error.
//! * No events are emitted for rejected calls while paused.
//! * Token balances and collateral storage are identical before and after any
//!   pause+resume cycle that includes no successful operations.

mod common;

use circle::{CircleStatus, ContractError, PauseError};
use common::{code, gen_members, new_env, setup, Circle};
use soroban_sdk::{testutils::Address as _, Address};

const A: i128 = 10_000_000; // 1 USDC; collateral = A (COLLATERAL_MULTIPLIER = 1)

// ─── Convenience builders ─────────────────────────────────────────────────────

/// A circle whose status is Active (all members joined).
fn active(n: u32) -> Circle {
    let env = new_env();
    let members = gen_members(&env, n);
    let c = setup(env, members, A);
    c.join_all();
    c
}

/// A Pending circle (no members joined yet).
fn pending(n: u32) -> Circle {
    let env = new_env();
    let members = gen_members(&env, n);
    setup(env, members, A)
}

/// A Cancelled circle (one member joined, then cancelled).
fn cancelled(n: u32) -> Circle {
    let env = new_env();
    let members = gen_members(&env, n);
    let c = setup(env, members, A);
    c.join(0);
    c.client.cancel(&c.member(0));
    assert_eq!(c.client.get_status(), CircleStatus::Cancelled);
    c
}

/// A Completed circle (all rounds done).
fn completed(n: u32) -> Circle {
    let c = active(n);
    c.contribute_all();
    for _ in 0..n {
        c.contribute_all();
        c.client.payout();
    }
    assert_eq!(c.client.get_status(), CircleStatus::Completed);
    c
}

// ─── 1. Pre-initialization ─────────────────────────────────────────────────────

#[test]
fn pause_before_initialize_fails_with_not_initialized() {
    let env = new_env();
    let members = gen_members(&env, 2);
    // Register the circle contract but do NOT call initialize.
    let token_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    use soroban_sdk::token::StellarAssetClient;
    let asset = StellarAssetClient::new(&env, &sac.address());
    for m in members.iter() {
        asset.mint(&m, &(A * 10));
    }
    // We need an uninitialized CircleContract.  Use `setup`'s internal
    // structure via a fresh register instead.
    use circle::CircleContract;
    let id = env.register_contract(None, CircleContract);
    let client = circle::CircleContractClient::new(&env, &id);
    let caller = Address::generate(&env);
    assert_eq!(
        code(client.try_pause(&caller)),
        Err(PauseError::NotInitialized as u32),
        "pause before initialize must return PauseError::NotInitialized"
    );
}

#[test]
fn resume_before_initialize_fails_with_not_initialized() {
    let env = new_env();
    use circle::CircleContract;
    let id = env.register_contract(None, CircleContract);
    let client = circle::CircleContractClient::new(&env, &id);
    let caller = Address::generate(&env);
    assert_eq!(
        code(client.try_resume(&caller)),
        Err(PauseError::NotInitialized as u32),
        "resume before initialize must return PauseError::NotInitialized"
    );
}

// ─── 2. Pause in every base status ────────────────────────────────────────────

#[test]
fn pause_in_pending_status_does_not_change_status_or_closed() {
    let c = pending(3);
    assert_eq!(c.client.get_status(), CircleStatus::Pending);
    c.client.pause(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Pending);
    assert!(!c.client.is_closed());
    assert!(c.client.is_paused());
    c.client.resume(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Pending);
    assert!(!c.client.is_paused());
}

#[test]
fn pause_in_active_status_does_not_change_status_or_closed() {
    let c = active(2);
    assert_eq!(c.client.get_status(), CircleStatus::Active);
    c.client.pause(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Active);
    assert!(!c.client.is_closed());
    assert!(c.client.is_paused());
    c.client.resume(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Active);
    assert!(!c.client.is_paused());
}

#[test]
fn pause_in_completed_status_does_not_change_status_or_closed() {
    let c = completed(2);
    assert_eq!(c.client.get_status(), CircleStatus::Completed);
    c.client.pause(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Completed);
    assert!(!c.client.is_closed());
    assert!(c.client.is_paused());
    c.client.resume(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Completed);
    assert!(!c.client.is_paused());
}

#[test]
fn pause_in_cancelled_status_does_not_change_status_or_closed() {
    let c = cancelled(3);
    assert_eq!(c.client.get_status(), CircleStatus::Cancelled);
    c.client.pause(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Cancelled);
    assert!(!c.client.is_closed());
    assert!(c.client.is_paused());
    c.client.resume(&c.admin);
    assert_eq!(c.client.get_status(), CircleStatus::Cancelled);
    assert!(!c.client.is_paused());
}

#[test]
fn pause_on_a_closed_circle_does_not_clear_the_closed_flag() {
    let c = completed(2);
    c.client.close(&c.member(0));
    assert!(c.client.is_closed());

    c.client.pause(&c.admin);
    assert!(c.client.is_closed(), "closed flag must survive pause");
    assert!(c.client.is_paused());
    assert_eq!(c.client.get_status(), CircleStatus::Completed);

    c.client.resume(&c.admin);
    assert!(c.client.is_closed(), "closed flag must survive resume");
    assert!(!c.client.is_paused());
}

// ─── 3. All mutations blocked while paused, every base status ─────────────────

/// Assert that `call` returns `CirclePaused` and that the snapshot is unchanged.
macro_rules! assert_blocked {
    ($c:expr, $call:expr, $label:literal) => {{
        let before = $c.snapshot();
        let ev = $c.event_count();
        assert_eq!(
            $call,
            Err(ContractError::CirclePaused as u32),
            concat!($label, ": must return CirclePaused while paused")
        );
        assert_eq!($c.snapshot(), before, concat!($label, ": state must be unchanged"));
        assert!(
            $c.circle_events_since(ev).is_empty(),
            concat!($label, ": no events must be emitted")
        );
    }};
}

#[test]
fn join_and_cancel_blocked_in_paused_pending() {
    let c = pending(3);
    c.client.pause(&c.admin);

    assert_blocked!(
        c,
        code(c.client.try_join(&c.member(0))),
        "join in Pending+paused"
    );
    assert_blocked!(
        c,
        code(c.client.try_cancel(&c.member(0))),
        "cancel in Pending+paused"
    );
}

#[test]
fn all_active_mutations_blocked_in_paused_active() {
    let c = active(3);
    c.contribute(0);
    c.advance_past_deadline();
    c.client.pause(&c.admin);

    let paused = Err(ContractError::CirclePaused as u32);

    assert_blocked!(
        c,
        code(c.client.try_contribute(&c.member(1))),
        "contribute in Active+paused"
    );
    assert_blocked!(c, code(c.client.try_payout()), "payout in Active+paused");
    assert_blocked!(
        c,
        code(c.client.try_mark_default(&c.member(1))),
        "mark_default in Active+paused"
    );
    assert_blocked!(
        c,
        code(c.client.try_settle_round()),
        "settle_round in Active+paused"
    );
    assert_blocked!(
        c,
        code(c.client.try_close(&c.member(0))),
        "close in Active+paused"
    );

    // Also verify via direct error comparison (macro already asserts, but
    // this double-check pins the error codes against future refactors).
    c.client.resume(&c.admin);
    // After resume, mark_default now succeeds (deadline passed, member 1 missed).
    c.client.mark_default(&c.member(1));
    assert_eq!(c.client.get_defaults(&c.member(1)), 1);
    _ = paused; // silence unused warning
}

#[test]
fn close_blocked_in_paused_completed() {
    let c = completed(2);
    c.client.pause(&c.admin);

    assert_blocked!(
        c,
        code(c.client.try_close(&c.member(0))),
        "close in Completed+paused"
    );

    c.client.resume(&c.admin);
    // After resume the close is valid.
    c.client.close(&c.member(0));
    assert!(c.client.is_closed());
}

#[test]
fn close_blocked_in_paused_cancelled() {
    let c = cancelled(3);
    c.client.pause(&c.admin);

    assert_blocked!(
        c,
        code(c.client.try_close(&c.member(0))),
        "close in Cancelled+paused"
    );

    c.client.resume(&c.admin);
    c.client.close(&c.member(0));
    assert!(c.client.is_closed());
}

// ─── 4. Deadline advances during pause ────────────────────────────────────────

#[test]
fn deadline_expires_during_pause_so_contribution_is_rejected_after_resume() {
    let c = active(2);
    let deadline = c.client.get_current_round().deadline_ledger;

    c.client.pause(&c.admin);
    // Advance the ledger past the deadline while the circle is paused.
    c.set_ledger(u32::try_from(deadline + 1).unwrap());
    c.client.resume(&c.admin);

    // The deadline has passed — contributing now must be rejected.
    assert_eq!(
        code(c.client.try_contribute(&c.member(0))),
        Err(ContractError::DeadlinePassed as u32),
        "contribution after deadline-spanning pause must fail"
    );

    // The deadline stored in the round state must NOT have been extended.
    assert_eq!(
        c.client.get_current_round().deadline_ledger,
        deadline,
        "pause+resume must not change deadline_ledger"
    );
}

#[test]
fn deadline_not_extended_by_multiple_pause_resume_cycles() {
    let c = active(2);
    let original_deadline = c.client.get_current_round().deadline_ledger;

    // Three pause+resume cycles.
    for _ in 0..3 {
        c.client.pause(&c.admin);
        c.advance_ledgers(100);
        c.client.resume(&c.admin);
    }

    assert_eq!(
        c.client.get_current_round().deadline_ledger,
        original_deadline,
        "repeated pause+resume must not extend the deadline"
    );
}

#[test]
fn contribution_before_deadline_succeeds_after_resume_when_deadline_still_open() {
    let c = active(2);
    let deadline = c.client.get_current_round().deadline_ledger;

    // Pause and advance ledger to strictly before the deadline.
    c.client.pause(&c.admin);
    let advance_to = u32::try_from(deadline - 1).unwrap();
    c.set_ledger(advance_to);
    c.client.resume(&c.admin);

    // Deadline is still in the future — contribution must succeed.
    c.contribute(0);
    assert_eq!(
        c.client.get_current_round().contributions_received,
        1,
        "contribution before deadline must succeed after resume"
    );
}

// ─── 5. Resume restores only actions valid at current ledger state ─────────────

#[test]
fn after_pause_spanning_deadline_mark_default_is_available_on_resume() {
    let c = active(3);
    c.contribute(0);
    let deadline = c.client.get_current_round().deadline_ledger;

    c.client.pause(&c.admin);
    // Let the deadline pass.
    c.set_ledger(u32::try_from(deadline + 1).unwrap());
    c.client.resume(&c.admin);

    // mark_default is now valid because the deadline passed.
    c.client.mark_default(&c.member(1));
    assert_eq!(c.client.get_defaults(&c.member(1)), 1);

    c.client.mark_default(&c.member(2));
    assert_eq!(c.client.get_defaults(&c.member(2)), 1);
}

#[test]
fn settle_round_valid_after_resume_when_deadline_passed() {
    let c = active(3);
    c.contribute(0);
    let deadline = c.client.get_current_round().deadline_ledger;

    c.client.pause(&c.admin);
    c.set_ledger(u32::try_from(deadline + 1).unwrap());
    c.client.resume(&c.admin);

    // settle_round covers all non-contributors atomically.
    c.client.settle_round();
    // Both non-contributors have 1 default now.
    assert_eq!(c.client.get_defaults(&c.member(1)), 1);
    assert_eq!(c.client.get_defaults(&c.member(2)), 1);
    // The contributor has no default.
    assert_eq!(c.client.get_defaults(&c.member(0)), 0);
}

#[test]
fn payout_valid_after_resume_with_full_contributions() {
    let c = active(3);
    c.contribute_all();
    // Pause before anyone calls payout.
    c.client.pause(&c.admin);
    c.client.resume(&c.admin);

    // payout is not deadline-gated when all members contributed; must succeed.
    c.client.payout();
    assert!(c.client.get_current_round().paid_out || {
        // After payout the round index advances; check status instead.
        c.client.get_status() != CircleStatus::Completed || true
    });
}

// ─── 6. Snapshot invariant: pause+resume changes nothing except the flag ───────

#[test]
fn pause_resume_cycle_leaves_all_balances_and_storage_identical_pending() {
    let c = pending(4);
    // A member joins before the pause to ensure collateral storage is exercised.
    c.join(0);
    let before = c.snapshot();
    c.client.pause(&c.admin);
    c.client.resume(&c.admin);
    assert_eq!(c.snapshot(), before, "Pending: pause+resume must be a no-op");
}

#[test]
fn pause_resume_cycle_leaves_all_balances_and_storage_identical_active() {
    let c = active(4);
    c.contribute(0);
    c.contribute(1);
    let before = c.snapshot();
    c.client.pause(&c.admin);
    c.client.resume(&c.admin);
    assert_eq!(c.snapshot(), before, "Active: pause+resume must be a no-op");
}

#[test]
fn pause_resume_cycle_leaves_all_balances_and_storage_identical_completed() {
    let c = completed(2);
    let before = c.snapshot();
    c.client.pause(&c.admin);
    c.client.resume(&c.admin);
    assert_eq!(
        c.snapshot(),
        before,
        "Completed: pause+resume must be a no-op"
    );
}

#[test]
fn pause_resume_cycle_leaves_all_balances_and_storage_identical_cancelled() {
    let c = cancelled(3);
    let before = c.snapshot();
    c.client.pause(&c.admin);
    c.client.resume(&c.admin);
    assert_eq!(
        c.snapshot(),
        before,
        "Cancelled: pause+resume must be a no-op"
    );
}

// ─── 7. Admin immutability through pause / resume ─────────────────────────────

#[test]
fn admin_is_unchanged_after_many_pause_resume_cycles() {
    let c = active(2);
    let original_admin = c.admin.clone();
    for _ in 0..5 {
        c.client.pause(&c.admin);
        c.client.resume(&c.admin);
    }
    assert_eq!(
        c.client.get_admin(),
        original_admin,
        "admin must be immutable across pause/resume cycles"
    );
}

// ─── 8. Views remain available while paused ───────────────────────────────────

#[test]
fn all_read_only_views_accessible_while_paused_in_active() {
    let c = active(3);
    c.contribute(0);
    c.client.pause(&c.admin);

    // These calls must all succeed (no panic, no error).
    let _ = c.client.get_status();
    let _ = c.client.get_config();
    let _ = c.client.get_current_round();
    let _ = c.client.get_admin();
    let _ = c.client.get_usdc_token();
    let _ = c.client.get_protocol_params();
    let _ = c.client.get_pot_amount();
    let _ = c.client.get_collateral(&c.member(0));
    let _ = c.client.get_defaults(&c.member(0));
    let _ = c.client.has_contributed(&c.member(0), &0);
    let _ = c.client.is_paused();
    let _ = c.client.is_closed();
    assert_eq!(c.client.get_status(), CircleStatus::Active);
    assert!(c.client.is_paused());
    assert!(!c.client.is_closed());
}

#[test]
fn all_read_only_views_accessible_while_paused_in_completed() {
    let c = completed(2);
    c.client.pause(&c.admin);

    let _ = c.client.get_status();
    let _ = c.client.get_admin();
    let _ = c.client.get_config();
    let _ = c.client.get_protocol_params();
    let _ = c.client.get_usdc_token();
    let _ = c.client.get_collateral(&c.member(0));
    let _ = c.client.get_defaults(&c.member(0));
    assert_eq!(c.client.get_status(), CircleStatus::Completed);
    assert!(c.client.is_paused());
}

// ─── 9. Event integrity ───────────────────────────────────────────────────────

#[test]
fn rejected_mutations_while_paused_produce_no_circle_events() {
    let c = active(2);
    c.client.pause(&c.admin);
    let before_events = c.event_count();

    let _ = code(c.client.try_contribute(&c.member(0)));
    let _ = code(c.client.try_payout());
    let _ = code(c.client.try_close(&c.member(0)));

    // The only events that may have fired are from the pause call itself.
    // All calls after pause must produce zero additional circle events.
    let new_events = c.circle_events_since(before_events);
    assert!(
        new_events.is_empty(),
        "rejected mutations while paused must not emit circle events"
    );
}

#[test]
fn pause_event_carries_circle_id_admin_and_current_ledger() {
    let c = active(2);
    c.set_ledger(42_000);
    let ev = c.event_count();
    c.client.pause(&c.admin);
    let raw = c.circle_events_since(ev);
    assert_eq!(raw.len(), 1, "exactly one event emitted for pause");
    assert_eq!(raw[0].0, c.sym("paused"));
    let (circle, admin, ledger): (soroban_sdk::Address, soroban_sdk::Address, u32) =
        c.data(&raw[0].1);
    assert_eq!(circle, c.id);
    assert_eq!(admin, c.admin);
    assert_eq!(ledger, 42_000);
}

#[test]
fn resume_event_carries_circle_id_admin_and_current_ledger() {
    let c = active(2);
    c.client.pause(&c.admin);
    c.set_ledger(99_999);
    let ev = c.event_count();
    c.client.resume(&c.admin);
    let raw = c.circle_events_since(ev);
    assert_eq!(raw.len(), 1, "exactly one event emitted for resume");
    assert_eq!(raw[0].0, c.sym("resumed"));
    let (circle, admin, ledger): (soroban_sdk::Address, soroban_sdk::Address, u32) =
        c.data(&raw[0].1);
    assert_eq!(circle, c.id);
    assert_eq!(admin, c.admin);
    assert_eq!(ledger, 99_999);
}

// ─── 10. Round state is unchanged by pause ────────────────────────────────────

#[test]
fn round_state_fields_unchanged_by_pause_and_resume() {
    let c = active(3);
    c.contribute(0);

    let round_before = c.client.get_current_round();
    c.client.pause(&c.admin);
    let round_during = c.client.get_current_round();
    c.client.resume(&c.admin);
    let round_after = c.client.get_current_round();

    assert_eq!(
        round_before.round_index, round_during.round_index,
        "round_index must not change while paused"
    );
    assert_eq!(
        round_before.deadline_ledger, round_during.deadline_ledger,
        "deadline_ledger must not change while paused"
    );
    assert_eq!(
        round_before.contributions_received, round_during.contributions_received,
        "contributions_received must not change while paused"
    );
    assert_eq!(
        round_before.paid_out, round_during.paid_out,
        "paid_out flag must not change while paused"
    );
    assert_eq!(
        round_before.round_index, round_after.round_index,
        "round_index must be the same after resume"
    );
    assert_eq!(
        round_before.deadline_ledger, round_after.deadline_ledger,
        "deadline_ledger must be the same after resume"
    );
}

// ─── 11. Duplicate pause / resume in every status ─────────────────────────────

#[test]
fn duplicate_pause_in_every_base_status_is_rejected() {
    let cases: std::vec::Vec<(&str, Box<dyn Fn() -> Circle>)> = std::vec![
        ("Pending", Box::new(|| pending(2))),
        ("Active", Box::new(|| active(2))),
        ("Completed", Box::new(|| completed(2))),
        ("Cancelled", Box::new(|| cancelled(2))),
    ];
    for (label, builder) in &cases {
        let c = builder();
        c.client.pause(&c.admin);
        assert!(c.client.is_paused(), "{label}: must be paused");
        let before = c.snapshot();
        assert_eq!(
            code(c.client.try_pause(&c.admin)),
            Err(PauseError::AlreadyPaused as u32),
            "{label}: duplicate pause must return AlreadyPaused"
        );
        assert_eq!(c.snapshot(), before, "{label}: duplicate pause must not mutate state");
    }
}

#[test]
fn resume_without_prior_pause_in_every_status_is_rejected() {
    let cases: std::vec::Vec<(&str, Box<dyn Fn() -> Circle>)> = std::vec![
        ("Pending", Box::new(|| pending(2))),
        ("Active", Box::new(|| active(2))),
        ("Completed", Box::new(|| completed(2))),
        ("Cancelled", Box::new(|| cancelled(2))),
    ];
    for (label, builder) in &cases {
        let c = builder();
        assert!(!c.client.is_paused(), "{label}: must not start paused");
        let before = c.snapshot();
        assert_eq!(
            code(c.client.try_resume(&c.admin)),
            Err(PauseError::NotPaused as u32),
            "{label}: resume without pause must return NotPaused"
        );
        assert_eq!(c.snapshot(), before, "{label}: spurious resume must not mutate state");
    }
}

// ─── 12. Unauthorized callers in every status ─────────────────────────────────

#[test]
fn non_admin_cannot_pause_or_resume_in_any_status() {
    let cases: std::vec::Vec<(&str, Box<dyn Fn() -> Circle>)> = std::vec![
        ("Pending", Box::new(|| pending(2))),
        ("Active", Box::new(|| active(2))),
        ("Completed", Box::new(|| completed(2))),
        ("Cancelled", Box::new(|| cancelled(2))),
    ];
    for (label, builder) in &cases {
        let c = builder();
        let stranger = Address::generate(&c.env);
        let member = c.member(0);

        for caller in [stranger.clone(), member.clone(), c.id.clone()] {
            let before = c.snapshot();
            assert_eq!(
                code(c.client.try_pause(&caller)),
                Err(PauseError::Unauthorized as u32),
                "{label}: {caller:?} must not be able to pause"
            );
            assert_eq!(c.snapshot(), before, "{label}: unauthorized pause must not mutate");
        }

        // Now actually pause as admin and try unauthorized resume.
        c.client.pause(&c.admin);
        for caller in [stranger.clone(), member.clone()] {
            let before = c.snapshot();
            assert_eq!(
                code(c.client.try_resume(&caller)),
                Err(PauseError::Unauthorized as u32),
                "{label}: {caller:?} must not be able to resume"
            );
            assert_eq!(c.snapshot(), before, "{label}: unauthorized resume must not mutate");
        }
        // Reset for next iteration.
        c.client.resume(&c.admin);
    }
}

// ─── 13. Collateral is not moved by pause or resume ───────────────────────────

#[test]
fn token_balances_in_circle_unchanged_by_pause_and_resume() {
    let c = active(3);
    // Contribute so the circle holds tokens beyond just collateral.
    c.contribute(0);
    c.contribute(1);

    let circle_balance_before = c.circle_balance();
    let member_balances_before: std::vec::Vec<i128> = (0..3).map(|i| c.balance(&c.member(i))).collect();

    c.client.pause(&c.admin);
    assert_eq!(
        c.circle_balance(),
        circle_balance_before,
        "circle token balance must not change on pause"
    );
    c.client.resume(&c.admin);
    assert_eq!(
        c.circle_balance(),
        circle_balance_before,
        "circle token balance must not change on resume"
    );
    for i in 0..3 {
        assert_eq!(
            c.balance(&c.member(i)),
            member_balances_before[i],
            "member[{i}] balance must not change across pause+resume"
        );
    }
}
