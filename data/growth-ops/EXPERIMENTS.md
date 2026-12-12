# SirGru Active Experiments & Learnings

**Last Updated:** 2026-12-12  
**Rule:** Never lock in or kill a creative variant until **`n >= 10` seeded videos** (`>= 100 views`) per variant in Better YouTube Studio (`http://gruia-home-server:8420` → Experiments tab).  
**Target Viral Thresholds:** Shorts `VVSA >= 65%`, `AVP >= 90%` | Long-Form `CTR >= 6%`, `AVP >= 40%`.

---

## Active Experiments

| ID | Dimension (`tag_key`) | Variants | Hypothesis | Min Sample | Status | Current Readout (Dec 7) |
|---|---|---|---|---:|---|---|
| **EXP-01** | `pipeline_version` | `v1` (Nov 26–27) vs `v2` (Nov 27–30) vs `v3` (Dec 1–4) vs `v4` (Dec 4+) | Upgraded framing/packaging lifts VVSA to 55–65%+ and APV to 80–90%+ | 10 seeded | **Running** | `v1` 12/12 seeded (med 1,136v, 33.9% VVSA, 64.1% APV); `v2` 0/8; `v3` 2/11 (max 1,168v, s_VVSA 38.8%, s_APV 69.3%); `v4` **2/6 seeded** (LazarBeam **4,641v / 49.5% VVSA / 107.6% APV**; Jynxzi **363v+ / 60.8% VVSA / 76.4% APV** after title fix). |
| **EXP-02** | `content_angle` | `npc_absurdity` vs `physics_fail` vs `chaos` | Absurd specific NPC & physics fails outperform generic chases/pileups by 2–3x | 10 seeded | **Running** | `npc_absurdity` **3/6 seeded (50%)** (max **4,641v**, Jynxzi **60.8% VVSA**) & `physics_fail` 1/4 (1,168v, 54.5% VVSA) crush `chaos` (**0/7 seeded**, max 98v). |
| **EXP-03** | `framing` | `split_35_65` vs `blur_zoom` vs `full_bleed` | `split_35_65` (facecam) & `blur_zoom` outperform `full_bleed` on seeding & VVSA | 10 seeded | **Action Needed** | **`full_bleed` is 0/15 seeded (med 5v, max 98v).** `split_35_65` is **3/6 seeded (50%)** (max 4,641v, up to **60.8% VVSA**); `blur_zoom` is 1/4 (max 1,168v, 54.5% VVSA). Upcoming queue has 0 `full_bleed` (good). |
| **EXP-04** | `cold_open` | `yes` vs `no` | Conditional 1.4s peak-tension cold open lifts VVSA when payoff > 3.5s | 10 seeded | **Underpowered** | Post-v1: `yes` 3/23 seeded (13.0%, s_VVSA 42.4%, s_APV 82.1%); `no` 0/2 seeded (max 3v). Control group still too small. |
| **EXP-05** | `duration_bucket` | `short_<=18s` vs `sweet_19-24s` vs `medium_25-35s` | Sub-21s tight edits maximize APV & loop rate | 10 seeded | **Confirmed (APV)** | Seeded APV since Nov 25: `<=18s` **93.8% APV** (med 3,338v, 49.0% VVSA) vs `19–24s` **70.0%** vs `25–35s` **62.4%** vs `36s+` **47.8%**. Keep Shorts in 12–19s. |
| **EXP-06** | `content_angle` *(Long-Form)* | 7 rotating daily themes | Identify top 2–3 highest-CTR & watch-hour themes | 7 eps | **Stalled** | 6 eps in 28d (4 in last 7d): `1–17 views`, `6–39 impressions`, `0.26h` total watch time (avg APV 7.1%). Needs packaging overhaul + Related Video funnel from Shorts. |
| **EXP-07** | `source_channel` + `is_streamer` | Known streamer w/ facecam (`split_35_65`) vs non-streamer (`blur_zoom`/`full_bleed`) | Recognizable creator facecam + reaction stops scroll (VVSA >= 55%) and holds retention (APV >= 90%) | 10 seeded | **Running (High Priority)** | `is_streamer=yes` (`split_35_65`): **2/5 seeded (40%)** — LazarBeam (*Dog Driving a Jetski*, 12s) hit **4,641v / 49.5% VVSA / 107.6% APV**; Jynxzi (`TbQOTDmmkrM`) hit **363v+ / 60.8% VVSA / 76.4% APV** within 20m after removing `"Naked"` and naming `"Jynxzi"` in title. `is_streamer=no` = 0/1. |
| **EXP-08** | `publish_hour` (UTC) | `00:00–03:59 UTC` vs `16:00–19:59 UTC` vs `20:00–23:59 UTC` | US prime evening (`02:00–03:30 UTC`) has dramatically higher Shorts feed seeding than afternoon/late-night slots | 10/slot | **Running (High Priority)** | Post-v1 (`n=25`): `00:00–03:59 UTC` = **4/8 (50.0%)** (`03:00–03:30Z` **2/2 = 100%**, `02:00–02:30Z` **2/5 = 40%**); `16:00–19:59 UTC` = **0/11 (0%)**; `20:00–23:59 UTC` = **0/6 (0%)**. |

