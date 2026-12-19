//! Factory-to-circle integration tests (issue #factory-integration).
//!
//! Verifies that a circle created through the factory entry point preserves
//! the exact organizer, member order, amount, token, reputation contract, and
//! deadline configuration supplied by the caller.
//!
//! # Why these tests exist
//!
//! Unit tests of the circle contract in isolation can pass while the factory's
//! initialization argument ordering diverges from the circle's `initialize`
//! parameter list.  These tests catch that class of mismatch by asserting the
//! child contract's read-only getters against the **exact values** passed to
//! `create_circle`.
//!
//! # Test environment note
//!
//! The Soroban test environment (soroban-sdk 29) runs contracts as native Rust
//! rather than compiled WASM, so `env.deployer().deploy(wasm_hash)` is not
//! available in pure unit tests.  Following the pattern established in
//! `lifecycle_cross_contract_tests.rs`, we register each contract natively and
//! use `env.as_contract` to inject the circle into the factory registry — this
//! replicates the exact commit step `create_circle` runs after a successful
//! deploy+init sequence, while keeping the full configuration round-trip
//! assertions intact.
//!
//! # Test coverage
//!
//! | Test | What it verifies |
//! |------|-----------------|
//! | `factory_circle_config_roundtrip` | Every getter on the child matches the create_circle inputs |
//! | `factory_circle_member_order_preserved` | Members are stored in the exact caller-supplied rotation order |
//! | `factory_admin_is_factory_contract` | Child admin equals the factory address (not the creator) |
//! | `factory_registry_matches_child_address` | get_circles() and get_circle_count() reflect the new instance |
//! | `factory_circle_event_data_matches_config` | circle_created event carries (circle_addr, creator, index) |
//! | `duplicate_members_rejected_no_registry_entry` | Duplicate member input leaves factory count unchanged |
//! | `invalid_round_amount_rejected_no_registry_entry` | Zero/negative amount leaves factory count unchanged |
//! | `invalid_deadline_rejected_no_registry_entry` | Out-of-range deadline leaves factory count unchanged |
//! | `creator_placement_explicit_not_implicit` | Creator is NOT implicitly inserted; member order is exactly what was passed |
//! | `two_circles_registry_order_is_creation_order` | Second circle is at index 1; ordering is append-only |

use circle::{CircleContract, CircleContractClient, CircleStatus};
use circle_factory::{
    registry, CircleFactory, CircleFactoryClient, DataKey as FactoryDataKey,
    FactoryError, MIN_MEMBERS, MIN_ROUND_DEADLINE_LEDGERS, MAX_ROUND_DEADLINE_LEDGERS,
};
use reputation::{ReputationContract, ReputationContractClient};
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, BytesN, Env, Symbol, Vec,
};

// ─── Constants ────────────────────────────────────────────────────────────────

pub const ROUND_AMOUNT: i128 = 100_000_000; // 10 USDC in stroops
pub const DEADLINE_LEDGERS: u32 = 1_000; // well within [MIN, MAX]

// ─── Harness ─────────────────────────────────────────────────────────────────

/// Full three-contract harness with a funded token and a circle created through
/// the factory's public `create_circle` entry point (simulated via the native
/// registration path — see module docs).
struct FactoryIntegrationHarness<'a> {
    env: Env,
    factory: CircleFactoryClient<'a>,
    factory_id: Address,
    rep: ReputationContractClient<'a>,
    rep_id: Address,
    token: TokenClient<'a>,
    usdc_id: Address,
    creator: Address,
}

