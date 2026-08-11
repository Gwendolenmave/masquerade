import { lstatSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function escaped(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const privateMarkers = [
  ["/home/", "gwendolen"].join(""),
  ["C:\\Users\\", "Gwendolen"].join(""),
  ["delos", "for", "ame"].join("-"),
  ["masquerade", "private", "runtime"].join("-"),
  ["Gwen", "'s private salon"].join(""),
].map((value) => ({ value, pattern: new RegExp(escaped(value), "i") }));

const secretPatterns = [
  ["OpenAI-style key", /\bsk-[A-Za-z0-9_-]{16,}/g],
  ["Anthropic-style key", /\bsk-ant-[A-Za-z0-9_-]{16,}/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{30,}/g],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ["Telegram bot token", /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./g],
  ["bearer literal", /\bBearer\s+[A-Za-z0-9._-]{20,}/gi],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["key-named assignment", /\b[A-Za-z0-9_]*(?:api[_-]?key|secret|token|password|credential)\s*[:=]\s*["'][A-Za-z0-9+/=_.-]{16,}["']/gi],
];

function placeholder(value) {
  return /(?:EXAMPLE|PLACEHOLDER|DUMMY|FAKE|TEST|SECRET|REDACTED|YOUR[_-]?KEY)/i.test(value)
    || /<[^>]+>/.test(value);
}

const probe = ["sk", "A".repeat(20)].join("-");
if (!secretPatterns[0][1].test(probe)) throw new Error("scanner self-test failed");
secretPatterns[0][1].lastIndex = 0;
console.log("scanner self-test: ok");

const git = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
  cwd: process.cwd(),
  encoding: "utf8",
});
if (git.status !== 0) {
  console.error(git.stderr.trim() || "git ls-files failed");
  process.exit(1);
}

const files = git.stdout.split("\0").filter(Boolean).sort();
let readableFiles = 0;
let readableBytes = 0;
const findings = [];

for (const file of files) {
  const normalized = file.replaceAll("\\", "/");
  let info;
  try { info = lstatSync(file); } catch { findings.push(`${normalized}: cannot be read`); continue; }
  if (info.isSymbolicLink()) {
    findings.push(`${normalized}: committed symlink`);
    continue;
  }
  if (!info.isFile()) continue;
  readableFiles += 1;
  readableBytes += statSync(file).size;

  if (/^data\/sessions\/(?!\.gitkeep$)/.test(normalized)) findings.push(`${normalized}: runtime session path`);
  if (/(^|\/)(?:\.env(?:\..+)?|[^/]+\.(?:pem|p12|pfx|key))$/i.test(normalized) && !/\.env\.example$/i.test(normalized)) {
    findings.push(`${normalized}: credential-bearing filename`);
  }

  const bytes = readFileSync(file);
  if (bytes.includes(0)) continue;
  const text = bytes.toString("utf8");
  for (const marker of privateMarkers) {
    if (marker.pattern.test(text)) findings.push(`${normalized}: private marker ${marker.value}`);
  }
  for (const [label, pattern] of secretPatterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (!placeholder(match[0])) findings.push(`${normalized}: ${label}`);
    }
  }
}

console.log(`walk evidence: ${readableFiles} file(s), ${readableBytes} byte(s)`);
if (!readableFiles || !readableBytes) {
  fail("SCAN FAIL - refusing to judge an empty publication tree");
} else if (findings.length) {
  for (const finding of findings) console.error(`  ${finding}`);
  fail(`SCAN FAIL - ${findings.length} finding(s)`);
} else {
  console.log("publication paths: clean");
  console.log("private markers: clean");
  console.log("secret-like content: clean");
  console.log("SCAN PASS");
}
