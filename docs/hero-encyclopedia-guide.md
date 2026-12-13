# Hero Encyclopedia — User Guide

## Supported games

Hero Encyclopedia supports only these Global game rulesets:

- Dota 2
- Mobile Legends: Bang Bang — Global
- Honor of Kings — Global

Do not select a regional edition or another game. Hero names, abilities, item systems, objectives, lore and balance information must remain inside the selected game's ruleset.

## Search and data retrieval

Hero Encyclopedia search is code-based. It does not call the AI provider to find or generate the structured hero profile.

1. Open **Hero Encyclopedia**.
2. Select the game.
3. Enter the hero name.
4. Select Burmese or English.
5. Run the search and wait for the game data source.

The server retrieves structured public data and maps it into the existing profile UI. Results may be cached for ten minutes. External data sources can be unavailable or rate-limited; a failed source returns an error rather than fabricated data.

## Data sources and coverage

### Dota 2

The integration uses OpenDota public endpoints for:

- Hero roster, roles, attack type and primary attribute.
- Hero ability mapping and ability descriptions.
- Item catalogue and observed item purchases by game phase.
- Hero matchup samples.

Item popularity is an observed purchase sample, not a guaranteed recommended build. Matchup records are observational and do not establish a guaranteed counter. OpenDota does not provide the structured lore or current patch evidence required by this profile, so those sections remain explicitly unavailable or unverified.

### Mobile Legends: Bang Bang — Global

The integration uses the MLBBDex public JSON API for:

- Hero roster and detailed profile.
- Skills and descriptions.
- Builds by lane and rank, where measurements exist.
- Counter data by rank, where measurements exist.
- Underlying data source and license attribution.

MLBBDex documents a 90-request-per-minute limit and weekly data sync. The API's underlying factual catalogue is sourced from the Mobile Legends community wiki under CC BY-SA; the API response and documentation provide source and license metadata. Keep the source attribution visible and comply with the declared license when redistributing derived data.

A measured build is evidence of observed use, not a universal best build. A counter record is rank-specific statistical evidence, not a guaranteed result.

### Honor of Kings — Global

The current repository contains a verified Global hero identity and official-profile registry. Code-based lookup only returns heroes whose aliases match the verified registry. It displays the official Global profile link and any verified portrait URL available in the registry.

The inspected sources do not establish a stable, structured, public Global API for skills, equipment, counters or patch data. Those sections remain unavailable until a reliable source and schema are verified. Chinese-server data must not be substituted for Global data.

## Profile sections

The existing mobile profile UI displays Overview, Lore, Skills, Build, Matchups, Patch, Sources and Compare. A section with no verified structured data must remain empty or clearly marked unavailable. The application must not invent skill names, ability effects, item names, lore, patch versions or counters to fill a visual gap.

## Compare two heroes

1. Search the first hero.
2. In **Compare Heroes**, enter a second hero from the same game.
3. Tap **Compare**.

The second profile is retrieved from the configured game data source. The comparison itself is performed locally from the two returned profiles; it does not require an AI request. It does not calculate a hidden power score, predict a winner or guarantee a matchup result. Cross-game and same-hero comparisons are rejected.

## Understand matchup evidence

Each named matchup includes a relation, relevant game phase, explanation and evidence level:

- Official: the exact evidence URL is on the selected game's configured official publisher domain.
- Secondary: the exact evidence URL is a non-publisher HTTPS source.
- Unverified: no source directly supports the named matchup.

Statistical matchup data must retain its source and sample context. An empty matchup list does not mean the hero has no counters.

## Understand builds

Build items are normalized into a maximum of six unique entries, sorted by purchase priority and numbered in final order. Each item shows its phase, reason and alternatives when supplied by the source. Observed item popularity and measured builds must not be relabeled as guaranteed or universally optimal recommendations. Adapt any build to the selected game's current patch, role, team composition and match state.

## Understand patch history

A patch-history entry is displayed only when its source URL matches a retrieved source, the source belongs to the selected game's configured official publisher domain, a valid publication date is present, and the patch version appears in the retrieved source title or excerpt.

The current code-based providers do not currently return independently verified dated patch history. The page must therefore show the patch status as unverified instead of inventing a current version.

## Source and accuracy limits

- Source links must be the exact URLs used by the provider.
- Public/community data is not publisher endorsement.
- External APIs can change, become unavailable or impose rate limits.
- Dota 2 and MLBB data coverage is stronger than HOK Global structured coverage at present.
- Lore, combos, difficulty, patch notes and some images may remain unavailable where the source does not provide verified values.
- No matchup recommendation guarantees a win, and no build is optimal in every draft or patch.
- The application does not read live match telemetry or the player's game account.

## Regression coverage

The automated suite covers provider mapping for Dota 2, MLBB and HOK Global, source attribution, unknown HOK heroes, supported-game restrictions, comparison validation, build normalization and the mobile browser smoke path. CI does not replace testing on a physical Android device and does not certify in-game balance accuracy.
