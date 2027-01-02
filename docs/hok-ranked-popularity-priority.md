# HoK ranked / global popularity priority

Collected 2027-01-03 for fact-pack expansion after tournament priority.

## Source

- Official HoK Camp international (global) ranked data, snapshot
  **2027-01-01**, via HoKStats.gg hero pages and its official popularity
  ranking (checked 2027-01-02). HoKStats is unofficial; the underlying
  win/pick/ban figures are HoK Camp's.
- Pick rate is a hero's share of all hero selections across the
  121-hero roster, so shares sum to 100% and even the most played hero
  (Hou Yi, 2.59%) is under 3%.
- Cross-check: HoK Hub's 2026-12-25 HoK Camp snapshot also had Hou Yi
  as the highest pick rate of any hero, with Angela and Daji leading mid.

## Next priority added (pick rate order)

Heroes already covered by tournament packs (Angela 2.43%, Xiao Qiao,
Meowsen) are not repeated.

| Hero         |  Pick |   Ban |    Win |
| ------------ | ----: | ----: | -----: |
| Hou Yi       | 2.59% | 0.17% | 49.63% |
| Marco Polo   | 2.39% | 0.30% | 49.60% |
| Daji         | 2.32% | 1.98% | 50.33% |
| Li Xin       | 2.25% | 1.76% | 50.88% |
| Lady Sun     | 2.13% | 0.12% | 50.10% |
| Dun          | 2.02% | 1.46% | 54.26% |
| Kongming     | 1.92% | 0.51% | 51.13% |
| Erin         | 1.90% | 0.23% | 52.21% |
| Lam          | 1.83% | 1.35% | 48.54% |
| Consort Yu   | 1.57% | 0.23% | 50.55% |
| Luban No.7   | ~1.5% | ~0.1% | ~48.1% |
| Sun Ce       | 1.49% | 0.13% | 50.16% |
| Wang Zhaojun | 1.42% | 0.51% | 51.74% |
| Augran       | 1.37% | 2.75% | 48.48% |
| Butterfly    | 1.33% | 1.44% | 50.94% |

Luban No.7 figures are the rounded 2026-12-25 popularity-band values;
his 2027-01-01 page had not refreshed when checked.

## Distinct local base

Each added pack has its own combo, playstyle, rotation and teamfight
text (enforced by the distinctness test in
`src/lib/hok-hero-fact-pack.test.ts`), so compiled local scripts do not
repeat another hero's base. Total packs: 34 of 121 global heroes.

## Next queue

Re-collect after the next HoK Camp snapshot and after KIC 2026 ends
(2027-01-10), then continue down pick rate (Wukong, Garo, Cai Yan,
Donghuang, Liang by ban rate) and the tournament queue (Biron,
Mai Shiranui, Nuwa, Kaizer).
