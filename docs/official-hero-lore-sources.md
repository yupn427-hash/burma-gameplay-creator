# Official Hero Lore Source Registry

This registry records first-party lore entry points for the Hero Encyclopedia. Store original source URLs, retrieval timestamps, language/region, and concise original summaries. Do not mirror full copyrighted biographies or story chapters; link to the official source and summarize in our own words.

## Dota 2 — Valve

- Official hero directory: https://www.dota2.com/workshop/requirements
- Official per-hero lore pages follow the directory links, e.g. Abaddon: https://www.dota2.com/workshop/requirements/abaddon
- The directory says hero pages contain lore for each hero, but currently only covers heroes enabled for the Source 2 Workshop. Check coverage before marking a hero complete.
- Source language: English (the site also offers other languages).
- Capture: hero bio, named places/factions/people, and source URL. Do not treat gameplay/voice-line fan interpretations as canon.

## Mobile Legends: Bang Bang — Moonton

- Official lore home: https://play.mobilelegends.com/lore/home
- Official hero pages follow /lore/hero/{HeroSlug}, e.g. Claude: https://play.mobilelegends.com/lore/hero/Claude
- Official event/story pages are linked from Moonton's official lore site and official announcements.
- Capture: current hero biography, region, factions, relationships, and linked official comics/story pages. Keep revamp/retcon versions distinct and record retrieval date.
- Do not use third-party lore hubs as canonical source records.

## Honor of Kings — TiMi / Level Infinite

- Official global site: https://www.honorofkings.com/global-en/
- Official global hero detail pages are published under https://world.honorofkings.com/zlkdatasys/ip/hero/en/{heroId}.html, e.g. Shi: https://world.honorofkings.com/zlkdatasys/ip/hero/en/523.html
- These official pages expose hero biography, character relationships, and linked full-story material when available.
- Capture: hero biography, region/identity, character relationships, and every linked official story page. Record hero ID and locale; do not merge regional/localization variants.

## Saved record format

Each hero record should include:
- gameId, heroId, displayName, sourceLocale
- sourceType (official_biography, official_story, official_comic, official_video)
- sourceUrl, retrievedAt, sourceUpdatedAt (when published)
- conciseSummary (original wording, not copied text)
- loreSections (origin, earlyLife, chronologicalEvents, relationships, motivations, personality, storyArc, currentStatus)
- canonStatus (official, uncertain, superseded) and continuity/version
- completeness (complete, partial, no_official_lore_found)
- missingSections and notes

## Integrity rules

1. Only first-party publisher/developer sources can establish canon.
2. Save exact source URLs and retrieval dates for every claim.
3. Summarize in original wording; do not store full copyrighted articles/comics.
4. Do not invent missing details. Mark unavailable fields as not stated in the official source.
5. When an official biography is revised, retain the old record as superseded and point to the current version.
6. Distinguish game-universe continuity from alternate skins, collaborations, and promotional universes.
7. A hero is not marked complete until its official biography and all directly linked official story material have been checked.
