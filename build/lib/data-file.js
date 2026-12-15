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
var data_file_exports = {};
__export(data_file_exports, {
  listDataFiles: () => listDataFiles,
  readDataFile: () => readDataFile,
  removeDataFile: () => removeDataFile,
  setAsideDataFile: () => setAsideDataFile,
  writeDataFile: () => writeDataFile
});
module.exports = __toCommonJS(data_file_exports);
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
var import_err_text = require("./err-text");
function isMissing(err) {
  return err.code === "ENOENT";
}
function readDataFile(dir, file) {
  let raw;
  try {
    raw = (0, import_node_fs.readFileSync)((0, import_node_path.join)(dir, file), "utf8");
  } catch (err) {
    return isMissing(err) ? {} : { error: (0, import_err_text.errText)(err) };
  }
  try {
    return { value: JSON.parse(raw) };
  } catch (err) {
    return { error: `no JSON: ${(0, import_err_text.errText)(err)}` };
  }
}
function writeDataFile(dir, file, value) {
  (0, import_node_fs.mkdirSync)(dir, { recursive: true });
  const target = (0, import_node_path.join)(dir, file);
  const temp = `${target}.tmp`;
  (0, import_node_fs.writeFileSync)(temp, `${JSON.stringify(value, null, 2)}
`, { encoding: "utf8", mode: 384 });
  (0, import_node_fs.renameSync)(temp, target);
}
function setAsideDataFile(dir, file, aside) {
  try {
    (0, import_node_fs.renameSync)((0, import_node_path.join)(dir, file), (0, import_node_path.join)(dir, aside));
  } catch (err) {
    if (!isMissing(err)) {
      throw err;
    }
  }
}
function removeDataFile(dir, file) {
  try {
    (0, import_node_fs.unlinkSync)((0, import_node_path.join)(dir, file));
  } catch (err) {
    if (!isMissing(err)) {
      throw err;
    }
  }
}
function listDataFiles(dir) {
  try {
    return (0, import_node_fs.readdirSync)(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  } catch (err) {
    if (isMissing(err)) {
      return [];
    }
    throw err;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  listDataFiles,
  readDataFile,
  removeDataFile,
  setAsideDataFile,
  writeDataFile
});
//# sourceMappingURL=data-file.js.map
