//! Round progression against the published rotation model (#1033).
//!
//! Round indices are **zero-based** (docs/MEMBER_ORDER_SEMANTICS.md): round
//! `i` pays `members[i]`, `payout` settles round `i` and opens round `i + 1`
//! in the same invocation, and settling the last round completes the circle
//! without opening another.
//!
//! Besides asserting that model, this test pins the raw XDR of every
//! current-round read and circle event in
//! `contracts/fixtures/lifecycle/round-progression.json`. The SDK
//! (`sdk/src/__tests__/roundProgression.test.ts`) and the indexer
//! (`indexer/src/roundProgression.test.ts`) decode those same bytes.
//!
//! After an intentional contract change, regenerate the trace with
//! `UPDATE_ROUND_TRACE=1` set and review the diff.

use circle::{CircleContract, CircleContractClient, CircleStatus, ContractError, RoundState};
use reputation::{ReputationContract, ReputationContractClient};
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    token::{Client as TokenClient, StellarAssetClient},
    xdr::{ContractEventBody, Limits, ScVal, WriteXdr},
    Address, Env, TryFromVal, Val, Vec,
};

const N: u32 = 3;
const AMOUNT: i128 = 10_000_000;
const DEADLINE: u32 = 1_000;
const CIRCLE: &str = "CAEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQTD2L";
/// Rotation order; deliberately not address order.
const MEMBERS: [&str; N as usize] = [
    "CABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAFNSZ",
    "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526",
    "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3",
];
/// Differs from the rotation, so join order leaking into payouts is caught.
const JOIN_ORDER: [u32; N as usize] = [2, 0, 1];
const TRACE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../fixtures/lifecycle/round-progression.json"
);

/// `(name, topics, data)` of one circle event.
type Event = (String, std::vec::Vec<ScVal>, ScVal);

struct Harness {
    env: Env,
    id: Address,
    circle: CircleContractClient<'static>,
    steps: std::vec::Vec<String>,
}

