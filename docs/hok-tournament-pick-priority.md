# HoK tournament pick priority for hero fact packs

Collected 2027-01-03 at Abigail's request: add heroes to the fact pack in
tournament pick-rate order, using the latest update.

## Which tournament, and why

- **Used: King Pro League Grand Finals 2026** (2 Oct – 14 Nov 2026,
  244 games) — the latest completed major tournament with a full published
  hero pick/ban table. Hero statistics were published on the Liquipedia
  Honor of Kings Wiki; the snapshot used here is dated 13 Dec 2026
  (18:29 ICT), read through PaceStat's role pages, which cite Liquipedia
  (CC-BY-SA 3.0) as their source.
- **Not used yet: KIC 2026** (Honor of Kings International Championship,
  26 Dec 2026 – 10 Jan 2027, Jakarta). Group stage finished 30 Dec 2026
  and playoffs run to 10 Jan 2027, so there is no final pick/ban table
  yet. Re-collect after the final and re-rank.
- Presence = (picks + bans) / games. This is the standard draft-priority
  measure: a hero banned in most games is a higher priority than one
  picked often but never banned. Pick and ban counts are listed where the
  source published them.
- China-only heroes who are not on the Global roster (for example Master
  Luban, Su Lie, Ma Chao, Shen Mengxi) also appeared at KPL but are not
  listed, because fact packs cover Global heroes. Meowsen is the Global
  version of Shen Mengxi and is included.

## Ranking (presence, KPL Grand Finals 2026)

| Rank | Hero         | Presence | Picks | Bans | Fact pack   |
| ---- | ------------ | -------- | ----- | ---- | ----------- |
| 1    | Dunshan      | 86.5%    | 50    | 161  | added       |
| 2    | Haya         | 80.7%    | 58    | 139  | added       |
| 3    | Guan Yu      | 73.0%    | 64    | 114  | added       |
| 4    | Zilong       | 70.5%    | –     | –    | added       |
| 5    | Ao'yin       | 61.5%    | 86    | 64   | added       |
| 6    | Meowsen      | 53.3%    | –     | –    | added       |
| 7    | Kui          | 52.9%    | 52    | 77   | added       |
| 8    | Zhang Fei    | 49.6%    | –     | –    | added       |
| 9    | Nezha        | 45.1%    | –     | –    | added       |
| 10   | Cao Cao      | 44.7%    | –     | –    | added       |
| 11   | Pei          | 43.9%    | 38    | 69   | added       |
| 12   | Charlotte    | 43.0%    | –     | –    | added       |
| 13   | Jing         | 43.0%    | –     | –    | added       |
| 14   | Yang Jian    | 42.6%    | –     | –    | added       |
| 15   | Dyadia       | 42.2%    | –     | –    | added       |
| 16   | Shouyue      | 40.6%    | –     | –    | added       |
| 17   | Angela       | 37.7%    | –     | –    | already had |
| 18   | Biron        | 37.3%    | –     | –    | next        |
| 19   | Mai Shiranui | 35.7%    | –     | –    | next        |
| 20   | Augran       | 35.3%    | –     | –    | next        |
| 21   | Xiao Qiao    | 34.8%    | –     | –    | already had |
| 22   | Dun          | 29.9%    | –     | –    | next        |
| 23   | Nuwa         | 28.3%    | –     | –    | next        |
| 24   | Kaizer       | 27.9%    | –     | –    | next        |

Shangguan had no recorded picks or bans at this event; her pack is kept
last in `HERO_FACT_PACKS` order.

Presence cross-checks against published counts (244 games):
Dunshan (50+161)/244 = 86.5%, Haya (58+139)/244 = 80.7%,
Guan Yu (64+114)/244 = 73.0%, Ao'yin (86+64)/244 = 61.5%,
Kui (52+77)/244 = 52.9%, Pei (38+69)/244 = 43.9%. All match.

## Sources

- PaceStat, Honor of Kings tier list (event, dates, games, snapshot):
  https://www.pacestat.com/hok
- PaceStat role pages (presence tables and pick/ban counts):
  https://www.pacestat.com/hok/roles/tank
  https://www.pacestat.com/hok/roles/mage
  https://www.pacestat.com/hok/roles/fighter
  https://www.pacestat.com/hok/roles/assassin
  https://www.pacestat.com/hok/roles/marksman
  https://www.pacestat.com/hok/roles/support
- Underlying data: Liquipedia Honor of Kings Wiki, King Pro League Grand
  Finals 2026 statistics (CC-BY-SA 3.0). Direct Liquipedia fetch returned
  HTTP 403 during collection, so values were verified through PaceStat's
  cited snapshot and the arithmetic cross-checks above.
- KIC 2026 dates/status: https://esports.gg/news/honor-of-kings/kic-2026-results/
- Kit/combo checks for newer heroes: Haya and Meowsen guides
  (gamingonphone.com, esports.gg Season 17 guide), Dyadia and Ao'yin
  combo pages (crypto-monsters.jp).

## Next

1. Add Biron, Mai Shiranui, Augran, Dun, Nuwa, Kaizer packs (ranks 18–24).
2. After KIC 2026 ends (10 Jan 2027), re-collect its pick/ban table and
   re-rank; KIC is Global-server, so it may reorder priorities.
