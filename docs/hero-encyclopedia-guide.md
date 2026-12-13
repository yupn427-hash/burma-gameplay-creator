# Hero Encyclopedia — User Guide

## Supported games

Hero Encyclopedia intentionally supports only these Global game rulesets:

- Dota 2
- Mobile Legends: Bang Bang — Global
- Honor of Kings — Global

Do not select a regional edition or another game. Hero names, abilities, item systems, objectives, lore and balance information must remain inside the selected game's ruleset.

## Search a hero

1. Open **Hero Encyclopedia**.
2. Select the game.
3. Enter the exact hero name.
4. Select Burmese or English.
5. Run the search and wait for the profile and source checks.

The result includes an overview, role, difficulty, lore, skills, combos, build/equipment, strengths, weaknesses, matchups, patch evidence and retrieved sources when available.

## Navigate on a phone

After a profile loads, use the horizontal **Hero sections** navigation below the search controls. It jumps to Overview, Lore, Skills, Build, Matchups, Patch, Sources or Compare. The navigation can be swiped horizontally on narrow screens and can be used with keyboard focus.

## Compare two heroes

1. Search the first hero.
2. In **Compare Heroes**, enter a second hero from the same game.
3. Tap **Compare**.

The second profile requires one additional AI request. The comparison is generated locally from the two returned profiles. It compares the returned information side by side; it does not calculate a hidden power score, predict a winner or guarantee a matchup result. Cross-game and same-hero comparisons are rejected.

## Understand matchup evidence

Each named matchup includes a relation, relevant game phase, explanation and evidence level:

- Official: the exact evidence URL is on the selected game's configured official publisher domain.
- Secondary: the exact evidence URL is a non-publisher HTTPS source accepted by the retrieval layer.
- Unverified: no retrieved source directly supports the named matchup.

Only exact URLs returned by retrieval are retained. Publisher domains belonging to another supported game are rejected. An empty matchup list means no named matchup passed the response and evidence checks; it does not mean the hero has no counters.

## Understand builds

Build items are normalized into a maximum of six unique entries, sorted by purchase priority and numbered in final order. Each item shows its phase (starting, early, core, late or situational), reason and up to three alternatives. The build is a guide, not a universal prescription; adapt it to the selected game's current patch, role, team composition and match state.

## Understand patch history

A patch-history entry is displayed only when all of these checks pass:

1. Its source URL exactly matches a retrieved source.
2. The source belongs to the selected game's configured official publisher domain.
3. The retrieved source contains a valid publication date.
4. The patch version appears in the retrieved source title or excerpt.

The displayed summary is the retrieved source excerpt, not AI-written patch prose. If no entry passes these checks, the page shows **Not independently verified**. This is intentional: do not treat an undated source, a secondary wiki, a regional-server update or a model-generated patch number as verified Global patch history.

Even a verified patch entry does not verify every balance value, build or meta claim in the profile.

## Source and accuracy limits

- Official and secondary source counts are shown separately.
- Source links are the exact retrieved URLs; model-authored citations are discarded.
- AI-generated lore and coaching text can still contain mistakes. Check the linked official source for consequential details.
- If search is unavailable, rate-limited or returns no current dated source, current patch and matchup claims remain unverified.
- No matchup recommendation guarantees a win, and no build is optimal in every draft or patch.
- The application does not read live match telemetry or the player's game account.

## Regression coverage

The automated suite covers supported-game restrictions, cross-game evidence rejection, comparison validation, build normalization, dated patch evidence and a mobile browser smoke path for the result navigation. CI does not replace testing on a physical Android device and does not certify in-game balance accuracy.
