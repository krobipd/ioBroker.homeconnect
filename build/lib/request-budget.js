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
var request_budget_exports = {};
__export(request_budget_exports, {
  RequestBudget: () => RequestBudget,
  heldPlacesOf: () => heldPlacesOf
});
module.exports = __toCommonJS(request_budget_exports);
var import_api_limits = require("./api-limits");
var import_pure_helpers = require("./pure-helpers");
function windowId(name, key) {
  return `${name}\0${key}`;
}
function spanOf(key) {
  return key === "concurrent" ? 0 : Number.parseFloat(key) * 1e3;
}
function countsFrom(place) {
  var _a;
  return (_a = place.answeredAt) != null ? _a : place.sentAt;
}
function windowsOf(counterpart) {
  const strictest = /* @__PURE__ */ new Map();
  for (const limit of counterpart.limits) {
    const key = (0, import_api_limits.limitKey)(limit);
    const known = strictest.get(key);
    if (known === void 0 || limit.max < known.max) {
      strictest.set(key, limit);
    }
  }
  return [...strictest].map(([key, limit]) => ({ key, limit }));
}
function laneOf(call, limit, match) {
  var _a, _b, _c;
  if (limit.per === "host") {
    return call.host;
  }
  if (limit.per === "device") {
    const texts = [
      ["pathPattern", call.path.split("?")[0]],
      ["bodyPattern", (_a = call.body) == null ? void 0 : _a.slice(0, 1024)]
    ];
    for (const [key, text] of texts) {
      const pattern = match[key];
      const device = pattern !== void 0 && text !== void 0 ? (_c = (_b = new RegExp(String(pattern)).exec(text)) == null ? void 0 : _b.groups) == null ? void 0 : _c.device : void 0;
      if (device !== void 0) {
        return `device ${device}`;
      }
    }
    return "device unknown";
  }
  return "account";
}
function holds(place, id, key, lane, now, seriesEnd) {
  var _a;
  if (place.lanes.get(id) !== lane) {
    return false;
  }
  if (key === "concurrent") {
    return !place.closed;
  }
  if (place.open) {
    return true;
  }
  if ((0, import_api_limits.countsErrors)(key) && !place.failed) {
    return false;
  }
  if ((0, import_api_limits.countsSeries)(key) && ((_a = place.answerOrder) != null ? _a : 0) <= seriesEnd) {
    return false;
  }
  return countsFrom(place) + spanOf(key) > now;
}
class RequestBudget {
  places = [];
  table;
  /** The answers so far — the order a window of a series counts in. */
  answers = 0;
  /** Per window of a series and lane (`<window id>\u0001<lane>`), the order of its latest answer without an error. */
  seriesEnds = /* @__PURE__ */ new Map();
  /**
   * @param table the counterparts, read whenever a place is judged — the declaration as the process loaded it
   */
  constructor(table) {
    this.table = table;
  }
  /**
   * Hand out a place now; it holds until the request is over.
   *
   * @param now the current time (epoch ms)
   * @param call the request about to go out
   * @returns its place
   */
  take(now, call) {
    const place = { sentAt: now, failed: false, open: true, closed: false, lanes: this.lanesOf(call) };
    this.places.push(place);
    return place;
  }
  /**
   * What a call counts in — two calls of the same sort wait alike ({@link waitMs} depends on nothing else).
   *
   * @param call the call
   * @returns the windows and lanes it counts in, as one text
   */
  sortOf(call) {
    return [...this.lanesOf(call)].map(([id, lane]) => `${id}${lane}`).sort().join("");
  }
  /**
   * The strictest window of `seconds` among the counterparts a call fits.
   *
   * @param call the call
   * @param seconds the window's length
   * @returns the window, or undefined when none of its counterparts declares one that long
   */
  strictestWindow(call, seconds) {
    return this.strictestWhere(call, (key) => key === String(seconds));
  }
  /**
   * The strictest window of the calls answered with an error among the counterparts a call fits.
   *
   * @param call the call
   * @returns the window, or undefined when none of its counterparts declares one
   */
  errorWindow(call) {
    return this.strictestWhere(call, import_api_limits.countsErrors);
  }
  /**
   * The request of a place just went out — taken right after the transport call, in the same synchronous step.
   *
   * @param place the place
   * @param now the current time (epoch ms)
   */
  sent(place, now) {
    if (place.open) {
      place.sentAt = now;
    }
  }
  /**
   * Home Connect answered the request of a place (the headers arrived): from now it frees a window's length after this
   * answer. A second answer changes nothing, and neither does a status of 0 — the transport stamps its own failure
   * with a time too, but no answer came: such a request frees a window's length after its send and neither counts in
   * nor ends a series of errors.
   *
   * @param place the place
   * @param answeredAt when Home Connect answered (epoch ms)
   * @param status the answer's HTTP status (0 = none came)
   * @returns whether the answer ended a series that held errors — their places are free at once
   */
  answer(place, answeredAt, status) {
    var _a;
    if (!place.open || status <= 0) {
      return false;
    }
    place.open = false;
    place.answeredAt = answeredAt;
    place.failed = status >= 400;
    const order = ++this.answers;
    place.answerOrder = order;
    let freed = false;
    if (!place.failed) {
      for (const [id, lane] of place.lanes) {
        if (!(0, import_api_limits.countsSeries)(id.slice(id.indexOf("\0") + 1))) {
          continue;
        }
        const slot = `${id}${lane}`;
        const before = (_a = this.seriesEnds.get(slot)) != null ? _a : -1;
        freed || (freed = this.places.some((p) => {
          var _a2;
          return p.failed && p.lanes.get(id) === lane && ((_a2 = p.answerOrder) != null ? _a2 : 0) > before;
        }));
        this.seriesEnds.set(slot, order);
      }
    }
    return freed;
  }
  /**
   * The request of a place ended — its body read, aborted or failed. Without an answer it frees a window's length after
   * its send.
   *
   * @param place the place
   */
  close(place) {
    place.open = false;
    place.closed = true;
  }
  /**
   * The request of a place is over in one step (a REST request: the transport read its body): with an answer it frees a
   * window's length after it, without one a window's length after its send. A second settle changes nothing.
   *
   * @param place the place
   * @param answeredAt when Home Connect answered (epoch ms), undefined when no answer came
   * @param status the answer's HTTP status (0 = none)
   * @returns whether the answer ended a series that held errors ({@link answer})
   */
  settle(place, answeredAt, status) {
    const freed = answeredAt !== void 0 && this.answer(place, answeredAt, status);
    this.close(place);
    return freed;
  }
  /**
   * Give back a place whose request never went out (the adapter paused or stopped after the hand-out).
   *
   * @param place the place
   */
  drop(place) {
    if (place.open) {
      this.places = this.places.filter((p) => p !== place);
    }
  }
  /**
   * How long the next request of this kind waits: the gap after the previous request in the shortest window — counted
   * from its answer, else from its send — and in every window of every counterpart it fits until fewer than `max`
   * places hold. The gap is the shortest window divided by its strictest limit (10 per second: 100 ms), for the
   * counterparts that declare that window.
   *
   * @param now the current time (epoch ms)
   * @param call the request that waits
   * @returns the wait and the window it comes from
   */
  waitMs(now, call) {
    const table = this.table();
    this.forget(now, table);
    let wait = { ms: 0 };
    const raise = (ms, window) => {
      if (wait.ms !== void 0 && (ms === void 0 || ms > wait.ms)) {
        wait = { ms, window };
      }
    };
    const timed = table.flatMap((c) => windowsOf(c).filter((w) => w.key !== "concurrent" && !(0, import_api_limits.countsErrors)(w.key)));
    const shortest = Math.min(...timed.map((w) => spanOf(w.key)));
    for (const counterpart of table) {
      if (!(0, import_api_limits.fits)(call, counterpart.match)) {
        continue;
      }
      for (const { key, limit } of windowsOf(counterpart)) {
        const id = windowId(counterpart.name, key);
        const lane = laneOf(call, limit, counterpart.match);
        const window = { name: counterpart.name, key, max: limit.max, seconds: limit.seconds };
        if (key !== "concurrent" && !(0, import_api_limits.countsErrors)(key) && spanOf(key) === shortest) {
          const previous = this.lastIn(id, lane);
          if (previous) {
            raise(Math.max(0, countsFrom(previous) + Math.ceil(shortest / limit.max) - now), window);
          }
        }
        const holding = this.places.filter((p) => this.holds(p, id, key, lane, now));
        if (holding.length < limit.max) {
          continue;
        }
        if (key === "concurrent" || (0, import_api_limits.countsSeries)(key) && holding.some((p) => p.open)) {
          raise(void 0, window);
          continue;
        }
        const frees = holding.filter((p) => !p.open).map((p) => countsFrom(p) + spanOf(key)).sort((a, b) => a - b);
        const needed = holding.length - limit.max + 1;
        raise(frees.length < needed ? void 0 : frees[needed - 1] - now, window);
      }
    }
    return wait;
  }
  /**
   * The places that hold in a window of the account lane right now.
   *
   * @param now the current time (epoch ms)
   * @param name the counterpart's name
   * @param key the window's key
   * @returns the number of places
   */
  held(now, name, key) {
    const id = windowId(name, key);
    return this.places.filter((p) => this.holds(p, id, key, "account", now)).length;
  }
  /**
   * For each window of time and each lane the times its places count from — a request still on its way counts from
   * now, the moment of the hand-over: what the next process takes over. The adapter hands over again whenever a
   * request ends after the stop, so a late answer reaches the next process with its own time. A window of errors takes
   * only the answered errors: a request whose answer never reached the adapter is no error the fleet judge counts —
   * it stamps only the answers that came —, and one the stop still saw answered is handed over again with its answer.
   *
   * @param now the current time (epoch ms)
   * @returns the places per counterpart, window and lane, oldest first
   */
  heldPlaces(now) {
    var _a, _b, _c, _d;
    const kept = {};
    for (const counterpart of this.table()) {
      for (const { key } of windowsOf(counterpart)) {
        if (key === "concurrent") {
          continue;
        }
        const id = windowId(counterpart.name, key);
        for (const place of this.places) {
          const lane = place.lanes.get(id);
          if (lane === void 0 || !this.holds(place, id, key, lane, now) || place.open && (0, import_api_limits.countsErrors)(key)) {
            continue;
          }
          const byKey = (_b = kept[_a = counterpart.name]) != null ? _b : kept[_a] = {};
          ((_c = byKey[key]) != null ? _c : byKey[key] = {})[lane] = [...(_d = byKey[key][lane]) != null ? _d : [], place.open ? now : countsFrom(place)];
        }
      }
    }
    for (const byKey of Object.values(kept)) {
      for (const byLane of Object.values(byKey)) {
        for (const lane of Object.keys(byLane)) {
          byLane[lane].sort((a, b) => a - b);
        }
      }
    }
    return kept;
  }
  /**
   * Take over the places a previous process left — each counts in its window from its time, like an answered request;
   * one in a window of errors as one answered with an error, and in a window of a series as answered before every
   * answer of this process: the series goes on until an answer without an error. The single list of an earlier version counts as places of
   * `earlierCall` (a REST read) in every window of time it fits.
   *
   * @param kept what the file held
   * @param now the current time (epoch ms)
   * @param earlierCall the kind of request the single list of an earlier version stands for
   */
  restore(kept, now, earlierCall) {
    var _a, _b;
    const restored = [];
    const add = (id, key, lane, t) => {
      if (now - t < spanOf(key)) {
        restored.push({
          sentAt: t,
          answeredAt: t,
          failed: (0, import_api_limits.countsErrors)(key),
          answerOrder: 0,
          open: false,
          closed: true,
          lanes: /* @__PURE__ */ new Map([[id, lane]])
        });
      }
    };
    for (const counterpart of this.table()) {
      for (const { key, limit } of windowsOf(counterpart)) {
        if (key === "concurrent") {
          continue;
        }
        const id = windowId(counterpart.name, key);
        for (const [lane, times] of Object.entries((_b = (_a = kept.windows[counterpart.name]) == null ? void 0 : _a[key]) != null ? _b : {})) {
          times.forEach((t) => add(id, key, lane, t));
        }
        if (!(0, import_api_limits.countsErrors)(key) && (0, import_api_limits.fits)(earlierCall, counterpart.match)) {
          kept.earlier.forEach((t) => add(id, key, laneOf(earlierCall, limit, counterpart.match), t));
        }
      }
    }
    restored.sort((a, b) => a.sentAt - b.sentAt);
    this.places = [...restored, ...this.places];
  }
  /**
   * Whether a place holds in a window of one lane right now — in a window of a series only after the lane's latest
   * answer without an error.
   *
   * @param place the place
   * @param id the window's id
   * @param key the window's key
   * @param lane the lane
   * @param now the current time (epoch ms)
   * @returns whether it holds
   */
  holds(place, id, key, lane, now) {
    var _a;
    return holds(place, id, key, lane, now, (_a = this.seriesEnds.get(`${id}${lane}`)) != null ? _a : -1);
  }
  /**
   * The strictest window among the counterparts a call fits whose key passes a test.
   *
   * @param call the call
   * @param test which keys count
   * @returns the window, or undefined when none passes
   */
  strictestWhere(call, test) {
    let strictest;
    for (const counterpart of this.table()) {
      if (!(0, import_api_limits.fits)(call, counterpart.match)) {
        continue;
      }
      for (const { key, limit } of windowsOf(counterpart)) {
        if (test(key) && (strictest === void 0 || limit.max < strictest.max)) {
          strictest = { name: counterpart.name, key, max: limit.max, seconds: limit.seconds };
        }
      }
    }
    return strictest;
  }
  /**
   * The window and lane of each window a call counts in.
   *
   * @param call the call
   * @returns window id → lane
   */
  lanesOf(call) {
    const lanes = /* @__PURE__ */ new Map();
    for (const counterpart of this.table()) {
      if (!(0, import_api_limits.fits)(call, counterpart.match)) {
        continue;
      }
      for (const { key, limit } of windowsOf(counterpart)) {
        lanes.set(windowId(counterpart.name, key), laneOf(call, limit, counterpart.match));
      }
    }
    return lanes;
  }
  /**
   * The newest place of a window's lane — the one the gap counts from.
   *
   * @param id the window's id
   * @param lane the lane
   * @returns the place, if one counts there
   */
  lastIn(id, lane) {
    for (let k = this.places.length - 1; k >= 0; k--) {
      if (this.places[k].lanes.get(id) === lane) {
        return this.places[k];
      }
    }
    return void 0;
  }
  /**
   * Forget the places that count nowhere any more: over, and older than the longest window.
   *
   * @param now the current time (epoch ms)
   * @param table the counterparts
   */
  forget(now, table) {
    const longest = Math.max(0, ...table.flatMap((c) => windowsOf(c).map((w) => spanOf(w.key))));
    this.places = this.places.filter((p) => p.open || !p.closed || countsFrom(p) + longest > now);
  }
}
function timesOf(list, now) {
  return Array.isArray(list) ? list.filter((t) => typeof t === "number" && Number.isFinite(t) && t <= now).sort((a, b) => a - b) : [];
}
function heldPlacesOf(data, now) {
  var _a, _b, _c;
  const record = (0, import_pure_helpers.isRecord)(data) ? data : {};
  const windows = {};
  for (const [name, byKey] of Object.entries((0, import_pure_helpers.isRecord)(record.windows) ? record.windows : {})) {
    for (const [key, byLane] of Object.entries((0, import_pure_helpers.isRecord)(byKey) ? byKey : {})) {
      for (const [lane, list] of Object.entries((0, import_pure_helpers.isRecord)(byLane) ? byLane : {})) {
        const times = timesOf(list, now);
        if (times.length > 0) {
          ((_c = (_b = (_a = windows[name]) != null ? _a : windows[name] = {})[key]) != null ? _c : _b[key] = {})[lane] = times;
        }
      }
    }
  }
  const earlier = timesOf(Array.isArray(record.heldFrom) ? record.heldFrom : record.sentAt, now);
  return { windows, earlier };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  RequestBudget,
  heldPlacesOf
});
//# sourceMappingURL=request-budget.js.map
