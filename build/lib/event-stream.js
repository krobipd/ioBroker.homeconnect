"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var event_stream_exports = {};
__export(event_stream_exports, {
  EVENTS_PATH: () => EVENTS_PATH,
  EventStream: () => EventStream
});
module.exports = __toCommonJS(event_stream_exports);
var import_sse_parser = require("./sse-parser");
var import_err_text = require("./err-text");
var import_pure_helpers = require("./pure-helpers");
var import_http = require("./http");
const EVENTS_PATH = "/api/homeappliances/events";
const KEEPALIVE_TIMEOUT_MS = 13e4;
const RATE_LIMIT_FALLBACK_MS = 6e4;
const REFUSED_BODY_BYTES = 16 * 1024;
const REFUSED_BODY_TIMEOUT_MS = 5e3;
const RECONNECT_MIN_MS = 5e3;
const RECONNECT_MAX_MS = 5 * 6e4;
const STABLE_CONNECTION_MS = 6e4;
const CONNECT_TIMEOUT_MS = 3e4;
function awayStatus(status) {
  return status >= 500 || status === 404;
}
function refusedReason(status, refusal = {}, retryMs) {
  if (status === 429) {
    return (0, import_http.rateLimitText)(refusal.description, retryMs);
  }
  const said = [refusal.key, refusal.description].filter(Boolean).join(": ");
  const detail = said ? ` (${said})` : "";
  if (awayStatus(status)) {
    return `HTTP ${status}${detail}, a problem on the Home Connect side`;
  }
  if (status === 401 || status === 403) {
    return `HTTP ${status}${detail}, the login was rejected`;
  }
  return `HTTP ${status}${detail}`;
}
async function refusedKey(res) {
  try {
    const text = await (0, import_http.readBodyCapped)(res, REFUSED_BODY_BYTES);
    if (!text) {
      return {};
    }
    const body = JSON.parse(text);
    return (0, import_pure_helpers.isRecord)(body) ? { key: (0, import_http.errorKey)(body), description: (0, import_http.errorDescription)(body) } : {};
  } catch {
    return {};
  }
}
class EventStream {
  /**
   * @param deps adapter-provided transport, callbacks, log and managed timers
   */
  constructor(deps) {
    this.deps = deps;
  }
  deps;
  stopped = true;
  abort;
  keepAliveTimer;
  reconnectTimer;
  connectTimer;
  failures = 0;
  /** Whether the "connected" info line was already logged this session (reconnects stay on debug). */
  loggedConnected = false;
  /** Whether the current failing spell was already warned about (repeats → debug, recovery → info). */
  failureWarned = false;
  /** The reason of the last failed connect attempt, cleared once the stream is up (for the connection test). */
  lastFailure;
  /** Epoch-ms before which no reconnect may go out (a 429 on the stream). */
  rateLimitedUntil = 0;
  /** Epoch-ms of the last traffic on the open connection (every chunk re-arms the keep-alive watchdog). */
  lastTrafficAt;
  /** Set when the keep-alive watchdog aborted a silent connection: when the silence began. */
  quietSince;
  /** Current epoch-ms (injected clock in tests, Date.now otherwise). */
  now() {
    return this.deps.now ? this.deps.now() : Date.now();
  }
  /** The reason the last connect attempt failed, or undefined while the stream is up / never failed. */
  get lastError() {
    return this.lastFailure;
  }
  /** Open the stream and keep it open (reconnecting on drop) until {@link stop}. */
  start() {
    if (!this.stopped) {
      return;
    }
    this.stopped = false;
    this.failures = 0;
    this.loggedConnected = false;
    this.connect();
  }
  /** Stop the stream and cancel all pending timers (synchronous, for onUnload). */
  stop() {
    var _a;
    this.stopped = true;
    (_a = this.abort) == null ? void 0 : _a.abort();
    this.abort = void 0;
    this.clearKeepAlive();
    this.clearConnectTimer();
    if (this.reconnectTimer) {
      this.deps.clearTimer(this.reconnectTimer);
      this.reconnectTimer = void 0;
    }
  }
  /**
   * Connect right now instead of waiting out a pending backoff — for a fresh
   * token after a re-sign-in at runtime. Without a token every attempt counts
   * as a failure and the backoff grows (measured: 10, 20, 40, 80, 160, 300 s);
   * the token then arrived into a pending 300 s timer, and live updates stayed
   * off for up to five minutes although the stream could have connected at
   * once. Acts ONLY while a reconnect is pending: with a connection in flight
   * a second attempt would open a second event channel (the API caps them).
   */
  reconnectNow() {
    if (this.stopped || !this.reconnectTimer) {
      return;
    }
    this.deps.clearTimer(this.reconnectTimer);
    this.reconnectTimer = void 0;
    this.connect();
  }
  /** Run one connection attempt, then schedule a reconnect when it ends. */
  connect() {
    if (this.stopped) {
      return;
    }
    void this.streamOnce().then(
      () => this.scheduleReconnect(),
      () => this.scheduleReconnect()
    );
  }
  /** Wait out the backoff, then connect again. */
  scheduleReconnect() {
    if (this.stopped) {
      return;
    }
    const quietSince = this.quietSince;
    this.quietSince = void 0;
    this.deps.onConnected(false, quietSince);
    const delay = Math.max(
      Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** this.failures),
      this.rateLimitedUntil - this.now()
    );
    this.reconnectTimer = this.deps.setTimer(() => {
      this.reconnectTimer = void 0;
      this.connect();
    }, delay);
  }
  /** One connection: stream frames to the parser until it closes or errors. */
  async streamOnce() {
    var _a, _b;
    const place = this.deps.takeSlot ? await this.deps.takeSlot() : void 0;
    if (this.deps.takeSlot && !place) {
      return;
    }
    const token = this.stopped ? void 0 : this.deps.getAccessToken();
    if (!token) {
      place == null ? void 0 : place.ended();
      if (!this.stopped) {
        this.failures++;
      }
      return;
    }
    const abort = new AbortController();
    this.abort = abort;
    let connectedAt;
    let timedOut = false;
    this.connectTimer = this.deps.setTimer(() => {
      this.deps.log("debug", "event stream connect timed out.");
      timedOut = true;
      abort.abort();
    }, CONNECT_TIMEOUT_MS);
    try {
      const opening = fetch(new URL(EVENTS_PATH, this.deps.baseUrl), {
        headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" },
        signal: abort.signal
      });
      place == null ? void 0 : place.sent();
      const res = await opening;
      place == null ? void 0 : place.answered(res.status);
      this.clearConnectTimer();
      if (!res.ok) {
        const refusal = await this.readRefusedKey(res, abort);
        const retryMs = res.status === 429 ? (0, import_http.retryAfterMs)(res.headers.get("retry-after")) : void 0;
        this.noteConnectFailure(refusedReason(res.status, refusal, retryMs), awayStatus(res.status));
        if (res.status === 429) {
          const pause = retryMs != null ? retryMs : RATE_LIMIT_FALLBACK_MS;
          this.rateLimitedUntil = this.now() + pause;
          (_b = (_a = this.deps).onRateLimited) == null ? void 0 : _b.call(_a, pause);
        }
        if (res.status === 401 && this.deps.onUnauthorized) {
          await this.deps.onUnauthorized();
        }
        return;
      }
      if (!res.body) {
        this.noteConnectFailure(`HTTP ${res.status}, connected without a body`, true);
        return;
      }
      connectedAt = this.now();
      this.lastFailure = void 0;
      this.deps.onConnected(true);
      if (this.failureWarned) {
        this.deps.log("info", "Home Connect event stream connected again.");
        this.failureWarned = false;
      } else {
        this.deps.log(this.loggedConnected ? "debug" : "info", "Home Connect event stream connected.");
      }
      this.loggedConnected = true;
      await this.pump(res.body);
    } catch (e) {
      this.clearConnectTimer();
      if (!this.stopped) {
        if (connectedAt === void 0) {
          this.noteConnectFailure(timedOut ? `no answer within ${CONNECT_TIMEOUT_MS / 1e3} s` : (0, import_err_text.errText)(e), true);
        } else {
          this.deps.log("debug", `event stream ended: ${(0, import_err_text.errText)(e)}`);
        }
      }
    } finally {
      if (connectedAt !== void 0 && this.now() - connectedAt >= STABLE_CONNECTION_MS) {
        this.failures = 0;
      } else {
        this.failures++;
      }
      this.clearKeepAlive();
      this.clearConnectTimer();
      this.abort = void 0;
      place == null ? void 0 : place.ended();
    }
  }
  /**
   * Report a failed connect attempt. Home Connect being away (no answer, a transport error, a 5xx) is a state —
   * `info.connection` shows it — and stays on debug, its return too (the fleet rule "offline is a state, not a log
   * line"). A refusal the user can act on (login, quota) warns once per spell, and the next successful connect
   * announces the recovery.
   *
   * @param reason what went wrong ({@link refusedReason}, a transport error)
   * @param away whether Home Connect is just not there right now
   */
  noteConnectFailure(reason, away) {
    this.lastFailure = reason;
    const level = away || this.failureWarned ? "debug" : "warn";
    this.deps.log(level, `event stream connect failed: ${reason} \u2014 live updates are paused until it reconnects.`);
    this.failureWarned || (this.failureWarned = !away);
  }
  /**
   * The error key of a refused connect, read within {@link REFUSED_BODY_TIMEOUT_MS}
   * (a body that never ends is aborted), and the body released either way.
   *
   * @param res the refused response
   * @param abort the attempt's abort controller (aborting it ends the body read)
   * @returns the BSH error key and description, as far as they arrived in time
   */
  readRefusedKey(res, abort) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = this.deps.setTimer(() => {
        if (!settled) {
          settled = true;
          abort.abort();
          resolve({});
        }
      }, REFUSED_BODY_TIMEOUT_MS);
      void refusedKey(res).then(async (refusal) => {
        var _a;
        try {
          await ((_a = res.body) == null ? void 0 : _a.cancel());
        } catch {
        }
        if (!settled) {
          settled = true;
          this.deps.clearTimer(timer);
          resolve(refusal);
        }
      });
    });
  }
  /** Cancel the connect-phase watchdog. */
  clearConnectTimer() {
    if (this.connectTimer) {
      this.deps.clearTimer(this.connectTimer);
      this.connectTimer = void 0;
    }
  }
  /**
   * Read the response body to completion, decoding + parsing SSE frames and
   * dispatching every non-KEEP-ALIVE event; a stalled stream is aborted by the
   * keep-alive timer.
   *
   * @param body the fetch response body stream
   */
  async pump(body) {
    const parser = new import_sse_parser.SseParser();
    const decoder = new TextDecoder();
    const reader = body.getReader();
    this.armKeepAlive();
    for (; ; ) {
      const { value, done } = await reader.read();
      if (done) {
        return;
      }
      this.armKeepAlive();
      for (const ev of parser.push(decoder.decode(value, { stream: true }))) {
        if (ev.event !== "KEEP-ALIVE") {
          this.deps.onEvent(ev);
        }
      }
    }
  }
  /** (Re)start the keep-alive watchdog — abort the connection if it fires. */
  armKeepAlive() {
    this.clearKeepAlive();
    this.lastTrafficAt = this.now();
    this.keepAliveTimer = this.deps.setTimer(() => {
      var _a;
      this.deps.log("debug", "event stream keep-alive timed out \u2014 reconnecting.");
      this.quietSince = this.lastTrafficAt;
      (_a = this.abort) == null ? void 0 : _a.abort();
    }, KEEPALIVE_TIMEOUT_MS);
  }
  /** Cancel the keep-alive watchdog. */
  clearKeepAlive() {
    if (this.keepAliveTimer) {
      this.deps.clearTimer(this.keepAliveTimer);
      this.keepAliveTimer = void 0;
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EVENTS_PATH,
  EventStream
});
//# sourceMappingURL=event-stream.js.map
