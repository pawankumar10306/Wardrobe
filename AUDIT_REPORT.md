# Wardrobe & Pair Tabs — Code & Logic Audit Report

Scope: Wardrobe tab, Pair tab, and shared Buy/Me touchpoints, per `audit.md`. Audited the
current working tree (including the uncommitted changes to `eligibility.ts`, `ranker.ts`,
`tests/engines.test.ts`). Read-only audit — no code was changed.

## 1. Executive Summary

| Dimension | Score (1–10) | Notes |
| --- | --- | --- |
| Logic correctness | 6/10 | One critical UI/data bug (saved-outfit bookmark vs swapped shoe), two real race conditions around wear logging. Core pairing engine (color/pattern/formality/season math) is sound and covered by 19 passing tests. |
| Modularity | 7/10 | Pipeline separation (eligibility → rule evaluators → ranker) is clean. Main offenders: `api/wardrobe.ts` monolith handler, duplicated check-in vote logic, one indirection violation (`gapDetector.ts`). |
| Maintainability | 6/10 | Magic numbers inside `ranker.ts`'s `pickCompatibleLayer` instead of `config.ts`; dead code (stale interface field, duplicated JSX block); repeated optimistic-update boilerplate in `App.tsx`. |
| Lean-wardrobe / offline safety | 7/10 | Null-guards and fail-open filters are solid throughout. One real offline-queue gap: the "Own" action isn't blocked for not-yet-synced items. |

**Automated checks:** `npm test` → 19/19 passed. `npm run typecheck` → clean. `npm run build` → clean (tsc + vite + PWA build all succeeded).

**Top 3 priorities:**
1. **Swapped-shoe bookmark/save bug (Critical, F-1):** `OutfitSuggester.tsx` always checks `suggestion.footwear?.id` for the "Saved" badge, never the shoe the user actually swapped to in `OutfitBoard`. This is a visible, user-facing data-trust bug on the single most-used Pair interaction (Swap Shoes → Save).
2. **Wear-counter lost-update race (High, F-2):** `times_worn` is updated by client-computed absolute counts (`current + 1`) sent via `PATCH`, not atomic server increments. Rapid taps lose increments silently.
3. **Partial-failure handling in `handleLogOutfitWear` (High, F-3):** a single failed item PATCH among several rolls back *all* local state even though some writes already succeeded server-side, and a retry will double-count the ones that succeeded.

---

## 2. Findings Table

