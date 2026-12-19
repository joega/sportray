# Sportray

Scores, standings, and game alerts in your Omarchy bar.

Follow your teams, check the next matchup, or open a game's details without
leaving your desktop. Sportray is a native Omarchy / Quattro bar widget with a
compact scores panel and a scrolling ticker.

- **Favorite-first** — Keep favorite teams, watched games, and followed leagues
  together in Following.
- **Eight leagues** — Hockey, football, baseball, basketball, and soccer in one
  league chooser.
- **No account or API key** — Direct provider requests, local preferences, and
  no backend or telemetry.

[Install](#install) · [Follow your teams](#follow-your-teams) · [Scores & standings](#scores-and-standings) · [Ticker & alerts](#ticker-and-alerts) · [Keyboard](#keyboard) · [Troubleshooting](#troubleshooting)

<table>
  <thead>
    <tr><th>Following</th><th>Standings</th><th>Game details</th></tr>
  </thead>
  <tbody>
    <tr>
      <td valign="top" align="center"><a href="screenshots/sportray-following.png"><img src="screenshots/sportray-following.png" alt="Following with favorite-team scores, live game status, and an upcoming matchup" width="250"></a></td>
      <td valign="top" align="center"><a href="screenshots/sportray-standings.png"><img src="screenshots/sportray-standings.png" alt="NHL standings grouped by conference with team records and favorites" width="250"></a></td>
      <td valign="top" align="center"><a href="screenshots/sportray-details.png"><img src="screenshots/sportray-details.png" alt="A baseball game's score, inning breakdown, team stats, and live situation" width="250"></a></td>
    </tr>
  </tbody>
</table>

<table>
  <thead>
    <tr><th>Favorite teams</th><th>Sports &amp; leagues</th><th>Game alerts</th></tr>
  </thead>
  <tbody>
    <tr>
      <td valign="top" align="center"><a href="screenshots/sportray-favorites.png"><img src="screenshots/sportray-favorites.png" alt="Searchable favorite-team picker with league filters and saved teams first" width="250"></a></td>
      <td valign="top" align="center"><a href="screenshots/sportray-leagues.png"><img src="screenshots/sportray-leagues.png" alt="League settings with separate Enable and Follow controls and followed-league ordering" width="250"></a></td>
      <td valign="top" align="center"><a href="screenshots/sportray-notifications.png"><img src="screenshots/sportray-notifications.png" alt="Notification settings for starts, scores, finals, pregame reminders, and close games" width="250"></a></td>
    </tr>
  </tbody>
</table>

_Select an image to enlarge it. Screenshots show illustrative games, standings,
and preferences in the stock Catppuccin Latte theme. Sportray follows your
active Omarchy colors and sizing, with Adwaita Sans in the popup. The bar and
ticker retain the shell font._

## Install

On Omarchy 4 with the Quattro shell:

```bash
omarchy plugin add https://github.com/joega/sportray.git --enable
```

Sportray uses the system Python runtime included by Omarchy. It does not install
packages, request privileged access, create a service, or overwrite user
configuration. Sportray 1.1.1 was tested with **Omarchy 4.6.0**, **Quickshell
0.3.2.r7**, and **Qt 6.12**.

Click the bar widget to open today's scores. On Omarchy 4.6, the panel follows
the widget's bar section and supports horizontal and vertical bars.

## Follow your teams

Open **Settings → Favorite teams** to search by team or filter by league.
Favorites stay at the top of the picker and pin their games in league views.
Use **Move up** and **Move down** beside a favorite to set its position in the
saved order. While browsing teams, **Ctrl+Up** and **Ctrl+Down** move the selected
favorite. Following and schedule tabs use that same order after a restart.
When no teams are selected, a short guide helps you get started. **Review leagues**
explains Enable and Follow; selected teams whose scores are disabled are labeled.
Picking a team never silently enables or follows its league. If a favorite's
league is disabled, open the team tab in Following and use its settings action,
such as **Review NBA settings**, to jump to the league's **Enable** control.

After an update that corrects team IDs, **Following → Review saved favorites**
shows any saved picks that could refer to two different teams. Choose the team
you meant to follow or remove the saved pick. Until you choose, the ambiguous
pick is paused. Your other favorites stay active. You can also review these
picks in **Settings → Favorite teams**.

**Following** brings together favorite-team games, temporary game watches, and
slates from leagues you follow. **All teams** and favorite-team tabs narrow the
selected day's games. Each matchup has the same compact card: team logo and
opponent on the left, with the league beside the team name when it fits. The start
time or score sits on the right with game status beneath it. Home/Away and venue
use quieter metadata below, with provider-listed TV and streaming networks beside
Home/Away when available. Radio stations are excluded; network listings may vary by region
and do not guarantee local access. Missing listings leave the card unchanged.
Narrow panels place the time or score beneath the matchup. Long league names,
live updates, odds, and retained-data notices keep the full card width when needed.
The selected team leads its card; each game appears once. Completed cards show
**W** or **L** beside the score for that leading team when the final match score
establishes the result. Tied or unavailable scores stay neutral; a penalty winner
is never guessed from a tied score. Retained results keep their stale label and a
quieter badge. Live, upcoming, and completed groups keep a busy day easy to scan.
Quiet group and date labels keep matchups prominent across scores and schedules;
long labels wrap to stay readable at larger text sizes.

Team tabs filter already loaded scores; they do not request a multi-day schedule.
From **All teams**, **Upcoming →** and **Recent results →** open the agenda for
your favorite teams. Each matchup appears once, even when both teams are favorites.
Filter by team or browse 35-day ranges. **View day** opens the game's league and
date. Back restores the agenda's view, filter, and selected game.

The agenda opens from cached schedules. Up to eight loaded favorite-team
windows are saved locally between restarts. A complete matching window stays
fresh for 15 minutes. Older windows and overlapping date ranges can supply
retained games for up to seven days. Select **Load schedules** to use up to
eight agenda requests during the open popup. The allowance carries across team
filters, date ranges, and both agenda views. **Coverage** shows which teams are
loaded, partial, retained, unavailable, or still unloaded.

For a selected enabled favorite, **Upcoming →** and **Recent results →** open its
35-day team agenda directly, including on an empty score day. Upcoming starts at
today; Recent results ends today. Back restores the selected team, score date,
filter, viewport, and the shortcut you opened.
Compact empty views keep their recovery action fully visible.
Select either team name or use Game actions to open its longer schedule.
Favorites stay in the tab rail on empty days; disabled leagues are labeled.
Back restores your team tab, filter, selected game, and scroll position.
Reopening the panel starts at All teams.
When favorite-team tabs extend past the panel, the side arrows scroll to more
teams without changing your selection. Keyboard Left/Right still switches teams.
Favorite team logos warm in the background, including on days the team has no
listed game. The team abbreviation appears while the logo is unavailable.

<p><a href="screenshots/sportray-team-shortcuts.png"><img src="screenshots/sportray-team-shortcuts.png" alt="Selected favorite on an empty score day with direct Upcoming and Recent results schedule shortcuts" width="320"></a></p>

The filter beside the league chooser counts loaded games; **All**, **Live**,
and **Favorites** help narrow a busy day. Live includes intermissions;
Favorites includes favorite-team games. Filters reset to All when you reopen the
panel. **Show all** returns from an empty filter without changing your follows.
Under **Settings → Sports & leagues**:

| Control | What it does |
| --- | --- |
| **Enable** | Fetch the league's scores and make its view available. |
| **Follow** | Include the enabled league in Following and promote it in navigation. |
| **Reorder** | Change followed-league order. Disabling a league also removes it from the followed set. |

Use **Game actions → Alerts** on a score row, or **Alerts** in game details, to receive alerts for that game
without favoriting either team. **Alerts on** marks an active watch. These controls manage game notifications.

## Scores and standings

Use **Scores**, **Calendar**, and **Standings** to move between the main pages.
Game times follow the Omarchy bar clock’s 12- or 24-hour setting and use the
system’s regional format and time zone. A date-only clock or a bar without a
clock uses the system’s time format.
The league dropdown below the dates chooses Following or a league. The five-day date
carousel, previous/next arrows, and Today reset let you browse completed and
upcoming slates. On an empty league day, Sportray checks for the next scheduled
game after the league selection settles. **View day** opens that game's date.

Open the **calendar button** beside the dates, or press **G**, for **All followed
leagues**. Calendar opens as its own page in the same panel, with one header and
a Back action. The month grid lets you choose a day and see its listed games across
enabled leagues you follow. Selecting a day previews its agenda; **View day**
opens that date in Following. **Leagues** opens the controls for choosing what to
follow. Unloaded days remain unknown; markers identify previously loaded games.
The day agenda uses the same compact matchup cards as scores, including network
listings and final W/L badges. A favorite team leads its card; when both or neither
team is a favorite, the home team leads. Each card opens that day's Following scores;
Back restores the selected card and its scroll position.

Choose a favorite team in the global calendar's selector, or select a team name
in scores, game details, or standings, for its **team schedule**. Favorite-team
tabs replace the selector inside a team schedule; **Calendar** returns to the
global calendar. Switch teams directly while
keeping Upcoming or Recent results selected; recently visited team views remember their
range, selected game, and scroll position during this visit. A nonfavorite team
opened from a game or standings appears as a temporary tab. Opening a team's
schedule does not add it to favorites. **Upcoming** shows listed live and scheduled games
in date groups. **Recent results** shows completed games newest first, starting
with the 35 days ending today. Both use the same compact matchup cards as scores,
with the selected team's score first. Provider-supplied final details, including
penalty finishes, stay visible; Sportray does not infer a win or draw from a tied
score alone.

The team tabs, compact Upcoming / Recent results switch, and date range stay
visible while games scroll. The grouped switch keeps its width when you change
views and distinguishes the selected view from keyboard focus. Each view remembers
its range and scroll position. **View day** opens the
team's league on that game's local date; Back returns to the same view, game,
and viewport. Range arrows browse 35 days at a time; Recent results stops at the
current range ending today. There is no month grid in the team view.

Use a game's **Details** action in team or all-favorites Upcoming and Recent
results to open the matchup from the loaded schedule. Back returns to the same
card and scroll position. **View day** remains the card's primary action.
Focus a card and press Tab or Right to reach **Details**.

The global calendar loads only the selected day, with at most one request per
followed league. Team schedules load a 35-day window. Both reuse recent results
during the shell session, and favorite-team windows can also reopen from the
local cache. Providers may publish only part of a season, especially
playoffs and college schedules. Coverage notices label incomplete schedules. An unmarked date does not prove there are no games;
unannounced start times show **Time TBD**. Failed updates identify retained data.
**Details** expands coverage or update information inline; **Retry** is available
when an update can be attempted. Back restores the previous view, date, filter,
scroll position, and selected action.

<p><a href="screenshots/sportray-calendar-global.png"><img src="screenshots/sportray-calendar-global.png" alt="Global month calendar with a selected-day agenda across followed leagues" width="320"></a> <a href="screenshots/sportray-calendar.png"><img src="screenshots/sportray-calendar.png" alt="Upcoming team games grouped by date in compact matchup cards" width="320"></a> <a href="screenshots/sportray-results.png"><img src="screenshots/sportray-results.png" alt="Recent team results grouped by date with team-first scores" width="320"></a></p>

| League | Scores | Standings |
| --- | :---: | :---: |
| NHL | ✓ | ✓ |
| NFL | ✓ | ✓ |
| MLB | ✓ | ✓ |
| NBA | ✓ | ✓ |
| NCAA Football | ✓ | — |
| NCAA Men's Basketball | ✓ | — |
| Premier League | ✓ | ✓ |
| MLS | ✓ | ✓ |

Choose the **Standings** tab, or press **S**, to open the selected league's
table. From Following, choose a league first. **Scores** returns to its games;
**Refresh** updates the table while standings are open.

NFL, MLB, and NBA tables use the provider's **playoff seed order** within each
conference or league; soccer uses table ranks. ESPN tables show the season the
provider returns, including offseason tables. NHL standings use the current local
calendar date, independently of the selected score date. College standings remain
unavailable. Each group shares aligned column headers suited to its sport. Select
a team's star to add or remove a favorite; selecting the table row leaves favorites
unchanged. Select a team name to open its schedule.

Favorite and game-alert changes show a brief confirmation with **Undo**. Use
the button or **Ctrl+Z** outside text fields and open menus to undo the latest
change while it remains available. Other preferences stay unchanged.

### Open a game

Select a loaded score row for its local detail view: score, status, venue, period
or inning totals, team stats, and live situation where the provider supplies them.
Upcoming games can show a bookmaker line and over/under with attribution.
Odds are shown by default. Turn off **Settings → Display → Show betting odds**
to hide betting lines, totals, and bookmaker names throughout Sportray.

**Settings → Display → Spoiler mode** is off by default. Turn it on to hide
scores, outcomes, and standings. The bar and ticker use neutral labels, and
alerts keep the matchup and **Open game** action while hiding the result.
Open Game details and select **Reveal game** to see that matchup in the popup.
**Hide result** covers it again. Closing the popup clears reveals.

Missing optional sections stay out of the way; long play descriptions wrap and
long period tables scroll horizontally.
Upcoming details emphasize the matchup, start time, venue, and available odds.
Upcoming NHL and NBA matchups show both season records when the data is already
loaded. NHL records come from the scoreboard, and NBA records use matching
standings from the current session. Spoiler mode hides the season records.
**Last five results** uses fresh team schedules already cached in the session.
It lists wins and losses newest first for each team with enough verified
coverage. NBA form uses the published schedule for regular-season matchups.
Spoiler mode hides these results, and opening Details adds no schedule requests.
Live details put the score and current situation first; completed games show
the result before their scoring breakdown and stats. The shared detail scoreboard
keeps team identity and scores consistent with upcoming matchups; scoring, situation, and stats use separate readable groups.
Live and final NHL details list goals with the scorer, team, period, and elapsed
time when the loaded scoreboard covers every goal. A shootout winner is listed
separately. Spoiler mode hides the summary until you reveal that game. The
summary updates with the regular scoreboard and adds no provider requests.
Live and final NBA details show each team's points, rebounds, and assists
leaders when the loaded ESPN scoreboard supplies them, including any
co-leaders ESPN lists. Spoiler mode hides the leaders until you reveal that
game. The sections use the same score updates without additional requests.

Open details follow the existing score feed, preserving scroll and action focus
as data updates. An update message identifies retained scores if a request fails
or the game disappears from the latest slate. **Game actions** keeps team schedules,
alerts, and the source together on each compact score card. The source action opens ESPN
gamecast, MLB.com gameday, or NHL.com gamecenter.
Changed scores briefly highlight when desktop motion is enabled. Initial loads,
retained stale scores, and recycled rows stay quiet.

## Ticker and alerts

The bar indicator highlights favorite-team activity. Its hover text gives more
context, while the ticker scrolls live scores, upcoming games, and recent finals.

![The compact ticker with live scores, team logos, league groupings, and Pause](screenshots/sportray-ticker.png)

- **Pause / Resume** controls ticker motion. Under **Settings → Ticker**, choose
  visibility, top/bottom placement, and scroll speed.
- Hover pauses scrolling without changing manual Pause. Resume continues from
  the same position. Reduced motion keeps the ticker still; a short slate that
  fits on screen also stays still. Hover text includes the full matchup and source.
- Turning the ticker off removes its reserved space at the screen edge.
- Select a ticker game to open its provider page. Select other ticker space to
  open the scores panel. Games without a safe provider link keep the panel action.
- Under **Settings → Notifications**, independently choose game starts, score
  changes, and finals, plus optional pregame reminders and close-game alerts.
- Under **Team alerts**, choose a favorite and turn on **Customize alerts**
  to set its alert types. Favorites inherit the global settings by default,
  and turning customization off restores inheritance. For a matchup between
  two favorites, either team's enabled preference can trigger one alert per
  event. Explicit game watches use the global alert types. The main Notifications
  switch and Snooze apply to all game alerts.
- **Pregame reminder lead time** offers 15, 30, or 60 minutes, with 30 minutes
  as the default. Reminders use the latest known start time for today's games.
- Select **Open game** on an alert to open that matchup on its scheduled local
  date. If the game is unavailable, Sportray opens the scores for that date.
- **Snooze for 1 hour** pauses game alerts while scores keep updating.
  Settings shows when alerts resume, and **Resume alerts** ends the pause early.
  The expiry survives a restart. Alerts skipped during snooze stay skipped.
- **Quiet hours** pauses game alerts on a daily schedule in local time. It is
  off by default. Set a start and end time, such as 10 PM to 7 AM for an
  overnight schedule. Scores keep updating and skipped alerts stay skipped when
  quiet hours end. During quiet hours, **End snooze** clears only the timed snooze.
- **Send test notification** previews the Omarchy notification channel.

Alerts follow favorite teams and watched games. Requests adapt to the slate and
stay infrequent when nothing is live. Disabling or removing Sportray stops its
background score requests and alerts; a settings save already in progress gets
up to 2.5 seconds to finish.
After the system wakes, the next clock tick picks up an overdue score refresh
through the usual request pacing and provider cooldowns.
If a game on the current slate is still live or in intermission at midnight,
Sportray keeps polling that slate at the usual cadence and can deliver its final
alert. It returns to today once those games and alerts settle and the panel is
closed. You can still choose a date while browsing.
Notification delivery uses the desktop's standard notification interface with a
five-second call timeout and one active sender. At most 16 alerts wait for delivery;
pending score changes for the same game are combined, pending finals are protected
from lower-priority queue eviction, and queued alerts expire after two minutes.
Failed or expired deliveries are not
automatically replayed. Local shell logs record delivery failures.

## Keyboard

| Key | Action |
| --- | --- |
| `[` / `]` | Previous / next day. |
| `T` | Return to today. |
| `G` | Open the global calendar from scores. |
| `S` | Toggle Scores / Standings on a supported league view. |
| `R` | Refresh scores or the open standings table. |
| `N` | Open Settings from scores. |
| `F` | Cycle All / Live / Favorites in Following scores. |
| `Menu` / `Shift+F10` | Open Game actions for the selected score row. |
| `Ctrl+Z` | Undo the latest favorite or alert change outside editors and menus. |
| `?` | Show shortcuts for the current view outside editors and menus. |
| `B` | Focus favorite-team tabs in Following or team schedules. Left/Right selects a team; Down reaches available Following schedule shortcuts or leaves the rail. Escape leaves the rail. |
| `V` | Review leagues while browsing Favorite teams. |
| `F` / `/` | Filter leagues / search while browsing Favorite teams. |
| Arrow keys | Move through the active chooser, rows, or detail/settings actions. Left/Right scrolls a long scoring table in details. |
| Page Up / Page Down | Scroll game details or page through score rows. |
| Home / End | Jump to the beginning or end of details or score rows. |
| Enter / Space | Activate the selected action. |
| Escape | Return to the previous view, or close the panel. |

In Favorite teams, press Down or Enter from search to browse results; Enter on a
result toggles its favorite state. Editors and open dropdowns own their keys. Tab follows Omarchy's neighboring-panel
navigation rather than cycling through Sportray's actions. Native dropdowns,
Game actions, and the calendar keep their own Tab navigation.
Use the **?** button when shown for the same contextual keyboard help. Escape
closes the help sheet and returns focus to the control you were using.

From a selected enabled team tab in Following, Down focuses its schedule shortcuts.
Left/Right chooses Upcoming or Recent results; Enter opens it. Up returns to the
team tabs, and Down or Escape returns to scores. These shortcuts keep the shell's
Tab / Shift+Tab navigation to neighboring panels.

Inside the global calendar, arrows move between dates, Page Up / Page Down change
months, and Enter previews the focused day. In a team schedule, Page Up / Page Down
change the 35-day range. B focuses the team tabs; Left/Right selects a team and
Down moves to the current view control. Left/Right switches Upcoming / Recent
results when a view control is focused; Down moves into its games. Tab reaches
the team tabs, view switch, and matchup actions; Escape
returns to the previous view.

## Data sources and privacy

Scores and team data come directly from NHL, ESPN, and MLB StatsAPI endpoints.
NHL uses its public scoreboard API; MLB uses ESPN with a StatsAPI fallback. Other
supported league scoreboards and team lists use ESPN. Standings use ESPN or NHL.
The global calendar uses daily league scoreboards and MLB StatsAPI. Team schedules
use NHL club schedules, ESPN team schedules, and MLB StatsAPI team/date queries.
Both avoid unsupported ESPN date-range scoreboard requests. Soccer team schedules
combine ESPN fixture and completed-result requests for each relevant season, plus
a partial next-event hint. Each selected-team plan stays within eight sequential
requests and uses the existing response and session-cache limits.

Score, standings, calendar, and logo requests share a limit of one active HTTPS
request per host, with a three-second pause after each completed request.
Different hosts can be fetched in parallel. The same limit applies to Refresh
and Retry. A request that waits 30 seconds for a slot can fail locally and keep
the last good data visible.

Optional team logos are fetched from reviewed ESPN/NHL asset hosts, validated
for format, byte size, and dimensions, and cached in `~/.cache/sportray/logos`.
One background queue prioritizes favorites and the current slate, with room
for up to 192 images on disk. A cached logo is reused for 30 days before it is
eligible for refresh. If a refresh fails, the last validated image can still
display. NHL uses reviewed ESPN PNGs while preserving NHL team and favorite
IDs. Team text remains visible when an image is unavailable.

Sportray has no backend, account, analytics service, or telemetry. It does not
upload preferences, ask for API keys, or execute downloaded code. It is currently
tested only in the United States; provider availability may vary by region.

## Manage or remove

```bash
omarchy plugin enable io.github.joega.sportray
omarchy plugin disable io.github.joega.sportray
omarchy plugin remove io.github.joega.sportray
```

Removal leaves preferences at
`~/.local/state/omarchy/settings/sportray.json`, so reinstalling keeps your setup.
Remove that file separately for a preference reset. Cached logos in
`~/.cache/sportray/logos`, saved favorite schedules in
`~/.cache/sportray/calendar/favorites-agenda.json`, and any older Calendar
cache in the same directory also remain.

## Troubleshooting

- **After a code update:** run `omarchy restart shell` to load the new QML.
- **No games:** check that the league is enabled, choose another date, use
  the team calendar to find the next listed game, use **View day**, or select
  **Refresh**.
- **A provider is unavailable:** healthy leagues keep working. Following shows
  league-specific failures and marks retained scores as stale; a failed request
  is not treated as a confirmed empty day. Standings also label retained data
  and provide a retry action. Update notices distinguish timeouts, connection
  failures, and provider pauses. Scores, standings, and calendars share server
  cooldowns: Refresh, Retry, and date changes respect the same pause. A rate
  limit pauses that host for at least one minute. A service-unavailable response
  without a valid retry hint also pauses for a minute. Accepted server retry
  delays are capped at 24 hours. Other provider hosts remain available.
- **Widget missing:** re-enable it and restart the shell.
- **Preferences:** avoid deleting the state file unless you want to reset your setup.

Open **Settings → Status** to see the latest successful score refresh for each
enabled league, its current update status, and when a postponed retry becomes
eligible. The test notification reports whether the desktop accepted it.

<details>
<summary>Validate a checkout and prepare a release</summary>

Run checks from the repository root. The profiles are cumulative:

```bash
python3 tools/check.py --profile portable --artifacts /tmp/sportray-portable
python3 tools/check.py --profile qt --artifacts /tmp/sportray-qt
python3 tools/check.py --profile omarchy --jobs 2 --artifacts /tmp/sportray-omarchy
```

| Profile | Required environment | Coverage |
| --- | --- | --- |
| `portable` | Linux, Python 3, Node.js, Git, Bash and standard Unix tools | Provider and policy fixtures, storage/transport/image helpers, summon behavior, text safety, syntax, and validation-runner regressions. |
| `qt` | Portable requirements plus Qt Quick, QtTest and `qmltestrunner` | Real Qt bindings and service transitions with deterministic process fixtures. |
| `omarchy` | Qt requirements plus the installed Omarchy shell, Quickshell, `qmllint`, `dbus-daemon`, system PyGObject, theme tools and fonts | Native isolated service/process tests, notification actions on a private session bus, interaction and rendering fixtures in five layouts, actual shell imports, and plugin validation. |

Missing dependencies, skipped tests, empty test runs, failures, and timeouts fail
the selected profile. `--jobs 2` runs independent checks concurrently.
Artifacts include a machine-readable summary, versions,
source hashes, per-command logs, and native captures. Logs and source evidence
are written before the native process starts, so interrupted runs retain useful
diagnostics. Use a new artifact directory for each run. The checks use fixture
data and isolated test homes; they do not install the plugin or change the live
desktop or preferences. Offscreen tests do not replace physical desktop testing.
GitHub CI runs the portable profile on Node.js 24 and 26 and keeps its evidence.

Before publishing a release, validate the exact candidate from a clean checkout
or public source archive. On a disposable Omarchy desktop, install that same
candidate, upgrade from the previous release, then exercise disable, re-enable,
remove and reinstall. Check that background requests and alerts stop when
disabled, preferences survive removal, and team switching plus **View day → Back**
work with keyboard and pointer. Record the commit, host versions and results
beside the validation artifacts. Review the manifest version and release notes
against the current README: the visible global selected-day calendar and team
schedules are distinct from the dormant legacy calendar hydration route.

</details>

<details>
<summary>Measure service performance over time</summary>

Run the isolated service replay on Omarchy with a new artifact directory:

```bash
python3 tools/soak.py --artifacts /tmp/sportray-soak
```

The default run spends eight hours cycling through empty, live, offline, and
recovered NHL score feeds, then checks that releasing the last widget stops
work. For a shorter check, add `--seconds 150 --cycles 1 --sample-seconds 5`.
The replay exercises the real scheduler, settings, and notification queue in a
separate Quickshell instance using local fixtures and a test notification sender.

Use the mixed replay to exercise NHL, NBA, and NFL scores together:

```bash
python3 tools/soak.py --profile mixed --seconds 900 --cycles 3 --sample-seconds 5 --artifacts /tmp/sportray-mixed-soak
```

The mixed profile serves local fixtures through the real transport pacing
helper. It checks that ESPN's shared cooldown leaves NHL updating and that
quiet hours and recovery avoid duplicate alerts.

The report includes Quickshell CPU and RSS, main-thread context switches as a
proxy for scheduling activity, fixture requests and alerts, and the age of
the last accepted score snapshot. Compare runs with the same sampling interval.
These measurements cover the service process. Provider publication latency,
compositor rendering, and physical display or suspend behavior require separate
measurements.

</details>

<details>
<summary>Refresh the documentation screenshots</summary>

Requires the installed Omarchy UI modules, Quickshell, Qt Quick / QtTest,
Adwaita Sans, and JetBrainsMono Nerd Font. Render a review set with:

```bash
python3 tools/capture-readme.py /tmp/sportray-readme
```

Add `--theme catppuccin` for a dark-theme review.
Without an output argument, the tool refreshes the README images and root
`preview.png`. It uses illustrative state, stock theme files, and an isolated
HOME; it does not load or change the installed plugin, desktop theme, or user
preferences. Team logos pass through Sportray's bounded raster helper.
These captures document appearance, not desktop interaction testing.

The calendar image comes from the native interaction fixture:

```bash
SPORTRAY_TEST_ARTIFACT_DIR=/tmp/sportray-ui python3 tests/test-ui-presentation.py
cp /tmp/sportray-ui/ui-light/upcoming.png screenshots/sportray-calendar.png
cp /tmp/sportray-ui/ui-light/calendar-global.png screenshots/sportray-calendar-global.png
cp /tmp/sportray-ui/ui-light/team-results.png screenshots/sportray-results.png
cp /tmp/sportray-ui/ui-light/following-team.png screenshots/sportray-team-shortcuts.png
```

</details>

<details>
<summary>Explore the visual design</summary>

A separate native design preview illustrates a featured matchup, quieter
navigation, scoreboard details, and weekly team schedules. It uses illustrative
games and an isolated HOME; it does not change the installed plugin or saved
preferences. Render light, dark, narrow, and larger-text review images, or open
the connected preview on an active Wayland desktop:

```bash
python3 tools/preview-ui.py /tmp/sportray-direction
python3 tools/preview-ui.py --live --theme catppuccin
```

Logos use the same bounded raster helper as documentation captures. Use
`--logo-cache /path/to/logos.json` to reuse a previously validated capture cache.
This is a visual prototype; its illustrative data and simplified actions do
not replace the installed sports views.

</details>

## License

[MIT](LICENSE). See [CHANGELOG.md](CHANGELOG.md) for release notes.