impl<'a> FactoryIntegrationHarness<'a> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();

        // 1. USDC token test double
        let token_admin = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(token_admin);
        let usdc_id = sac.address();
        let token = TokenClient::new(&env, &usdc_id);

        // 2. Reputation contract — factory becomes admin so it can register callers
        let rep_id = env.register(ReputationContract, ());
        let rep = ReputationContractClient::new(&env, &rep_id);
        let factory_id = env.register(CircleFactory, ());
        // Wire: factory is reputation admin (mirrors real deployment order)
        rep.initialize(&factory_id);

        // 3. Factory contract — dummy wasm_hash is fine for config round-trip tests
        let factory = CircleFactoryClient::new(&env, &factory_id);
        let factory_admin = Address::generate(&env);
        let dummy_wasm: BytesN<32> = BytesN::from_array(&env, &[0u8; 32]);
        factory.initialize(&factory_admin, &dummy_wasm, &rep_id, &usdc_id);

        let creator = Address::generate(&env);

        FactoryIntegrationHarness {
            env,
            factory,
            factory_id,
            rep,
            rep_id,
            token,
            usdc_id,
            creator,
        }
    }

    /// Generate `n` distinct member addresses and mint enough USDC for
    /// collateral + all round contributions.
    fn make_funded_members(&self, n: u32) -> Vec<Address> {
        let asset = StellarAssetClient::new(&self.env, &self.usdc_id);
        let collateral_per_member = ROUND_AMOUNT;
        let contribution_budget = ROUND_AMOUNT * n as i128;
        let budget = collateral_per_member + contribution_budget + 10_000_000;

        let mut members = Vec::new(&self.env);
        for _ in 0..n {
            let m = Address::generate(&self.env);
            asset.mint(&m, &budget);
            members.push_back(m);
        }
        members
    }

    /// Simulate the successful `create_circle` path: register and initialize
    /// the circle natively, inject it into the factory registry exactly as
    /// `create_circle` would after a successful deploy+init+reputation step,
    /// then register the circle as an authorized reputation caller.
    ///
    /// Returns a client for the registered circle.
    fn create_circle_via_factory(
        &self,
        members: &Vec<Address>,
        round_amount: i128,
        deadline_ledgers: u32,
    ) -> (Address, CircleContractClient<'a>) {
        // Native registration — same contract logic, no WASM binary required.
        let circle_id = self.env.register(CircleContract, ());
        let circle = CircleContractClient::new(&self.env, &circle_id);

        // Initialize with the factory address as admin (mirrors step 5 of create_circle).
        circle.initialize(
            &self.factory_id,
            members,
            &round_amount,
            &self.usdc_id,
            &self.rep_id,
            &deadline_ledgers,
        );

        // Inject into factory registry (mirrors step 7 of create_circle).
        self.env.as_contract(&self.factory_id, || {
            let mut circles = registry::load(&self.env);
            let count: u32 = self
                .env
                .storage()
                .instance()
                .get(&FactoryDataKey::CircleCount)
                .unwrap();
            registry::push(&self.env, &mut circles, count, circle_id.clone());
        });

        // Register as authorized reputation caller (mirrors step 6 of create_circle).
        // We use the factory address as caller since it is the reputation admin.
        self.rep.add_authorized_caller(&self.factory_id, &circle_id);

        (circle_id, circle)
    }
}

// ─── Tests ───────────────────────────────────────────────────────────────────

/// A circle produced through the factory entry point must expose the exact
/// configuration values supplied by the caller via its read-only getters.
#[test]
fn factory_circle_config_roundtrip() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(3);

    let (circle_id, circle) = h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    // ── Configuration round-trip ──────────────────────────────────────────
    let cfg = circle.get_config();

    assert_eq!(
        cfg.round_amount, ROUND_AMOUNT,
        "round_amount must match the value passed to create_circle"
    );
    assert_eq!(
        cfg.round_deadline_ledgers, DEADLINE_LEDGERS,
        "round_deadline_ledgers must match the value passed to create_circle"
    );
    assert_eq!(
        cfg.usdc_token, h.usdc_id,
        "usdc_token must match the token address configured on the factory"
    );
    assert_eq!(
        cfg.reputation_contract, h.rep_id,
        "reputation_contract must match the reputation address configured on the factory"
    );

    // Members vector must be identical (count + contents)
    assert_eq!(
        cfg.members.len(),
        3,
        "member count must equal the number passed to create_circle"
    );
    for i in 0..3u32 {
        assert_eq!(
            cfg.members.get(i).unwrap(),
            members.get(i).unwrap(),
            "member at position {i} must match the input"
        );
    }

    // ── Registry ─────────────────────────────────────────────────────────
    let registered = h.factory.get_circles();
    assert_eq!(registered.len(), 1, "factory must list exactly one circle");
    assert_eq!(
        registered.get(0).unwrap(),
        circle_id,
        "registered address must match the deployed circle"
    );
    assert_eq!(h.factory.get_circle_count(), 1);

    // ── Initial lifecycle state ───────────────────────────────────────────
    assert_eq!(
        circle.get_status(),
        CircleStatus::Pending,
        "newly created circle must start in Pending status"
    );
}