### Readout Update (Dec 12) — Shorts since Nov 25, seeded = `>= 100v`
| ID | Dec 12 Readout | Status |
|---|---|---|
| EXP-01 | `v4` **7/13 seeded** (med 990v, max 4,658v, sVVSA 45.9%, sAPV 107.5%) vs `v3` 2/11, `v2` 0/8, `v1` 12/12 (sAPV 64.1%) | Running — `v4` 3 seeded short of n=10 |
| EXP-02 | `npc_absurdity` **6/10** (med 663v, sAPV 109.5%) · `physics_fail` 3/6 (sVVSA 48.2%) · `chaos` **0/7** · `stunt` 0/1 | `npc_absurdity` hits n=10 total, 6 seeded — still underpowered on seeded |
| EXP-03 | `split_35_65` **7/12** (sAPV 102.3%) · `blur_zoom` 2/5 (sVVSA 51.5%) · `full_bleed` **0/15** | Keep `full_bleed` banned (none in queue) |
| EXP-04 | `yes` 8/28 (sAPV 97.9%) · `no` 1/4 | Underpowered |
| EXP-05 | `<=18s` 7/20 seeded, **sAPV 108.0%**, sVVSA 45.0% · `19–24s` 7/17, sAPV 70.9% · `25–35s` 5/5, 62.4% · `36s+` 47.8% | Confirmed (APV) |
| EXP-06 | **0 long-form published in last 7d**; 365d watch hours still 0.26h | Stalled → paused |
| EXP-07 | `is_streamer=yes` **6/11** (med 990v, sAPV 110.0%, sVVSA 45.5%) · `no` 1/2 | Running (High Priority) |
| EXP-08 | `00–03Z` **11/15 (73%)**, med 1,164v · `16–19Z` 3/16 (all v1) · `20–23Z` **0/6** · 7d: 01:00–03:00Z = **6/6 seeded**, off-peak = **0/6** | Near-confirmed: `00–03Z` has n=11 seeded; off-peak slots can't reach n=10 because they barely seed |

---

## Weekly Log

### 2026-12-12 (7d: Dec 5–12 vs Prior 7d: Nov 28–Dec 5)
- **Shorts (7d):** 12 published (`-5` WoW), **6/12 seeded (50.0%, +32.4pp)**, **7,659 views (+19.7%)**, median **502.5v** (vs 11v), avg 638v, avg VVSA 36.4% (-7.0pp; seeded 45.3%, +2.9pp), avg APV 72.8% (seeded **107.5%, +25.5pp**), AVD 10.9s, net subs 0 (per-video).
- **Long-Form (7d):** 0 published (prior 6, 36 views).
- **28d:** 44 Shorts, 21 seeded (47.7%), 26,634 views, seeded VVSA 38.4%, seeded APV 79.0%.
- **YPP Progress:** **363 / 1,000 subs (36.3%)** | **0.26 / 4,000** 365d long-form watch hours.
- **Winners:** `TbQOTDmmkrM` Jynxzi jumpscare 1,510v (55.0% VVSA) · `K0b7i-LALlE` motorcycle catch fence 1,367v (92.6% APV) · `4jXlJ1az9VY` NickEh30 old ladies 1,350v in ~9h. **Flops:** `1NXw3gb6gLU` (3v, "#gta6clips" + vague "INSANE cheat"), `u27eKi8UNQk` *Crazy STUNT* (1v, 18:30Z), `6JYFKu8OojY` (0v, `full_bleed`, no "GTA 6", 22:30Z).
- **Queue (Dec 13–16):** 4 Shorts, all 00:30–01:00Z, all `v4`, no `full_bleed`, no dupes. Flag: `wqy3B-HtaHA` *"GTA 6 Police Chase Goes Wrong"* (vague + `chaos`-style). Queue empty after Dec 16.