| ID | Severity | Area / Tab | File & Line(s) | Issue | Fix Recommendation |
| --- | --- | --- | --- | --- | --- |
| F-1 | **Critical** | Pair | `src/features/pairing/OutfitSuggester.tsx:241`; `src/components/OutfitBoard.tsx:88-104,116-129` | `isComboSaved(s.top.id, s.bottom.id, s.footwear?.id)` always compares against the suggestion's *default* footwear, never the shoe the user has live-swapped to. `OutfitBoard` keeps `shoeIndex`/`activeShoe` as local state never surfaced to the parent, even though `handleSave` already persists the correct `activeShoe`. Result: the bookmark highlight is wrong after any shoe swap (false negative or false positive). Confirmed independently from both the UI side and the ranker's output-contract side. | Lift the active-shoe id out of `OutfitBoard` (controlled prop or `onActiveShoeChange` callback) so `OutfitSuggester` can run `isComboSaved` against the true active footwear id, not the static default. |
| F-2 | High | Wardrobe / Pair API | `src/App.tsx:349,359-362` (`handleLogWear`), `src/App.tsx:472-545` (`handleLogOutfitWear`), `api/wardrobe.ts:375-383,501-504` | Client computes `nextCount = currentTimesWorn + 1` from a React-state snapshot and `PATCH`es that absolute number; the API just stores whatever it's sent (item path) or does read-then-write (outfit path) — neither is atomic. Two rapid calls (double-tap `+1 Wear`, or `Worn Today` right after `+1 Wear`) read the same stale count before either resolves, so one increment is silently lost. | Add a true atomic server-side increment (`times_worn = times_worn + 1` in a single UPDATE) and have the client send "increment by 1" instead of a precomputed absolute value; reuse it for both the item and saved-outfit wear-logging paths. |
| F-3 | High | Wardrobe | `src/App.tsx:507-542` (`handleLogOutfitWear`) | `Promise.all(itemUpdates)` + outfit update: if any one of up to 4 PATCH calls rejects, the whole promise rejects and the `catch` rolls back **all** local state (`setItems(prevItems)`), even though some PATCHes already succeeded server-side. UI now shows stale counts for already-incremented items. A user retry recomputes `nextCount` from the rolled-back (stale) `prevItems`, re-incrementing the already-succeeded items a second time in the DB. | Use `Promise.allSettled`, roll back only the ids whose request actually failed, and surface which items failed in the toast instead of a generic failure message. |
| F-4 | High | Wardrobe | `src/components/ItemCard.tsx:268`; `src/App.tsx:317-344` (`handleMarkOwned`) | Unlike `onToggleNeat`/`onEdit`/`onLogWear`, the "Own" button is not gated with `!item.pending_sync`. An offline-created wishlist item (`id` starting with `local-*`) still shows "Own"; tapping it sends the `local-*` id straight to the `PATCH` API, violating the "local IDs never reach the server" offline-queue invariant. | Add `!item.pending_sync` to the render condition for the "Own" action at `ItemCard.tsx:268`, matching the other action buttons. |
| F-5 | Medium | Pair | `src/features/pairing/ruleEvaluators.ts:349-397` (`evaluateSeasonFabric`); `src/features/pairing/config.ts:137-149` (`HEAVY_FABRICS`) | `evaluateOutfit` runs `evaluateSeasonFabric` over `[top, bottom, layer?, footwear?]`. `HEAVY_FABRICS` includes `'leather'`/`'suede'`, which are ordinary shoe-material values, not layering-weight signals. A light-fabric top (linen/cotton/silk) paired with leather/suede shoes trips the "opposite fabric weight" penalty meant for things like a linen top + wool coat. | Exclude `footwear` from the light/heavy fabric mismatch check in `evaluateSeasonFabric` (run it over `[top, bottom, layer]` only). |
| F-6 | Medium | Pair | `src/features/pairing/ranker.ts:40-80` (`pickCompatibleLayer`) | Duplicates `evaluateOccasionFormality`/`evaluateSeasonFabric`/`evaluatePatternBalance` logic already computed inside `evaluateOutfit`, but calls `evaluateOccasionFormality([top, bottom, layer])` **without** `targetOccasion`, while the real scoring path (`scoreShoesForLayer` → `evaluateOutfit`) passes `targetOccasion: occasionFilter`. The "best layer" pick is occasion-unaware while the score that decides whether to actually use it is occasion-aware — inconsistent. Also hardcodes weights `0.4/0.35/0.25` and cutoffs `0.7/0.75/0.7` inline instead of in `config.ts`. | Pass `targetOccasion` through to the formality check inside `pickCompatibleLayer`; move the `0.4/0.35/0.25` weights and `0.7/0.75/0.7` cutoffs into `PAIRING_CONFIG`. |
| F-7 | Medium | Wardrobe | `src/components/ItemCard.tsx:204-213` | A second, duplicated copy of the `neatBusy`/`showingNeat` "Ironing…/Neat" badge block (the correct copy already renders at lines ~120-129 inside the positioned image container). This copy sits inside the text row `<div className="flex items-start justify-between gap-2">`, still using `absolute`/`bottom-2 left-2`, so it floats against whatever ancestor is actually positioned — producing a duplicated, mispositioned badge. | Delete lines 204-213; it's a pure duplicate with no new behavior. |
| F-8 | Medium | Wardrobe-API | `api/wardrobe.ts:39-635` | Single ~600-line handler function covering every `resource`/method combination, 2-3 levels of nested branching. Auth ordering was manually verified correct (`handleCorsAndMethod`/`verifyAppKey` run before every branch including `resource=outfits`), but the size makes that guarantee hard to re-verify at a glance on future changes. | Split into one handler function per `(method, resource)` pair with the exported `handler` as a thin dispatcher that still runs CORS/auth once up front. |
| F-9 | Medium | Cross-Tab (Buy↔Me) | `src/features/pairing/ruleEvaluators.ts:44-49` (`COOL_BOOST_COLORS`) vs `src/features/undertone/CheckInModal.tsx:59` (`PALETTE_SUGGESTIONS.cool`) | `COOL_BOOST_COLORS = {charcoal, light_blue, white, grey}` omits `navy` and `maroon`, but `PALETTE_SUGGESTIONS.cool` recommends both as flattering. A cool-undertone user who follows the Me-tab recommendation and buys/wears navy or maroon gets zero undertone-match boost in Pair or Buy scoring — recommendation and scoring contradict each other. | Add `navy` and `maroon` to `COOL_BOOST_COLORS`, or derive `PALETTE_SUGGESTIONS` from `WARM_BOOST_COLORS`/`COOL_BOOST_COLORS` directly so the two can't drift again. |
| F-10 | Medium | Cross-Tab (Buy↔Pair) | `src/features/pairing/ruleEvaluators.ts:545` vs `src/features/advisor/fitRules.ts:147-152` | Pair rewards `+0.04` when `colorAffinity[c]` is in `[2,5]`; Buy's `evaluateSuitability` flags `affinityHits >= 4` as an "echo chamber — try another shade" warning. For hits 4-5 the two modules send opposite signals on the same metric: Pair nudges the outfit score up for repeating the color, Buy tells the user to stop buying it. | Narrow the ranges so they don't overlap (e.g. Pair rewards only `2-3` hits; Buy warns at `>=4`), and document the intended split inline. |
| F-11 | Medium | Cross-Tab (Me↔Backend) | `api/wardrobe.ts:184-207` vs `src/features/undertone/rollingScore.ts:71-113` (`applyCheckInVote`) | `api/wardrobe.ts`'s `resource=checkin` handler reimplements `applyCheckInVote`'s weight clamp, `sample_count` increment, and per-color affinity increment inline rather than importing it. Logic matches today but any future tuning must be duplicated in two places. (Matches the existing TODO in `notes.md`.) | Add an `api/_undertone.ts` mirroring the `api/_normalize.ts` pattern, and have both `rollingScore.ts` and `api/wardrobe.ts` import the shared vote logic from it. |
| F-12 | Medium | Buy | `src/features/pairing/capsuleAnalysis.ts:190-200` (`evaluateCandidateUnlock`, `layer` branch) | The `top`/`bottom`/`footwear` branches all loop over the full shoe list (or `[undefined]` fallback); the `layer` branch does `const shoe = shoes[0]`, testing only the first owned shoe. A wardrobe with 2+ shoes undercounts `newOutfitsUnlocked` for a candidate layer that fails with `shoes[0]` but would pair with another owned shoe. | Loop `shoes.length > 0 ? shoes : [undefined]` in the `layer` branch, matching the other three branches. |
| F-13 | Low | Pair | `src/features/pairing/eligibility.ts:19-25` (`OutfitCandidateBase.layer`) | Dead field left over from the uncommitted refactor from a single `layers.find(...)` to `eligibleLayers = layers.filter(...)`. `.layer` is declared but never assigned or read. | Delete the `layer?: WardrobeItem` field from the interface. |
| F-14 | Low | Pair | `src/features/pairing/colorClassifier.ts:86` | Doc comment states the chromatic-neutral dark cutoff is "L <= 30%", but `config.ts:26` intentionally sets `chromaticNeutralDarkMaxLightness: 32` (so olive `#556B2F` classifies correctly, per `notes.md`). Comment is stale, not a logic bug. | Update the comment to say 32%. |
| F-15 | Low | Wardrobe/Pair | `src/lib/supabase.ts:59-74` (`writeBootstrapCache`) / `api/_supabase.ts:4` (`SIGNED_URL_TTL_SECONDS = 3600`) | Cached signed `image_url`s carry no timestamp. If the app renders from `readBootstrapCache()` before a fresh fetch lands (slow network/offline) and the cache is over an hour old, images silently fail to load with no refresh trigger. | Store a `cachedAt` timestamp and skip/refresh stale `image_url`s past the signed-URL TTL. |
| F-16 | Low | Buy/Me | `src/lib/supabase.ts:47-57` (`readBootstrapCache`) | Validity check only requires `parsed.profile` and `Array.isArray(parsed.items)`; never checks `parsed.savedOutfits`/`parsed.recentCheckIns`. A cache written before those features existed returns them as `undefined`, and any consumer doing `.map`/`.length` on them without a fallback will crash on cold start from an old cache. | Default missing fields on read: `{ ...parsed, savedOutfits: parsed.savedOutfits ?? [], recentCheckIns: parsed.recentCheckIns ?? [] }`. |
| F-17 | Low | Buy | `src/features/advisor/gapDetector.ts:1` | Imports `normalizeColor` from `../pairing/colorMatrix` (the backward-compat facade) instead of `../../lib/colors` directly, even though `colorMatrix.ts` just re-exports the same function from `lib/colors`. Needlessly couples a Buy-tab module to the Pair facade for a generic color utility — exactly the indirection audit.md calls out. | `import { normalizeColor } from '../../lib/colors';` |