fn hex(v: &ScVal) -> String {
    let bytes = v.to_xdr(Limits::none()).unwrap();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

impl Harness {
    /// Circle events of the most recent invocation. Call before any read.
    fn events(&self) -> std::vec::Vec<Event> {
        let all = self.env.events().all().filter_by_contract(&self.id);
        all.events()
            .iter()
            .map(|e| {
                let ContractEventBody::V0(b) = &e.body;
                let topics = b.topics.to_vec();
                let ScVal::Symbol(name) = &topics[1] else { panic!("topic 1 is not a symbol") };
                (name.0.to_string(), topics, b.data.clone())
            })
            .collect()
    }

    fn decode<T: TryFromVal<Env, Val>>(&self, data: &ScVal) -> T {
        let val = Val::try_from_val(&self.env, data).unwrap();
        T::try_from_val(&self.env, &val).unwrap_or_else(|_| panic!("unexpected payload shape"))
    }

    /// Append a step to the trace: its events, then the state it left behind.
    fn record(&mut self, action: &str, events: &[Event]) {
        let round = match self.circle.try_get_current_round() {
            Ok(Ok(r)) => format!("\"{}\"", hex(&ScVal::try_from(&r).unwrap())),
            _ => "null".to_string(),
        };
        let events: std::vec::Vec<String> = events
            .iter()
            .map(|(_, topics, data)| {
                let topics: std::vec::Vec<String> =
                    topics.iter().map(|t| format!("\"{}\"", hex(t))).collect();
                format!("        {{ \"topics\": [{}], \"data\": \"{}\" }}", topics.join(", "), hex(data))
            })
            .collect();
        self.steps.push(format!(
            "    {{\n      \"action\": \"{action}\",\n      \"ledger\": {},\n      \"status\": \"{:?}\",\n      \"current_round\": {round},\n      \"events\": [\n{}\n      ]\n    }}",
            self.env.ledger().sequence(),
            self.circle.get_status(),
            events.join(",\n"),
        ));
    }

    fn json(&self) -> String {
        format!(
            "{{\n  \"schema\": \"circleup.round-progression.v1\",\n  \"checked_by\": \"contracts/circle/tests/round_progression_tests.rs\",\n  \"circle\": \"{CIRCLE}\",\n  \"members\": [\"{}\"],\n  \"steps\": [\n{}\n  ]\n}}\n",
            MEMBERS.join("\", \""),
            self.steps.join(",\n"),
        )
    }

    fn assert_open_round(&self, index: u32, contributions: u32, recipient: &Address) {
        let r: RoundState = self.circle.get_current_round();
        assert_eq!(r.round_index, index);
        assert_eq!(&r.recipient, recipient, "round {index} recipient");
        assert_eq!(r.contributions_received, contributions);
        assert!(!r.paid_out);
    }
}

fn names(events: &[Event]) -> std::vec::Vec<&str> {
    events.iter().map(|e| e.0.as_str()).collect()
}

#[test]
fn round_progression_matches_rotation_and_published_trace() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.sequence_number = 100);

    let members: std::vec::Vec<Address> =
        MEMBERS.iter().map(|m| Address::from_str(&env, m)).collect();
    let member_vec = Vec::from_slice(&env, &members);

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &sac.address());
    for m in &members {
        StellarAssetClient::new(&env, &sac.address()).mint(m, &(AMOUNT * 10));
    }
    let rep_id = env.register(ReputationContract, ());
    let rep = ReputationContractClient::new(&env, &rep_id);
    let rep_admin = Address::generate(&env);
    rep.initialize(&rep_admin);

    let id = Address::from_str(&env, CIRCLE);
    env.register_at(&id, CircleContract, ());
    rep.add_authorized_caller(&rep_admin, &id);
    let circle = CircleContractClient::new(&env, &id);
    let mut h = Harness { env: env.clone(), id, circle, steps: std::vec![] };

    // Round 0 and its recipient are fixed at initialize, while still Pending.
    h.circle.initialize(
        &Address::generate(&env), &member_vec, &AMOUNT, &sac.address(), &rep_id, &DEADLINE,
    );
    let ev = h.events();
    assert_eq!(names(&ev), ["initialized"]);
    assert_eq!(h.circle.get_status(), CircleStatus::Pending);
    h.assert_open_round(0, 0, &members[0]);
    h.record("initialize", &ev);

    let mut ev = std::vec![];
    for i in JOIN_ORDER {
        h.circle.join(&members[i as usize]);
        ev.extend(h.events());
    }
    assert_eq!(h.circle.get_status(), CircleStatus::Active);
    h.assert_open_round(0, 0, &members[0]);
    h.record("join", &ev);

    for i in 0..N {
        env.ledger().with_mut(|l| l.sequence_number += 10);
        let recipient = &members[i as usize];

        let mut ev = std::vec![];
        for m in &members {
            h.circle.contribute(m);
            ev.extend(h.events());
        }
        h.assert_open_round(i, N, recipient);
        h.record(&format!("contribute_{i}"), &ev);

        env.ledger().with_mut(|l| l.sequence_number += 10);
        let before: std::vec::Vec<i128> = members.iter().map(|m| token.balance(m)).collect();
        h.circle.payout();
        let ev = h.events();

        // The pot goes to members[i] and nobody else.
        let pot = AMOUNT * N as i128;
        for (j, m) in members.iter().enumerate() {
            let expected = if j == i as usize { pot } else { 0 };
            assert_eq!(token.balance(m) - before[j], expected, "round {i}, member {j}");
        }
        let (_, to, amount, index): (Address, Address, i128, u32) = h.decode(&ev[0].2);
        assert_eq!((&to, amount, index), (recipient, pot, i));

        if i + 1 < N {
            assert_eq!(names(&ev), ["payout", "round_started"]);
            let next = &members[i as usize + 1];
            let (_, index, to, deadline): (Address, u32, Address, u64) = h.decode(&ev[1].2);
            assert_eq!((index, &to), (i + 1, next));
            assert_eq!(deadline, (env.ledger().sequence() + DEADLINE) as u64);
            h.assert_open_round(i + 1, 0, next);
        } else {
            // Final payout: completed, with no phantom round N.
            assert_eq!(names(&ev), ["payout", "completed"]);
            assert_eq!(h.circle.get_status(), CircleStatus::Completed);
            assert!(matches!(
                h.circle.try_get_current_round(),
                Err(Ok(ContractError::CircleNotActive))
            ));
            assert!(h.circle.try_payout().is_err(), "no extra payout after completion");
        }
        h.record(&format!("payout_{i}"), &ev);
    }

    let actual = h.json();
    if std::env::var_os("UPDATE_ROUND_TRACE").is_some() {
        std::fs::write(TRACE, &actual).unwrap();
    }
    let pinned = std::fs::read_to_string(TRACE).expect("round-progression.json").replace("\r\n", "\n");
    assert_eq!(actual, pinned, "contract output differs from the published trace");
}
