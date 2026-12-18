import QtQuick
import "../model/TransportOutcome.js" as TransportOutcome
import Quickshell.Io
import "../providers/EspnProvider.js" as EspnProvider
import "../providers/NhlProvider.js" as NhlProvider
import "../model/StandingsModel.js" as StandingsModel
import "../model/ResponsePolicy.js" as ResponsePolicy
import "../model/DateModel.js" as DateModel

// One shared, on-demand standings request. It intentionally does not join the
// scoreboard scheduler: opening a league table is an explicit view action and
// this first slice owns at most one active standings request.
Item {
  id: root
  property var transportState: TransportOutcome.createState()
  property string transportUrl: ""

  readonly property string transportHelperPath: decodeURIComponent(
    Qt.resolvedUrl("../scripts/provider-transport-helper.py").toString().replace("file://", ""))

  property string leagueId: ""
  property var groups: []
  property var rows: []
  property var season: null
  property bool hasData: false
  property bool loading: false
  property bool stale: false
  property string errorCode: ""
  property string errorSummary: ""
  property int partialErrorCount: 0
  property string lastSuccessAt: ""
  property string requestLeagueId: ""
  property string pendingResponseBody: ""
  property bool responseTooLarge: false
  property int requestGeneration: 0
  property int activeRequestGeneration: 0
  property bool ownerDestroyed: false
  property bool requestInFlight: false
  property string pendingLeagueId: ""
  property string pendingUrl: ""

  function clear() {
    root.leagueId = ""
    root.groups = []
    root.rows = []
    root.season = null
    root.hasData = false
    root.loading = false
    root.stale = false
    root.errorCode = ""
    root.errorSummary = ""
    root.partialErrorCount = 0
    root.lastSuccessAt = ""
  }

  function userSafeError(code) {
    if (code === "partial-data") return "Some standings could not be updated"
    if (code === "invalid-data") return "Standings could not be read"
    return "Standings are temporarily unavailable"
  }

  function parseBody(raw, targetLeague) {
    if (!raw || !ResponsePolicy.bodyWithinLimit(raw)) return null
    try {
      var payload = JSON.parse(raw)
      var parsed = targetLeague === "nhl"
        ? NhlProvider.parseStandingsResponse(payload)
        : EspnProvider.parseStandingsResponse(payload, targetLeague)
      if (!parsed || !Array.isArray(parsed.groups) || !Array.isArray(parsed.errors)) return null
      var groups = parsed.groups.map(function(group) {
        return {
          id: group.id,
          label: group.label,
          entries: Array.isArray(group.entries) ? group.entries : group.rows
        }
      })
      const normalized = StandingsModel.normalizeGroups(groups, targetLeague, parsed.errors)
      normalized.season = parsed.season || null
      return normalized
    } catch (error) {
      return null
    }
  }

  function applyResult(result, targetLeague) {
    if (!result || !Array.isArray(result.groups) || !Array.isArray(result.rows)
        || !Array.isArray(result.errors)) {
      root.loading = false
      root.errorCode = "invalid-data"
      root.errorSummary = root.userSafeError(root.errorCode)
      root.stale = root.hasData
      return
    }

    root.loading = false
    root.leagueId = targetLeague
    if (result.errors.length > 0 && result.rows.length === 0) {
      root.stale = root.hasData
      root.errorCode = "invalid-data"
      root.errorSummary = root.userSafeError(root.errorCode)
      root.partialErrorCount = result.errors.length
      return
    }

    root.groups = result.groups
    root.rows = result.rows
    root.season = result.season || null
    root.hasData = true
    root.stale = result.errors.length > 0
    root.errorCode = result.errors.length > 0 ? "partial-data" : ""
    root.errorSummary = result.errors.length > 0 ? root.userSafeError(root.errorCode) : ""
    root.partialErrorCount = result.errors.length
    root.lastSuccessAt = new Date().toISOString()
  }

  function startPendingRequest() {
    if (root.ownerDestroyed || root.requestInFlight || root.pendingLeagueId === "") return
    root.requestLeagueId = root.pendingLeagueId
    var url = root.pendingUrl
    root.pendingLeagueId = ""
    root.pendingUrl = ""
    if (TransportOutcome.remaining(root.transportState, url, Date.now()) > 0) {
      root.loading = false
      root.stale = root.hasData
      root.errorCode = "rate-limited"
      root.errorSummary = TransportOutcome.message(root.errorCode)
      return
    }
    root.transportUrl = url
    root.pendingResponseBody = ""
    root.responseTooLarge = false
    requestProcess.requestGeneration = root.activeRequestGeneration
    requestProcess.outcomeBody = ""
    requestProcess.outcomeTooLarge = false
    requestProcess.command = ["/usr/bin/python3", root.transportHelperPath, url]
    root.requestInFlight = true
    requestProcess.running = true
  }

  function load(targetLeague, force) {
    if (root.ownerDestroyed || typeof targetLeague !== "string" || targetLeague === "") return false
    // NHL /now redirects. Query today in the same local calendar used by
    // scores, independent of the selected historical score date. Keep the
    // transport redirect policy closed. Recompute on each load/refresh.
    var url = targetLeague === "nhl"
      ? NhlProvider.buildStandingsUrl(DateModel.localDateKey(new Date()))
      : EspnProvider.buildStandingsUrl(targetLeague)
    if (url && !force && root.leagueId === targetLeague && (root.loading || root.hasData)) return false

    // A Process stop is asynchronous. Invalidate the old run, but do not
    // overwrite its identity or command until exited has drained its output.
    root.requestGeneration++
    root.activeRequestGeneration = root.requestGeneration
    root.pendingLeagueId = url ? targetLeague : ""
    root.pendingUrl = url || ""
    if (root.requestInFlight) requestProcess.running = false

    // Last-good data belongs to one league. Retain it for that league's
    // refresh failures, never while loading or failing a different table.
    if (root.leagueId !== targetLeague || !url) root.clear()
    root.leagueId = targetLeague
    if (!url) {
      root.errorCode = "unsupported"
      root.errorSummary = "Standings are not available for this league"
      return false
    }
    root.loading = true
    root.errorCode = ""
    root.errorSummary = ""
    root.partialErrorCount = 0
    root.startPendingRequest()
    return root.requestInFlight || root.pendingLeagueId !== ""
  }

  function refresh(targetLeague) {
    return root.load(targetLeague, true)
  }

  function snapshot() {
    return {
      leagueId: root.leagueId,
      groups: root.groups,
      rows: root.rows,
      season: root.season,
      hasData: root.hasData,
      loading: root.loading,
      stale: root.stale,
      errorCode: root.errorCode,
      errorSummary: root.errorSummary,
      partialErrorCount: root.partialErrorCount,
      lastSuccessAt: root.lastSuccessAt
    }
  }

  function appendChunk(chunk) {
    if (root.responseTooLarge) return
    var value = String(chunk || "")
    if (!ResponsePolicy.canAppend(root.pendingResponseBody, value)) {
      root.responseTooLarge = true
      if (requestProcess.running) requestProcess.signal(9)
      return
    }
    root.pendingResponseBody += value
  }

  Component.onDestruction: {
    root.ownerDestroyed = true
    root.activeRequestGeneration++
    root.pendingLeagueId = ""
    root.pendingUrl = ""
    if (requestProcess.running) requestProcess.running = false
  }

  Process {
    id: requestProcess
    running: false
    property string outcomeBody: ""
    property bool outcomeTooLarge: false
    property int requestGeneration: 0

    stdout: SplitParser {
      splitMarker: ""
      onRead: function(data) {
        if (!requestProcess.outcomeTooLarge) {
          if (requestProcess.outcomeBody.length + data.length > 1024) {
            requestProcess.outcomeTooLarge = true
            requestProcess.outcomeBody = ""
          } else requestProcess.outcomeBody += data
        }
        if (requestProcess.requestGeneration !== root.activeRequestGeneration
            || root.ownerDestroyed) return
        root.appendChunk(data)
      }
    }

    onExited: function(exitCode, exitStatus) {
      // A transport cooldown belongs to the completed physical request,
      // including a superseded UI intent. Record it before releasing its slot.
      if (exitCode !== 0 && !root.ownerDestroyed && !requestProcess.outcomeTooLarge)
        TransportOutcome.record(root.transportState, root.transportUrl,
          TransportOutcome.decode(exitCode, requestProcess.outcomeBody), Date.now())
      if (root.ownerDestroyed) return
      root.requestInFlight = false
      if (requestProcess.requestGeneration !== root.activeRequestGeneration) {
        root.startPendingRequest()
        return
      }
      var targetLeague = root.requestLeagueId
      var outcome = TransportOutcome.decode(exitCode, root.pendingResponseBody)
      var result = exitCode !== 0 || root.responseTooLarge ? null
        : root.parseBody(root.pendingResponseBody.trim(), targetLeague)
      if (!result) {
        root.loading = false
        root.errorCode = root.responseTooLarge ? "invalid-data" : exitCode !== 0 ? outcome.code : "invalid-data"
        root.errorSummary = exitCode !== 0 ? TransportOutcome.message(root.errorCode) : root.userSafeError(root.errorCode)
        root.stale = root.hasData
        root.partialErrorCount = 0
      } else {
        root.applyResult(result, targetLeague)
      }
    }
  }
}