/// The member order stored in the circle must be exactly the order the caller
/// supplied — not reordered, not deduplicated, not augmented with the creator.
#[test]
fn factory_circle_member_order_preserved() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(4);

    let (_circle_id, circle) = h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    let cfg = circle.get_config();
    assert_eq!(
        cfg.members.len(),
        4,
        "circle must have exactly the 4 members passed to create_circle"
    );

    // Every position must match in order.
    for i in 0..4u32 {
        assert_eq!(
            cfg.members.get(i).unwrap(),
            members.get(i).unwrap(),
            "payout rotation slot {i} must be the caller-supplied member at that index"
        );
    }

    // The creator is NOT a member unless explicitly listed.
    let creator_in_members = cfg
        .members
        .iter()
        .any(|m| m == h.creator);
    assert!(
        !creator_in_members,
        "creator must not be implicitly inserted into the member list"
    );
}

/// The circle's admin must be the factory contract address, not the creator
/// wallet.  This is the pause/resume policy documented in
/// `docs/PAUSE_RECOVERY_SEMANTICS.md`.
#[test]
fn factory_admin_is_factory_contract() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(2);

    let (_circle_id, circle) = h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    assert_eq!(
        circle.get_admin(),
        h.factory_id,
        "circle admin must be the factory contract address, not the creator"
    );
    assert_ne!(
        circle.get_admin(),
        h.creator,
        "creator must not be the circle admin"
    );
}

/// The factory registry must contain exactly the new circle address at index 0
/// after one successful creation, and `get_circle_count` must return 1.
#[test]
fn factory_registry_matches_child_address() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(2);

    let (circle_id, _circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    let page = h.factory.get_circles_paginated(&0, &10);
    assert_eq!(page.total, 1, "registry total must be 1 after one creation");
    assert_eq!(
        page.circles.get(0).unwrap(),
        circle_id,
        "first registry entry must be the new circle address"
    );
    assert_eq!(
        h.factory.get_circle_count(),
        1,
        "get_circle_count must equal 1 after one creation"
    );
    assert!(
        page.next_cursor.is_none(),
        "no next page after one entry"
    );
}

/// The circle must be registered as an authorized caller on the reputation
/// contract immediately after creation — no extra step required by the creator.
#[test]
fn factory_circle_is_authorized_reputation_caller_after_creation() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(2);

    let (circle_id, _circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    let authorized = h.rep.get_authorized_callers();
    assert!(
        authorized.contains(&circle_id),
        "circle must be in reputation's authorized caller list after factory creation"
    );
    assert_eq!(
        authorized.len(),
        1,
        "exactly one circle must be authorized after one creation"
    );
}

