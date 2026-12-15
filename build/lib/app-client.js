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
var app_client_exports = {};
__export(app_client_exports, {
  APP_CLIENT_ID: () => APP_CLIENT_ID,
  APP_REDIRECT_URI: () => APP_REDIRECT_URI,
  APP_SCOPES: () => APP_SCOPES,
  AUTHORIZE_PATH: () => AUTHORIZE_PATH,
  NOTHING_PASTED: () => NOTHING_PASTED,
  appAuthorizeUrl: () => appAuthorizeUrl,
  challengeOf: () => challengeOf,
  codeFrom: () => codeFrom,
  makeVerifier: () => makeVerifier
});
module.exports = __toCommonJS(app_client_exports);
var import_node_crypto = require("node:crypto");
const APP_CLIENT_ID = "9B75AC9EC512F36C84256AC47D813E2C1DD0D6520DF774B020E1E6E2EB29B1F3";
const APP_REDIRECT_URI = "https://qr.home-connect.com/authorize/prod/";
const APP_SCOPES = [
  "Control",
  "DeleteAppliance",
  "IdentifyAppliance",
  "Images",
  "Monitor",
  "ReadAccount",
  "ReadOrigApi",
  "Settings",
  "WriteAppliance",
  "WriteOrigApi"
];
const AUTHORIZE_PATH = "/security/oauth/authorize";
const HANDED_OVER = ["homeconnect://", "hcalexa://"];
const NOTHING_PASTED = "nothing was pasted \u2014 paste the address of the page the sign-in ended on";
function makeVerifier() {
  return (0, import_node_crypto.randomBytes)(64).toString("base64url");
}
function challengeOf(verifier) {
  return (0, import_node_crypto.createHash)("sha256").update(verifier, "ascii").digest("base64url");
}
function appAuthorizeUrl(baseUrl, verifier, state, nonce) {
  const query = new URLSearchParams({
    client_id: APP_CLIENT_ID,
    response_type: "code",
    redirect_uri: APP_REDIRECT_URI,
    scope: APP_SCOPES.join(" "),
    prompt: "login",
    state,
    nonce,
    code_challenge: challengeOf(verifier),
    code_challenge_method: "S256"
  });
  return `${baseUrl}${AUTHORIZE_PATH}?${query.toString()}`;
}
function handedOver(query) {
  for (const argument of query.split("&")) {
    const plainly = argument.replace(/-/g, "+").replace(/_/g, "/");
    const padded = plainly + "=".repeat((4 - plainly.length % 4) % 4);
    if (padded.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) {
      continue;
    }
    let plain;
    try {
      plain = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(padded, "base64"));
    } catch {
      continue;
    }
    if (HANDED_OVER.some((scheme) => plain.startsWith(scheme))) {
      return plain;
    }
  }
  return void 0;
}
function codeParameter(query) {
  const code = new URLSearchParams(query).get("code");
  return code ? code : void 0;
}
function rawQuery(address) {
  var _a;
  const at = address.indexOf("?");
  return at < 0 ? "" : (_a = address.slice(at + 1).split("#")[0]) != null ? _a : "";
}
function codeFrom(pasted) {
  if (typeof pasted !== "string" || pasted.trim().length === 0) {
    return { refused: NOTHING_PASTED };
  }
  const text = pasted.trim();
  const query = rawQuery(text);
  const plain = codeParameter(query);
  if (plain !== void 0) {
    return { code: plain, form: "parameter" };
  }
  const handed = handedOver(query);
  if (handed !== void 0) {
    const inside = codeParameter(rawQuery(handed));
    if (inside !== void 0) {
      return { code: inside, form: "handedOver" };
    }
  }
  const error = new URLSearchParams(query).get("error");
  if (error !== null) {
    return { refused: `the sign-in was refused: ${error}` };
  }
  if (text.includes("?") || text.includes("/")) {
    return { refused: "that address carries no code \u2014 paste the address of the page the sign-in ended on" };
  }
  return { code: text, form: "bare" };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  APP_CLIENT_ID,
  APP_REDIRECT_URI,
  APP_SCOPES,
  AUTHORIZE_PATH,
  NOTHING_PASTED,
  appAuthorizeUrl,
  challengeOf,
  codeFrom,
  makeVerifier
});
//# sourceMappingURL=app-client.js.map
