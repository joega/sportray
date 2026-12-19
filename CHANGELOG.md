# Changelog

All notable changes to Sportray are documented here.

## 1.1.1

- Keep NHL games labeled **Live** when the clock stops during play. Confirmed
  breaks still show **Intermission**.
- Wait for the selected league to settle before looking up the next game on an
  empty slate, reducing provider requests during rapid tab switching.
- Improve the reliability of native UI validation by limiting longer layout
  waits to the steps that need them.

## 1.1.0

- Open the right matchup and date from a game alert. Choose how early pregame
  reminders arrive, customize alerts per favorite team, and pause notifications
  with timed snooze or scheduled quiet hours while scores continue updating.
- Open Game details directly from Upcoming and Recent results. Back restores
  the selected matchup, scroll position, and keyboard focus.
- See NHL and NBA season records and recent form when the data is available.
  Follow NHL goals and NBA points, rebounds, and assists leaders in live and
  final games using the existing scoreboard.
- Choose spoiler mode or hide betting odds. Spoiler mode covers results across
  the popup, ticker, and alerts, with a reveal action for individual games.
- Reorder favorites and follow the desktop's time format and system locale.
  First-run guidance and larger-text layouts make favorites and league setup
  easier to reach.
- Reopen loaded favorite schedules across restarts. The agenda identifies
  retained coverage and preserves the shared eight-request load allowance.
  Persistent team logos warm in the background.
- Recover the live slate after display removal and keep the Scores popup clear
  of the bottom ticker at larger text sizes.
- Open **Settings → Status** to see when a league last updated, why it's
  waiting, and whether the desktop accepted a test notification.

## 1.0.0

- Switch favorite teams in **Following** and jump straight to their
  **Upcoming** games or **Recent results**. Team logos load as tabs come into
  view, even on days with no games for that team.
- Browse upcoming games and recent results for all favorites in one agenda,
  filter by team, and page through 35-day ranges. **Load schedules** shares an
  eight-request allowance across both views while the popup is open.
- Scan scores, schedules, and the global **Calendar** day agenda using the same
  compact matchup cards. Cards show broadcast networks when listed and W/L
  badges from the displayed team's perspective. **View day** opens scores for
  the matchup date, and Back restores the agenda's selection and scroll position.
- Corrected 26 ESPN team IDs across the NFL, MLB, and NBA. On upgrade, use
  **Following → Review saved favorites** to confirm or remove a saved pick that
  could refer to either of two teams. Other favorites stay active.
- Keep live games updating across local midnight and catch up on overdue scores
  after wake. Requests run one at a time per host and share provider cooldowns.
  Failed updates mark retained scores and schedules as stale.
- Show freshly loaded schedules as current as soon as they arrive.
- Recover from stalled notification delivery and discard expired queued alerts.

## 1.0.0-rc.9

- Updated Omarchy 4.5 bar placement through the public layout snapshot and
  restored professional standings for the current provider response shapes.
- Restored NHL team logos with reviewed raster mappings and dated NHL standings
  requests that preserve the no-redirect transport boundary.
- Moved provider JSON, state persistence, and logo loading through bounded
  helpers; rendered provider text plainly and kept settings watching metadata-only.
- Fixed settings reloads on first installation when the settings parent did not
  exist before startup, and preserved future-version state during shutdown.
- Preserved per-league Following failures and stale scores without interrupting
  healthy leagues or reporting a failed request as an empty day.
- Bound background workers to the first and last widget instances so disabling
  or removing Sportray stops score requests and alerts; pending settings saves
  have a bounded completion window.
- Kept open game details current as scores change, with update age and explicit
  retained-data messages when a refresh fails or a game disappears.
- Added rendered standings loading, empty, unavailable and retained-table states,
  retry actions, and a Refresh action that updates the selected table.
- Fixed theme-color lookup in refreshed detail and action delegates on the
  current Qt runtime.
- Corrected detail action focus and kept detail/settings viewport keys from
  changing the score list behind them.

