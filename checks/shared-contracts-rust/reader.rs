#![forbid(unsafe_code)]

use serde_core::de::{Deserializer, Error, MapAccess, Visitor};
use serde_json::{Value, json, value::RawValue};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

#[derive(Debug, PartialEq)]
enum Outcome {
    Revision(String),
    Denied,
    UnsupportedMajor,
    Invalid,
}

use Outcome::*;

// Preserve 1, 1e0 and 1.0 as different tokens. Reject repeated keys before a map can hide them.
type Fields<'a> = BTreeMap<String, &'a RawValue>;
struct Unique;

impl<'a> Visitor<'a> for Unique {
    type Value = Fields<'a>;

    fn expecting(&self, fmt: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt.write_str("a JSON object with unique keys")
    }

    fn visit_map<M: MapAccess<'a>>(self, mut map: M) -> Result<Self::Value, M::Error> {
        let mut fields = Fields::new();
        while let Some((key, value)) = map.next_entry()? {
            if fields.insert(key, value).is_some() {
                return Err(M::Error::custom("duplicate key"));
            }
        }
        Ok(fields)
    }
}

fn object(bytes: &[u8]) -> Option<Fields<'_>> {
    let mut parser = serde_json::Deserializer::from_slice(bytes);
    let fields = parser.deserialize_map(Unique).ok()?;
    parser.end().ok()?;
    Some(fields)
}

fn field(raw: &RawValue, key: &str) -> Option<String> {
    let values = object(raw.get().as_bytes())?;
    serde_json::from_str(values.get(key)?.get()).ok()
}

fn decode(bytes: &[u8]) -> Outcome {
    let Some(message) = object(bytes) else {
        return Invalid;
    };
    let Some(major) = message.get("major") else {
        return Invalid;
    };
    let token = major.get();
    if token.starts_with('0') || !token.bytes().all(|b| b.is_ascii_digit()) {
        return Invalid;
    }
    if token != "1" {
        return UnsupportedMajor;
    }

    match (message.get("result"), message.get("error")) {
        (Some(data), None) => field(data, "revision").map_or(Invalid, Revision),
        (None, Some(error)) if field(error, "code").as_deref() == Some("denied") => Denied,
        _ => Invalid,
    }
}

const ORIGINAL: &str = include_str!("../../components/shared-contracts/fixtures/versions.json");
const LARGE: &str = "9007199254740993";

fn fixture_matches(outcome: &Outcome, expected: &Value) -> bool {
    match outcome {
        Revision(text) => {
            let hex: String = text.bytes().map(|b| format!("{b:02x}")).collect();
            expected == &json!({"result":{"revision":text}, "revisionUtf8Hex":hex})
        }
        Denied => expected == &json!({"error":{"code":"denied"}}),
        Invalid => expected == &json!({"reject":"invalid"}),
        UnsupportedMajor => expected == &json!({"reject":"unsupportedMajor"}),
    }
}

#[test]
fn original_wire_bytes() {
    let fixtures: Value = serde_json::from_str(ORIGINAL).unwrap();
    assert_eq!(fixtures["supportedMajor"], 1);
    assert_eq!(fixtures["declaration"]["major"], 1);
    assert_eq!(fixtures["declaration"]["errorCodes"], json!(["denied"]));
    let cases = fixtures["cases"].as_array().unwrap();
    let mut required = BTreeSet::from([
        "old success",
        "additive success",
        "leading zeros",
        "non-ASCII revision",
        "typed error",
        "additive error reason",
        "incompatible error shape",
        "unsupported major",
        "unsupported major with a new shape",
        "numeric revision",
        "missing revision",
        "result and error",
        "no outcome",
        "text major",
    ]);
    let mut distinct = BTreeSet::new();
    for case in cases {
        let wire = case["wire"].as_str().unwrap().as_bytes();
        let name = case["name"].as_str().unwrap();
        assert!(required.remove(name), "unknown or duplicate case: {name}");
        assert!(
            !wire.is_empty() && distinct.insert(wire),
            "empty or duplicate wire: {name}"
        );
        let got = decode(wire);
        assert!(
            fixture_matches(&got, &case["expect"]),
            "{}: {got:?}",
            case["name"]
        );
    }
    assert!(required.is_empty(), "missing cases: {required:?}");
}

#[test]
fn floating_point_loses_a_revision() {
    let fixtures: Value = serde_json::from_str(ORIGINAL).unwrap();
    let case = &fixtures["cases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == "old success")
        .unwrap();
    let expected = &case["expect"];
    let wire = case["wire"].as_str().unwrap().as_bytes();
    let parsed: Value = serde_json::from_slice(wire).unwrap();
    let raw = parsed["result"]["revision"].as_str().unwrap();
    let rounded = raw.parse::<f64>().unwrap().to_string();
    assert_eq!(rounded, "9007199254740992");
    assert!(fixture_matches(&decode(wire), expected));
    assert!(!fixture_matches(&Revision(rounded), expected));
}

#[test]
fn original_major_spelling_and_unique_fields() {
    for bad in [
        r#"{"major":1,"major":1,"error":{"code":"denied"}}"#,
        r#"{"major":1,"result":{"revision":"a","\u0072evision":"b"}}"#,
        r#"{"major":1,"result":{"revision":"a"}} {}"#,
        r#"{"major":1,"error":{"code":"denied","code":"denied"}}"#,
        r#"{"major":01,"result":{"revision":"x"}}"#,
    ] {
        assert_eq!(decode(bad.as_bytes()), Invalid, "{bad}");
    }
    assert_eq!(
        decode(br#"{"result":[7],"major":1000000000000000000000000000}"#),
        UnsupportedMajor
    );
    assert_eq!(
        decode(br#"{"result":{"revision":" 00e\u0301 "},"major": 1 }"#),
        Revision(" 00e\u{301} ".into())
    );
}

// BO-04's 9 × 8 × 5 domain. Construct raw JSON so a re-encoder cannot turn 1.0 into 1.
#[test]
fn bounded_variants() {
    let majors = ["1", "2", "99", "1.0", "1e0", "0", "-1", r#""1""#, ""];
    let results = [
        "",
        "null",
        "[]",
        "{}",
        r#"{"revision":"9007199254740993"}"#,
        r#"{"revision":"009007199254740993","note":"later"}"#,
        r#"{"revision":9007199254740993}"#,
        r#"{"revision":null}"#,
    ];
    let errors = [
        "",
        "null",
        r#"{"code":"denied","reason":"ended"}"#,
        r#"{"code":"unheard of"}"#,
        r#"{"code":7}"#,
    ];
    for major in majors {
        for (r, result) in results.iter().enumerate() {
            for (e, error) in errors.iter().enumerate() {
                let parts: Vec<_> = [("major", major), ("result", *result), ("error", *error)]
                    .into_iter()
                    .filter(|(_, v)| !v.is_empty())
                    .map(|(k, v)| format!(r#""{k}":{v}"#))
                    .collect();
                let wire = format!("{{{}}}", parts.join(","));
                let expected = match (major, r, e) {
                    ("2" | "99", _, _) => UnsupportedMajor,
                    ("1", 4, 0) => Revision(LARGE.into()),
                    ("1", 5, 0) => Revision(format!("00{LARGE}")),
                    ("1", 0, 2) => Denied,
                    _ => Invalid,
                };
                assert_eq!(decode(wire.as_bytes()), expected, "{wire}");
            }
        }
    }
}