---

## 3. Simplification Opportunities

- **Optimistic-update boilerplate (`src/App.tsx`):** the "snapshot prev state → optimistic set → try/await/replace → catch/rollback/toast" pattern repeats 6+ times (`handleMarkOwned`, `handleLogWear`, `handleToggleNeat`, `handleUpdateSavedOutfit`, `handleDeleteSavedOutfit`, `handleLogOutfitWear`). A single generic `runOptimistic(setter, optimisticValue, apiCall, rollbackValue)` helper would remove ~100 lines of duplicated boilerplate and make the F-3 partial-rollback fix easier to apply consistently in one place.
- **`diversifySuggestions` (`ranker.ts:87-175`):** the 4 cascading `findIndex` fallback passes can collapse into a single penalty-weighted selection pass (same-as-previous top/bottom/shoe, occurrence caps, seen-combo), matching audit.md's own suggestion, without changing output.
- **`alternateFootwear` vs `shoeOptions` (`ranker.ts`):** `alternateFootwear` is always `shoeOptions.slice(1).map(...)` — redundant parallel data. Derive it at the call site/type level instead of maintaining two arrays that must stay in sync.
- **`pickCompatibleLayer`'s bespoke formula (`ranker.ts:40-80`):** reusing `evaluateOutfit`'s own breakdown (with `targetOccasion` passed through) instead of a hand-rolled `formality*0.4 + season*0.35 + pattern*0.25` removes both the duplication and the F-6 inconsistency in one change.
- **Three separate wear-increment implementations** (`handleLogWear`, `handleLogOutfitWear`, saved-outfit `logWear` in `api/wardrobe.ts`) should converge on one atomic increment primitive once F-2 is fixed.
- **`capsuleAnalysis.ts`:** `countViableCombinations`/`evaluateCandidateUnlock` each independently re-derive `tops`/`bottoms`/`shoes` via `filterEligibleItems(...).filter(category===...)`; a small shared `splitBySlot(items)` helper removes the duplicated filter chain.
- **`api/_normalize.ts` vs `src/lib/colors.ts`:** currently byte-for-byte identical (no drift today), but hand-duplicated with nothing enforcing they stay in sync — worth a shared-module fix even though no bug exists yet.