- Replaced external game-page sink substring checks with one exact-host HTTPS
  admission policy, including executable deceptive-URL boundary coverage.
- Fixed the bottom ticker rendering only league headings after games became
  activatable: the pointer target no longer sits inside the game Row (its
  fill anchor broke Row layout and collapsed the game text), and league
  headings keep trim-proof trailing breathing room ahead of the first game.
- Made individual bottom-ticker games activatable with explicit owner
  confirmation: selecting a game with a safe provider link opens its provider
  game page (ESPN gamecast, MLB.com gameday, or NHL.com gamecenter) through
  the guarded HTTPS and provider-host source route, while other ticker chrome
  keeps the panel-open action. Games without a safe link stay neutral and
  non-activatable.
- Restored the default popup border on the main scores panel so it reads as a
  framed card like other Omarchy popups; bar attachment, zero margin/gap, and
  the ticker's accent edge are unchanged.
- Hardened external game-page links with an HTTPS and provider-host check at
  the open action, and restricted ESPN team links to the reviewed ESPN game
  host.
- Rendered provider-derived score text as plain text, decoded team logos at a
  bounded size with caching, coalesced per-league update bursts into one
  aggregate recompose, and normalized favorite identities once per sort pass.
- Omit the clock from ticker live status for untimed baseball games (inning
  only); timed sports keep their clock.
- Refreshed `preview.png` with a current 1280×720 capture of the desktop, scores panel, and ticker.
- Replaced the floating ambient game card with a 32-pixel bottom-edge ticker
  that reserves screen space and continuously scrolls the current slate. Live
  games lead future schedules, only finals from the last 12 hours remain, and
  activating the strip opens the normal scores panel. Sport emoji and friendly
  league headings group adjacent scores without repeating provider IDs, and
  compact team logos precede team names when available. League transitions use
  a larger visual gap than games within the same group, whose separators reuse
  the next game's sport emoji with three spaces on each side.
- Recorded the owner's confirmation that the personally captured `preview.png`
  may be submitted as shown, including its visible provider and team marks.
- Kept Omarchy's interactive safety confirmations in the documented install
  and removal commands, and clarified runtime dependencies, network access,
  privilege boundaries, and retained preference state.
- Reduced provider traffic with per-league due checks, bounded five-date and
  next-game caches, schedule-aware long polling windows, failure backoff, and
  per-session jitter. Score requests remain whole league/day slates rather
  than per-game calls, and fresh snapshots survive panel and date navigation.
- Removed completed planning records, obsolete QML components, a test-only
  lifecycle model, machine-specific test paths, and nonessential supporting
  screenshots from the public tree.
- Added repository ignore rules and restricted provider game actions to exact
  HTTPS ESPN and NHL hosts.
- Fixed clean-start popup placement so a right-side tray widget opens beneath
  its icon instead of being clamped to the top-left corner.
- Added inline venue names and restrained home-team color tints to score
  rows and next-game cards, with validated color and neutral fallback paths.
- Added labeled ESPN and NHL.com source actions to game rows and next-game
  cards. They open the provider game page in the Omarchy browser, with safe
  provider URL fallbacks when an event omits its optional link.
- Added a next-game lookahead for empty league days. The empty message remains
  first, followed by the first upcoming game and a one-click jump to its active
  league date.
- Added a **Send test notification** action under Settings → Notifications so
  users can preview the Omarchy alert channel without changing preferences or
  notification deduplication state.
- Temporarily disabled the experimental Calendar route and its background
  schedule hydration in production while multi-day cache behavior is reworked;
  daily favorite-team score tracking remains unchanged.

## 1.0.0-rc.7

- Refreshed the local release candidate after provider-efficiency hardening:
  per-league request admission, bounded score and next-game caches,
  schedule-aware polling windows, failure backoff, and session jitter remain
  covered by the verified candidate.
- Updated the public preview to a focused 834×962 panel capture.
- Prepared the verified candidate and its Git tag for public availability. A
  GitHub Release and Marketplace submission remain separate publication steps.

