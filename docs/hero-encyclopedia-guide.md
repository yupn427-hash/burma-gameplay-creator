# Hero Encyclopedia — User Guide

## Supported games

Hero Encyclopedia supports only one Global game ruleset:

- Honor of Kings — Global

Do not select a regional edition or another game. Hero names, abilities, item systems, objectives, lore and balance information must remain inside the Honor of Kings Global ruleset.

## Search and data retrieval

Hero Encyclopedia search is code-based. It does not call the AI provider to find or generate the structured hero profile.

1. Open **Hero Encyclopedia**.
2. The game is fixed to Honor of Kings — Global.
3. Enter the hero name.
4. Select Burmese or English.
5. Run the search and wait for the game data source.

The server retrieves structured public data and maps it into the existing profile UI. Results may be cached for ten minutes. External data sources can be unavailable or rate-limited; a failed source returns an error rather than fabricated data.

## Data sources and coverage

### Honor of Kings — Global

The repository contains a verified Global hero identity and official-profile registry. Structured hero data (role/lane, skills, builds, arcana, summoner spells, counters and stats) comes from Camp HOK data via the HOKMeta public JSON, cached at the edge with a last-good snapshot fallback. The official Global profile link and any verified portrait URL come from the registry. When structured data is unavailable, a registry-matched hero still returns with its verified official profile link and the unavailable sections left empty.

Chinese-server data must not be substituted for Global data.

## Profile sections

The existing mobile profile UI displays Overview, Lore, Skills, Build, Matchups, Patch, Sources and Compare. A section with no verified structured data must remain empty or clearly marked unavailable. The application must not invent skill names, ability effects, item names, lore, patch versions or counters to fill a visual gap.

## Compare two heroes

1. Search the first hero.
2. In **Compare Heroes**, enter a second Honor of Kings Global hero.
3. Tap **Compare**.

The second profile is retrieved from the configured game data source. The comparison itself is performed locally from the two returned profiles; it does not require an AI request. It does not calculate a hidden power score, predict a winner or guarantee a matchup result. Non–Honor of Kings and same-hero comparisons are rejected.

## Understand matchup evidence

Each named matchup includes a relation, relevant game phase, explanation and evidence level:

- Official: the exact evidence URL is on the Honor of Kings official publisher domain.
- Secondary: the exact evidence URL is a non-publisher HTTPS source.
- Unverified: no source directly supports the named matchup.

Statistical matchup data must retain its source and sample context. An empty matchup list does not mean the hero has no counters.

## Understand builds

Build items are normalized into a maximum of six unique entries, sorted by purchase priority and numbered in final order. Each item shows its phase, reason and alternatives when supplied by the source. Observed item popularity and measured builds must not be relabeled as guaranteed or universally optimal recommendations. Adapt any build to the selected game's current patch, role, team composition and match state.

## Understand patch history

A patch-history entry is displayed only when its source URL matches a retrieved source, the source belongs to the Honor of Kings official publisher domain, a valid publication date is present, and the patch version appears in the retrieved source title or excerpt.

The current code-based providers do not currently return independently verified dated patch history. The page must therefore show the patch status as unverified instead of inventing a current version.

## Source and accuracy limits

- Source links must be the exact URLs used by the provider.
- Public/community data is not publisher endorsement.
- External APIs can change, become unavailable or impose rate limits.
- Lore, combos, difficulty, patch notes and some images may remain unavailable where the source does not provide verified values.
- No matchup recommendation guarantees a win, and no build is optimal in every draft or patch.
- The application does not read live match telemetry or the player's game account.

## Regression coverage

The automated suite covers provider mapping for HOK Global, source attribution, unknown HOK heroes, supported-game restrictions, comparison validation, build normalization and the mobile browser smoke path. CI does not replace testing on a physical Android device and does not certify in-game balance accuracy.
