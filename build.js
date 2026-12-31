// Puts everything the app loads in `dist`. With `--watch`, does it again at each change.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { watch } from "node:fs";
import { cp, rm } from "node:fs/promises";
import { build, context } from "esbuild";

const target = "wasm32-unknown-unknown";
const cargo = spawn("cargo", ["build", "--release", "--locked", "--quiet", "--target", target], {
  // Its `rust-toolchain.toml` only counts from there.
  cwd: "decoder",
  stdio: "inherit",
});
const [code] = await once(cargo, "exit");
if (code !== 0) throw new Error("the decoder could not be built: is Rust installed?");

const logic = {
  entryPoints: ["src/main.ts", "src/measurer.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
};
const panel = {
  entryPoints: { panel: "src/panel/panel.ts", settings: "src/panel/settings.ts", style: "src/panel/style.css" },
  outdir: "dist/web",
  bundle: true,
  format: "esm",
  target: "es2023",
  loader: { ".woff2": "file", ".woff": "empty" },
  // The app gives pages its own copy of the SDK.
  alias: { "@bakingcore/sdk": "/sdk.js" },
  external: ["/sdk.js"],
};
const copy = async () => {
  await cp("web", "dist/web", { recursive: true });
  await cp(`decoder/target/${target}/release/decoder.wasm`, "dist/decoder.wasm");
};

await rm("dist", { recursive: true, force: true });
await Promise.all([logic, panel].map((options) => build(options)));
await copy();

if (process.argv.includes("--watch")) {
  for (const options of [logic, panel]) {
    await (await context({ ...options, logLevel: "info" })).watch();
  }
  watch("web", { recursive: true }, () => void copy().catch(console.error));
}