## 1.0.0-rc.6

- Completed the public-release UI/UX pass with a current 16:9 Omarchy preview,
  light-theme, settings, and next-game supporting captures, plus favorite-first,
  eight-league, and no-account Marketplace copy.
- Kept sparse panels compact while resizing after a date or destination fetch
  settles, so navigating from a short slate to a dense slate grows the attached
  card without letting ordinary polling churn its height.
- Updated the local release candidate metadata to `1.0.0-rc.6`; no tag, push,
  GitHub release, or Marketplace submission was performed.

## 1.0.0-rc.5

- Added a compact date carousel for previous, current, and upcoming daily
  score slates; selected dates now drive provider queries and result filtering.
- Moved refresh into the fixed header and tightened score/settings hierarchy by
  removing repeated date, sport, destination, and Following/team labels.
- Refined the settings close action, settings helper copy, and score-only
  refresh visibility for a cleaner utility flow.
- Removed the redundant live-scores status row, added relative date labels and
  a clear return-to-today action, and prioritized the next scheduled favorite
  game in the ambient bar when available.
- Marked the verified local release candidate as a stopping point; no tag,
  push, GitHub release, or Marketplace submission was performed.

## 1.0.0-rc.4

- Added a bounded vertical sport chooser and virtualized grouped score slate
  for Following plus all eight supported leagues.
- Added stable scoreboard rows for scheduled, live, final, stale, and
  unavailable states with fixed team/logo and score columns.
- Unified sports, favorite-team, and notification preferences behind one
  settings hub with searchable favorites and canonical IDs.
- Added local semantic Omarchy icons, restrained sport atmosphere, and
  theme-aware light/dark and increased-text-scale layouts.
- Refreshed the release preview and completed the U2 actual-Omarchy runtime
  matrix; direct pointer/wheel injection remains an environment limitation.

## 1.0.0-rc.3

- Added the disabled-by-default MLS league with canonical `usa.1` routing,
  normalized soccer edge states, a bounded 30-team team catalog, soccer-aware
  formatting, and isolated polling/recovery.
- Added the disabled-by-default NCAA Men's Basketball league with canonical
  `mens-college-basketball` routing, normalized scheduled/live/halftime/final
  states, half-based formatting, a bounded 50-team provider-owned catalog, and
  isolated polling/recovery.
- Added the disabled-by-default NCAA Football league with canonical ESPN
  routing, normalized fixtures, bounded FBS-focused team selection, sport-
  correct football states, and isolated polling/recovery.
- Added the disabled-by-default English Premier League with canonical
  `eng.1` routing, normalized soccer edge states, a bounded current-season
  team catalog, soccer-aware formatting, and isolated polling/recovery.
## 1.0.0-rc.2

- Added a favorites-first Following home and stable per-league navigation.
- Pinned favorite games above each league slate and refreshed the compact
  score-card/header visual system.
- Separated Teams and notification preferences into nested utility
  destinations with keyboard focus and Escape restoration.
- Added stale-age/retry presentation and completed current-source dense-scroll
  and four-side Omarchy runtime verification.
- Refreshed the Marketplace preview for the redesigned panel.

## 1.0.0-rc.1

- Prepared the first release candidate for final fresh-install and Marketplace
  verification.

## 0.0.1

- Added a native Omarchy Quattro bar widget and nested scores panel.
- Added NHL, NFL, MLB, and NBA normalized scoreboard adapters.
- Added favorites, persistent settings, adaptive polling, stale/error
  isolation, and favorite-team notifications.
- Added keyboard navigation, theme-aware layouts, bounded dense panels, and
  fixture-driven verification.

The `v1.0.0-rc.7` Git tag identifies the `1.0.0-rc.7` release-candidate
snapshot. The current `1.0.0-rc.9` candidate is prepared locally and remains
untagged and unpublished. A GitHub Release and Marketplace update are separate
publication steps.
