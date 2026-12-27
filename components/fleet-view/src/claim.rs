use std::collections::BTreeSet;

/// Exact claim evidence for the separate Work Claims comparison.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Claim<'a> {
    /// Preserve the original unsigned decimal generation without rounding.
    pub generation: &'a str,
    /// A permitted holder identity or an explicit release.
    pub owner: Option<&'a str>,
}

impl Claim<'_> {
    /// Accept only an identified owner or explicit release at an exact generation.
    pub(crate) fn exact_generation(self) -> Option<u64> {
        if self.owner.is_some_and(|holder| holder.trim().is_empty()) {
            return None;
        }
        let number = self.generation.parse::<u64>().ok()?;
        (number.to_string() == self.generation).then_some(number)
    }
}

/// What the highest reported generation establishes for a single project and ticket.
/// Reporting an owner never grants that identity permission to act.
#[derive(Debug, PartialEq, Eq)]
pub enum ClaimStatus<'a> {
    /// No history, or a malformed identity or generation when partial is true.
    Unknown {
        /// True when malformed evidence prevented classification. An empty history leaves it false.
        partial: bool,
    },
    /// Every highest report names the same holder.
    Reported {
        /// Highest exact generation.
        generation: u64,
        /// Holder reported unanimously at this generation.
        owner: &'a str,
    },
    /// Every highest report explicitly releases the claim.
    Released {
        /// Generation of the explicit release.
        generation: u64,
    },
    /// All distinct highest identities, including None for an explicit release.
    Conflict {
        /// Disputed generation.
        generation: u64,
        /// Distinct permitted holders. None represents a release.
        identities: BTreeSet<Option<&'a str>>,
    },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Highest<'a> {
    generation: u64,
    owner: Option<&'a str>,
    conflict: bool,
}

impl<'a> Highest<'a> {
    fn include(previous: Option<Self>, generation: u64, owner: Option<&'a str>) -> Self {
        let newer = Self { generation, owner, conflict: false };
        let Some(old) = previous else { return newer };
        match generation.cmp(&old.generation) {
            std::cmp::Ordering::Greater => newer,
            std::cmp::Ordering::Less => old,
            std::cmp::Ordering::Equal => Self { conflict: old.conflict || old.owner != owner, ..old },
        }
    }
}

/// Classify the already-authorized claims for one work item, for example
/// `classify_claim(row.claims.keys().copied())`. Preserve the row for provenance.
/// Encode generations as decimal strings across a JavaScript boundary.
pub fn classify_claim<'a>(reports: impl IntoIterator<Item = Claim<'a>>) -> ClaimStatus<'a> {
    let mut highest = None;
    let mut identities = BTreeSet::new();
    for report in reports {
        let Some(generation) = report.exact_generation() else {
            return ClaimStatus::Unknown { partial: true };
        };
        let top = Highest::include(highest, generation, report.owner);
        if !top.conflict {
            identities.clear();
        } else if top.generation == generation {
            identities.insert(top.owner);
            identities.insert(report.owner);
        }
        highest = Some(top);
    }
    let Some(Highest { generation, owner, conflict }) = highest else {
        return ClaimStatus::Unknown { partial: false };
    };
    if conflict {
        ClaimStatus::Conflict { generation, identities }
    } else if let Some(owner) = owner {
        ClaimStatus::Reported { generation, owner }
    } else {
        ClaimStatus::Released { generation }
    }
}
