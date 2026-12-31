//! Verifies the Rust buff describer (`describe_contribution` / `summarize_buffs`) against the
//! shared `conformance/describe-buffs` corpus. Lever labels are built from it, so the strings
//! are the contract, byte for byte.

use std::path::PathBuf;

use serde::Deserialize;
use wh40kdc::cruncher::{describe_contribution, summarize_buffs, Buff};

#[derive(Deserialize)]
struct Expected {
    descriptions: Vec<String>,
    summary: String,
}

#[derive(Deserialize)]
struct Case {
    #[serde(rename = "caseId")]
    case_id: String,
    buffs: Vec<Buff>,
    expected: Expected,
}

#[test]
fn describe_buffs_conformance() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../conformance/describe-buffs/cases.json");
    let raw = std::fs::read_to_string(path).expect("read describe-buffs corpus");
    let cases: Vec<Case> = serde_json::from_str(&raw).expect("parse describe-buffs corpus");
    assert!(!cases.is_empty(), "corpus is empty");

    for case in &cases {
        let descriptions: Vec<String> = case
            .buffs
            .iter()
            .map(|b| describe_contribution(&b.contribution))
            .collect();
        assert_eq!(
            descriptions, case.expected.descriptions,
            "case {}",
            case.case_id
        );
        assert_eq!(
            summarize_buffs(&case.buffs),
            case.expected.summary,
            "case {}",
            case.case_id
        );
    }
}