---

## 4. Cross-Tab Risks

- **Me ↔ Pair/Buy palette drift (F-9):** `COOL_BOOST_COLORS` missing `navy`/`maroon` means the Me tab can recommend a color the scoring engine doesn't actually reward — the exact single-source-of-truth risk audit.md was written to catch. `WARM_BOOST_COLORS` is already correctly in sync (verified, no issue).
- **Buy ↔ Pair signal conflict on color repetition (F-10):** `color_affinity` is interpreted as a positive signal in Pair and a warning signal in Buy over an overlapping range (4-5 hits), so the two tabs can tell the user contradictory things about the same wardrobe pattern.
- **Me ↔ Backend vote-logic duplication (F-11):** `applyCheckInVote` and the `api/wardrobe.ts` check-in handler are two independent implementations of the same math; they match today but have no structural guarantee of staying in sync.
- **Pair ↔ Pair-UI contract gap (F-1):** `ranker.ts` only exposes a single default `footwear` per suggestion plus a separate `shoeOptions` array; `OutfitSuggester.tsx` consumes the default id for save-state comparison instead of deriving the truly active shoe from `shoeOptions`/`OutfitBoard`'s local swap state. This is a contract mismatch between the engine's output shape and how the UI layer is allowed to interpret it.
- **Buy ↔ Pair capsule contract:** confirmed **no drift** — `evaluateCapsuleCoverage`/`evaluateCandidateUnlock` call the same `evaluateOutfit` used by Pair, and both correctly handle `shoes.length === 0` (except the layer-branch gap in F-12). `gapDetector.ts`/`fitRules.ts` both correctly exclude `archived` as well as `wishlist`.
- **Status isolation (Wardrobe ↔ Pair/Buy):** verified — `'wishlist'`/`'archived'` items are excluded everywhere checked (`findDuplicateOwnedItem`, `gapDetector.ts`, `fitRules.ts`, eligibility filters). No leaks found.

