// The checks around fetch-forge.mjs that keep a success message honest.
import fs from "node:fs";
import path from "node:path";

const FLAGS = ["--if-local", "--wasm-only", "--pin", "--verify-attestation"];

/** Why these arguments cannot do what they say, or null. */
export function argsProblem(args, version) {
  const unknown = args.find((a) => !FLAGS.includes(a));
  if (unknown) return `unknown argument ${unknown} (known: ${FLAGS.join(" ")})`;
  if (args.includes("--verify-attestation") && (version === "local" || args.includes("--pin") || args.includes("--if-local"))) {
    return "--verify-attestation needs a released forge.version (not `local`) and is not used with --pin or --if-local";
  }
  if (args.includes("--pin") && version === "local") return "--pin needs a release tag in forge.version, not `local`";
  return null;
}

// The release vendor/ holds. Written only after every package of it is in place.
const stamp = (vendor) => path.join(vendor, ".forge-version");

export function clearStamp(vendor) {
  fs.rmSync(stamp(vendor), { force: true });
}

export function writeStamp(vendor, version) {
  fs.writeFileSync(stamp(vendor), `${version}\n`);
}

/** Why vendor/ is not the release `version`, or null. */
export function stampProblem(vendor, version) {
  let held = null;
  try {
    held = fs.readFileSync(stamp(vendor), "utf8").trim();
  } catch {
    /* nothing was fetched completely */
  }
  if (held === version) return null;
  return `vendor/ holds ${held ?? "no complete release"} but forge.version is ${version}: run \`pnpm forge:fetch\``;
}