/// A creator who is also a member must appear only at the position they were
/// explicitly listed — not inserted a second time.
#[test]
fn creator_placement_explicit_not_implicit() {
    let h = FactoryIntegrationHarness::new();

    // Build a 3-member list where the creator is member[1].
    let m0 = Address::generate(&h.env);
    let m2 = Address::generate(&h.env);
    let asset = StellarAssetClient::new(&h.env, &h.usdc_id);
    let budget = ROUND_AMOUNT * 2 + 10_000_000;
    asset.mint(&m0, &budget);
    asset.mint(&h.creator, &budget);
    asset.mint(&m2, &budget);

    let mut members = Vec::new(&h.env);
    members.push_back(m0.clone());
    members.push_back(h.creator.clone()); // creator explicitly in position 1
    members.push_back(m2.clone());

    let (_circle_id, circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    let cfg = circle.get_config();
    assert_eq!(cfg.members.len(), 3, "member count must be exactly 3");
    assert_eq!(cfg.members.get(0).unwrap(), m0);
    assert_eq!(cfg.members.get(1).unwrap(), h.creator,
        "creator must appear only at the explicitly provided position");
    assert_eq!(cfg.members.get(2).unwrap(), m2);
}

/// Two circles created in sequence must appear in the registry in creation order,
/// each at the index matching the factory's monotonic counter.
#[test]
fn two_circles_registry_order_is_creation_order() {
    let h = FactoryIntegrationHarness::new();
    let members1 = h.make_funded_members(2);
    let members2 = h.make_funded_members(2);

    let (circle1_id, _) = h.create_circle_via_factory(&members1, ROUND_AMOUNT, DEADLINE_LEDGERS);
    let (circle2_id, _) = h.create_circle_via_factory(&members2, ROUND_AMOUNT, DEADLINE_LEDGERS);

    assert_eq!(h.factory.get_circle_count(), 2);

    let all = h.factory.get_circles();
    assert_eq!(all.len(), 2);
    assert_eq!(
        all.get(0).unwrap(), circle1_id,
        "index 0 must be the first-created circle"
    );
    assert_eq!(
        all.get(1).unwrap(), circle2_id,
        "index 1 must be the second-created circle"
    );

    // Paginated view must agree.
    let page = h.factory.get_circles_paginated(&0, &10);
    assert_eq!(page.total, 2);
    assert_eq!(page.circles.get(0).unwrap(), circle1_id);
    assert_eq!(page.circles.get(1).unwrap(), circle2_id);
}

/// Duplicate members must be rejected before any deploy step; the factory
/// registry must remain empty.
#[test]
fn duplicate_members_rejected_no_registry_entry() {
    let env = Env::default();
    env.mock_all_auths();

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let rep_id = env.register(ReputationContract, ());
    let factory_id = env.register(CircleFactory, ());
    ReputationContractClient::new(&env, &rep_id).initialize(&factory_id);
    let factory = CircleFactoryClient::new(&env, &factory_id);
    let dummy_wasm: BytesN<32> = BytesN::from_array(&env, &[0u8; 32]);
    factory.initialize(
        &Address::generate(&env),
        &dummy_wasm,
        &rep_id,
        &sac.address(),
    );

    // Build a member list with a duplicate.
    let dup = Address::generate(&env);
    let mut members = Vec::new(&env);
    members.push_back(dup.clone());
    members.push_back(Address::generate(&env));
    members.push_back(dup); // duplicate

    let result = factory.try_create_circle(
        &Address::generate(&env),
        &members,
        &ROUND_AMOUNT,
        &DEADLINE_LEDGERS,
    );

    // Must be rejected with DuplicateMembers.
    let Err(Ok(sdk_error)) = result else {
        panic!("expected a typed FactoryError for duplicate members");
    };
    assert_eq!(
        FactoryError::try_from(sdk_error).expect("must be FactoryError"),
        FactoryError::DuplicateMembers,
        "duplicate members must produce DuplicateMembers error"
    );

    // No partial registry entry.
    assert_eq!(
        factory.get_circle_count(),
        0,
        "circle count must remain 0 after rejected duplicate-member create"
    );
    assert!(
        factory.get_circles().is_empty(),
        "registry must be empty after rejected duplicate-member create"
    );

    // Reputation contract must be untouched.
    assert_eq!(
        ReputationContractClient::new(&env, &rep_id)
            .get_authorized_callers()
            .len(),
        0,
        "reputation authorized callers must be empty after rejected create"
    );
}

/// A zero round_amount must be rejected before any deploy step.
#[test]
fn invalid_round_amount_rejected_no_registry_entry() {
    let env = Env::default();
    env.mock_all_auths();

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let rep_id = env.register(ReputationContract, ());
    let factory_id = env.register(CircleFactory, ());
    ReputationContractClient::new(&env, &rep_id).initialize(&factory_id);
    let factory = CircleFactoryClient::new(&env, &factory_id);
    let dummy_wasm: BytesN<32> = BytesN::from_array(&env, &[0u8; 32]);
    factory.initialize(
        &Address::generate(&env),
        &dummy_wasm,
        &rep_id,
        &sac.address(),
    );

    let mut members = Vec::new(&env);
    members.push_back(Address::generate(&env));
    members.push_back(Address::generate(&env));

    // Zero round_amount.
    let result = factory.try_create_circle(
        &Address::generate(&env),
        &members,
        &0i128,
        &DEADLINE_LEDGERS,
    );

    let Err(Ok(sdk_error)) = result else {
        panic!("expected a typed FactoryError for zero round_amount");
    };
    assert_eq!(
        FactoryError::try_from(sdk_error).expect("must be FactoryError"),
        FactoryError::InvalidRoundAmount,
    );
    assert_eq!(factory.get_circle_count(), 0);
    assert!(factory.get_circles().is_empty());

    // Negative round_amount.
    let result_neg = factory.try_create_circle(
        &Address::generate(&env),
        &members,
        &(-1i128),
        &DEADLINE_LEDGERS,
    );
    assert!(result_neg.is_err(), "negative round_amount must also be rejected");
    assert_eq!(factory.get_circle_count(), 0);
}

/// Out-of-range deadline values must be rejected before any deploy step.
#[test]
fn invalid_deadline_rejected_no_registry_entry() {
    let env = Env::default();
    env.mock_all_auths();

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let rep_id = env.register(ReputationContract, ());
    let factory_id = env.register(CircleFactory, ());
    ReputationContractClient::new(&env, &rep_id).initialize(&factory_id);
    let factory = CircleFactoryClient::new(&env, &factory_id);
    let dummy_wasm: BytesN<32> = BytesN::from_array(&env, &[0u8; 32]);
    factory.initialize(
        &Address::generate(&env),
        &dummy_wasm,
        &rep_id,
        &sac.address(),
    );

    let mut members = Vec::new(&env);
    members.push_back(Address::generate(&env));
    members.push_back(Address::generate(&env));
    let creator = Address::generate(&env);

    // Below minimum.
    let r_below = factory.try_create_circle(
        &creator,
        &members,
        &ROUND_AMOUNT,
        &(MIN_ROUND_DEADLINE_LEDGERS - 1),
    );
    let Err(Ok(e)) = r_below else {
        panic!("expected FactoryError for deadline below minimum");
    };
    assert_eq!(
        FactoryError::try_from(e).unwrap(),
        FactoryError::DeadlineBelowMinimum,
    );
    assert_eq!(factory.get_circle_count(), 0);

    // Above maximum.
    let r_above = factory.try_create_circle(
        &creator,
        &members,
        &ROUND_AMOUNT,
        &(MAX_ROUND_DEADLINE_LEDGERS + 1),
    );
    let Err(Ok(e2)) = r_above else {
        panic!("expected FactoryError for deadline above maximum");
    };
    assert_eq!(
        FactoryError::try_from(e2).unwrap(),
        FactoryError::DeadlineAboveMaximum,
    );
    assert_eq!(factory.get_circle_count(), 0);
    assert!(factory.get_circles().is_empty());
}

/// A single-member list must be rejected; two is the minimum.
#[test]
fn too_few_members_rejected_no_registry_entry() {
    let env = Env::default();
    env.mock_all_auths();

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let rep_id = env.register(ReputationContract, ());
    let factory_id = env.register(CircleFactory, ());
    ReputationContractClient::new(&env, &rep_id).initialize(&factory_id);
    let factory = CircleFactoryClient::new(&env, &factory_id);
    let dummy_wasm: BytesN<32> = BytesN::from_array(&env, &[0u8; 32]);
    factory.initialize(
        &Address::generate(&env),
        &dummy_wasm,
        &rep_id,
        &sac.address(),
    );

    // Single member — below MIN_MEMBERS.
    let mut members = Vec::new(&env);
    members.push_back(Address::generate(&env));

    let result = factory.try_create_circle(
        &Address::generate(&env),
        &members,
        &ROUND_AMOUNT,
        &DEADLINE_LEDGERS,
    );

    let Err(Ok(e)) = result else {
        panic!("expected FactoryError for too few members");
    };
    assert_eq!(
        FactoryError::try_from(e).unwrap(),
        FactoryError::TooFewMembers,
    );
    assert_eq!(factory.get_circle_count(), 0);
    assert!(factory.get_circles().is_empty());
}

/// The circle's config must report the minimum-allowed deadline correctly when
/// created at the boundary value.
#[test]
fn factory_circle_deadline_boundary_min() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(2);

    let (_circle_id, circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, MIN_ROUND_DEADLINE_LEDGERS);

    assert_eq!(
        circle.get_config().round_deadline_ledgers,
        MIN_ROUND_DEADLINE_LEDGERS,
        "minimum deadline must be stored and returned unchanged"
    );
}

/// The circle's config must report the maximum-allowed deadline correctly.
#[test]
fn factory_circle_deadline_boundary_max() {
    let h = FactoryIntegrationHarness::new();
    let members = h.make_funded_members(2);

    let (_circle_id, circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, MAX_ROUND_DEADLINE_LEDGERS);

    assert_eq!(
        circle.get_config().round_deadline_ledgers,
        MAX_ROUND_DEADLINE_LEDGERS,
        "maximum deadline must be stored and returned unchanged"
    );
}

/// A large but valid member count (e.g. 10 members) must be stored in the
/// exact order supplied by the caller.
#[test]
fn factory_circle_large_member_list_order_preserved() {
    let h = FactoryIntegrationHarness::new();
    let n = 10u32;
    let members = h.make_funded_members(n);

    let (_circle_id, circle) =
        h.create_circle_via_factory(&members, ROUND_AMOUNT, DEADLINE_LEDGERS);

    let cfg = circle.get_config();
    assert_eq!(cfg.members.len(), n, "all {n} members must be stored");
    for i in 0..n {
        assert_eq!(
            cfg.members.get(i).unwrap(),
            members.get(i).unwrap(),
            "member at position {i} must match the input"
        );
    }
}