---

## 5. Recommended Next Patch Order

**Quick Wins (low risk, isolated, do first):**
1. F-4 — gate the "Own" button with `!item.pending_sync` (one-line condition change).
2. F-7 — delete the duplicated dead badge JSX block in `ItemCard.tsx`.
3. F-13 — delete the dead `layer` field from `eligibility.ts`'s interface.
4. F-14 — fix the stale doc comment in `colorClassifier.ts`.
5. F-17 — change `gapDetector.ts`'s import to `lib/colors` directly.
6. F-16 — default `savedOutfits`/`recentCheckIns` in `readBootstrapCache`.
7. F-9 — add `navy`/`maroon` to `COOL_BOOST_COLORS`.

**Logic Fixes (real bugs, need care + test coverage):**
8. F-1 — surface the active swapped shoe from `OutfitBoard` to `OutfitSuggester` so `isComboSaved` compares the right id. *(Top priority — user-facing data-trust bug.)*
9. F-2 — switch wear-count updates to a server-side atomic increment (item + saved-outfit paths).
10. F-3 — switch `handleLogOutfitWear` to `Promise.allSettled` with per-item rollback.
11. F-5 — exclude footwear from the heavy/light fabric mismatch check in `evaluateSeasonFabric`.
12. F-6 — pass `targetOccasion` through `pickCompatibleLayer`'s formality check.
13. F-12 — fix the `layer` branch in `evaluateCandidateUnlock` to test all owned shoes.
14. F-10 — resolve the Pair-reward vs Buy-warning overlap on `color_affinity` hits.
15. F-11 — extract shared `applyCheckInVote` logic into `api/_undertone.ts`.

**Optional Refactors (no behavior change, pure maintainability):**
16. F-8 — split `api/wardrobe.ts` into per-resource handlers.
17. `App.tsx` optimistic-update helper extraction (see §3).
18. `ranker.ts` `diversifySuggestions` single-pass rewrite and `alternateFootwear`/`shoeOptions` de-duplication (see §3).
19. F-15 — add cache-age guard for signed URLs (nice-to-have, no reported crash yet).

---

## 6. Test Gaps

- No test for `handleLogWear`/`handleLogOutfitWear` race behavior (F-2) or for the offline-queue `pending_sync` gating on "Own" (F-4).
- No test for `syncQueue.ts` (`saveItemWithOfflineQueue`, `syncPendingUploads`) — dedup-lock behavior and partial-failure retry semantics are untested.
- No render test for `ItemCard`/`MasonryGrid` — would have caught the duplicated badge block (F-7).
- No test for the swapped-shoe save/bookmark contract (F-1) — e.g. generate a suggestion, swap to a non-default shoe, save, and assert the saved outfit's `footwear_id` matches the swapped shoe and that `isComboSaved` would recognize it.
- No test for the footwear-fabric-weight mismatch (F-5) — e.g. linen top + leather shoes should not trigger the season/fabric penalty.
- No test for the new runner-up-shoe card feature (`RUNNER_UP_SHOE_MAX_GAP`/`RUNNER_UP_SHOE_MIN_SCORE` in `ranker.ts`).
- No positive test confirming a layer **is** attached when genuinely compatible — only the negative/summer-skip case is currently covered.
- No test for the winter `-0.03` tolerance branch in the layer-use decision.
- No test with 2+ `eligibleLayers` to confirm the best one (not just any) is picked, or exercising `pickCompatibleLayer`'s occasion-mismatch (F-6).
- No test for `evaluateCandidateUnlock`'s `layer` branch with 2+ owned shoes (F-12).
- No test asserting `COOL_BOOST_COLORS`/`WARM_BOOST_COLORS` stay a superset of (or identical to) `PALETTE_SUGGESTIONS` — would have caught F-9 and prevent future drift.
- No test for `readBootstrapCache` against an old cache payload missing `savedOutfits`/`recentCheckIns` (F-16).
