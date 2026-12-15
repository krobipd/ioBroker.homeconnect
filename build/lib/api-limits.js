"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var api_limits_exports = {};
__export(api_limits_exports, {
  counterparts: () => counterparts,
  countsErrors: () => countsErrors,
  countsSeries: () => countsSeries,
  fits: () => fits,
  limitFor: () => limitFor,
  limitKey: () => limitKey
});
module.exports = __toCommonJS(api_limits_exports);
var import_api_limits = __toESM(require("../../src/lib/api-limits.json"));
function counterparts() {
  const table = import_api_limits.default;
  return table.counterparts;
}
function fits(call, match) {
  return Object.entries(match).every(([key, value]) => {
    if (value === void 0) {
      return true;
    }
    if (key === "hostPattern") {
      return new RegExp(String(value)).test(call.host);
    }
    if (key === "pathPattern") {
      return new RegExp(String(value)).test(call.path.split("?")[0]);
    }
    if (key === "bodyPattern") {
      return call.body !== void 0 && new RegExp(String(value)).test(call.body.slice(0, 1024));
    }
    return call[key] === value;
  });
}
function limitKey(limit) {
  if (limit.concurrent === true) {
    return "concurrent";
  }
  if (limit.errors === "successive") {
    return `${limit.seconds} successive errors`;
  }
  return limit.errors === true ? `${limit.seconds} errors` : String(limit.seconds);
}
function countsErrors(key) {
  return key.endsWith(" errors");
}
function countsSeries(key) {
  return key.endsWith(" successive errors");
}
function limitFor(call, seconds) {
  const allowed = counterparts().filter((c) => fits(call, c.match)).flatMap((c) => c.limits.filter((l) => l.seconds === seconds && l.concurrent !== true && !countsErrors(limitKey(l)))).map((l) => l.max);
  if (allowed.length === 0) {
    throw new Error(`src/lib/api-limits.json declares no limit for ${call.method} ${call.path} in ${seconds} s`);
  }
  return Math.min(...allowed);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  counterparts,
  countsErrors,
  countsSeries,
  fits,
  limitFor,
  limitKey
});
//# sourceMappingURL=api-limits.js.map
