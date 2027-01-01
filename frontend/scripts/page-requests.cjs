/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script that hooks into require() */
/* Prints every request that the example buttons of the laboratories send, as JSON.

Run from `frontend`: node scripts/page-requests.cjs > ../backend/tests/data/page_requests.json
The backend tests post each of them, so an example that the server refuses cannot go unnoticed. */
const fs = require("fs"), path = require("path"), Module = require("module"), ts = require("typescript");

const root = path.join(__dirname, ".."), labs = path.join(root, "components/labs"), found = [];
const compile = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
for (const ending of [".ts", ".tsx"]) require.extensions[ending] = compile;
for (const ending of [".css", ".png", ".jpg", ".webp", ".svg"]) require.extensions[ending] = (module) => { module.exports = {}; };

const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...rest) { return resolve.call(this, name.startsWith("@/") ? path.join(root, name.slice(2)) : name, ...rest); };
const load = Module._load;
/** The real module, with a form that only records what it was given. */
Module._load = function (name, ...rest) {
  const loaded = load.call(this, name, ...rest);
  if (name === "next/navigation") return { ...loaded, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace() {}, push() {} }), usePathname: () => "/" };
  return name === "@/components/lab" ? { ...loaded, Lab: (given) => { found.push(given); return null; } } : loaded;
};

const { createElement } = require("react"), { renderToString } = require("react-dom/server");
const requests = [];
for (const file of fs.readdirSync(labs).filter((name) => name.endsWith(".tsx")).sort()) {
  for (const [name, component] of Object.entries(require(path.join(labs, file)))) {
    if (!/^[A-Z]\w*Lab$/.test(name)) continue;
    found.length = 0;
    renderToString(createElement(component));
    for (const { path: route, defaults, presets = [], payload = (values) => values } of [...found]) {
      for (const preset of [{ name: "Start of the page", values: {} }, ...presets]) {
        const body = JSON.parse(JSON.stringify(payload({ ...defaults, ...preset.values }))), address = `/api/v1/${route.replace(/^\/?(api\/v1\/)?/, "")}`;
        // The first example is often the start of the page again.
        if (!requests.some((item) => item.path === address && JSON.stringify(item.body) === JSON.stringify(body))) requests.push({ page: file.replace(".tsx", ""), preset: preset.name, path: address, body });
      }
    }
  }
}
process.stdout.write(`${JSON.stringify(requests, null, 1)}\n`);