### Takeaways (Dec 12)
- **Timing is the dominant lever:** every Short published 01:00–03:00Z this week seeded (6/6); every off-peak Short flopped (0/6). Lock the slot.
- **NickEh30 is a new repeatable source:** 2 Shorts in 2 days (1,240v, 1,350v) with `"NickEh30 <verb> (GTA 6)"` titles. Matches external trend (NickEh30 stealth/menace clips viral).
- **Named-creator titles beat hype words:** "INSANE", "Crazy", "💀", hashtags in titles all ≤15v; concrete subject + "GTA 6" + named streamer all ≥990v.
- **Long-form is fully stalled** — 0 eps this week; YPP watch-hour path is not moving.

### 2026-12-07 (7d: Nov 30–Dec 7 vs Prior 7d: Nov 23–Nov 30)
- **Shorts (7d):** 19 published (`+1` WoW), **3/19 seeded (15.8%, -50.9pp)**, **6,303 views (-50.2%)**, median 4v, avg VVSA **47.6% (+12.9pp)**, seeded APV **82.1% (+18.0pp)**, +2 subs.
- **Long-Form (7d):** 4 published, 0 seeded, 12 views, 0.05h watch time.
- **YPP Progress:** **363 / 1,000 subs (36.3%)** | **0.26 / 4,000** 365d long-form watch hours (0.01%).

## Key Takeaways (Updated Dec 7, 2026)
- **New #1 all-time GTA 6 Short:** *"Finding a Dog Driving a Jetski in GTA 6"* (`yJQz1yKMbCg`, `v4`, LazarBeam, `split_35_65`, 12s, `03:30Z`) surged to **4,641 views**, **49.5% VVSA**, **107.6% APV** (12.9s AVD = full loop!), more than 2.2x the previous channel record (`OqsOCLwJXZw`, 2,034v).
- **Retention is fixed; feed seeding & scheduling are the bottleneck:** Seeded APV jumped +18.0pp WoW to 82.1% (and 107.6% on the `v4` winner), but **0/17** post-v1 Shorts published between `16:00–23:59 UTC` entered the Shorts feed. Moving the 7 off-peak Shorts in the Dec 7–10 queue into `02:00–03:30 UTC` is the highest-leverage immediate fix.
- **Causal Proof — Policy-Word Suppression + Streamer Name in Title (`TbQOTDmmkrM`, Dec 7):** Changing *"Naked NPC Jumpscare in GTA 6 Leaves Streamer Speechless"* (stuck at **0v for 5.8h**) → *"NPC Jumpscare in GTA 6 Leaves Jynxzi SPEECHLESS"* triggered an instant vertical spike to **363 views in ~20 min** with **60.8% VVSA** (new channel-high seeded VVSA!) and **76.4% APV**. Two hard rules confirmed: (a) never use policy-sensitive words (`Naked`, `Nude`, etc.) in titles—YouTube silently holds them at 0 feed impressions, and (b) always name the actual streamer (`Jynxzi`, `CaseOh`, `LazarBeam`, `IShowSpeed`, `Kai Cenat`) instead of generic `"Streamer"`, plus capitalize 1 emotional payoff word.
- **Anti-patterns confirmed:** (1) `full_bleed` framing (`0/15` seeded — already cleared from the upcoming queue), (2) `chaos` angle (`0/7` seeded — still 1 in queue: `wqy3B-HtaHA`), (3) off-peak `16:00–23:59 UTC` slots (`0/17` post-v1), (4) vague titles missing `"GTA 6"` + concrete payoff (`u27eKi8UNQk` *"How Did I Survive"*, `wqy3B-HtaHA` *"Police Chase Goes Wrong"*), and (5) generic `"Streamer"` instead of the creator's name (fix queued `cR2HsaoTZF8`: *"Streamer Loses Mind..."* → name **CaseOh**).
