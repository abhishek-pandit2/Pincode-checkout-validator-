z#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

/**
 * Converts a Google Sheets CSV export (pincode,serviceable,zone,eta_days)
 * into a compact prefix-grouped JSON for the Shopify Shop Metafield.
 *
 * Only serviceable ("Y") pincodes are stored; any missing or "N" pincode
 * is treated as non-serviceable. This keeps 5,000+ rows well under Shopify's
 * metafield size and Function instruction limits.
 *
 * Output format:
 * {
 *   "z": ["Delhi NCR", "Mumbai Metro"],
 *   "p": {
 *     "110": "001:0,2|002:0,2",
 *     "400": "001:1,2|002:1,3"
 *   }
 * }
 *
 * Usage:
 *   node scripts/csv-to-metafield-json.mjs [input.csv] [output.json]
 */

const inputPath = process.argv[2] || "data/sample-pincodes.csv";
const outputPath = process.argv[3] || "data/pincodes.json";

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizePincode(raw) {
  const trimmed = String(raw || "").trim();
  return /^\d{6}$/.test(trimmed) ? trimmed : null;
}

const rawCsv = fs.readFileSync(path.resolve(inputPath), "utf8");
const lines = rawCsv
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean);

if (lines.length < 2) {
  console.error("CSV must contain a header row and at least one data row.");
  process.exit(1);
}

const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
const pincodeIdx = header.indexOf("pincode");
const serviceableIdx = header.indexOf("serviceable");
const zoneIdx = header.indexOf("zone");
const etaIdx = header.indexOf("eta_days");

if (
  pincodeIdx === -1 ||
  serviceableIdx === -1 ||
  zoneIdx === -1 ||
  etaIdx === -1
) {
  console.error(
    "Missing required columns. Expected: pincode, serviceable, zone, eta_days"
  );
  process.exit(1);
}

const zones = [];
const zoneIndexMap = new Map();
const prefixBuckets = new Map();

let skipped = 0;
let serviceableCount = 0;
let nonServiceableCount = 0;

for (let i = 1; i < lines.length; i++) {
  const cols = parseCsvLine(lines[i]);
  const pincode = normalizePincode(cols[pincodeIdx]);
  if (!pincode) {
    skipped++;
    console.warn(`Line ${i + 1}: invalid pincode "${cols[pincodeIdx]}", skipped.`);
    continue;
  }

  const serviceableFlag = String(cols[serviceableIdx] || "")
    .trim()
    .toUpperCase();
  const isServiceable =
    serviceableFlag === "Y" || serviceableFlag === "YES" || serviceableFlag === "TRUE";

  if (!isServiceable) {
    nonServiceableCount++;
    continue;
  }

  const zone = String(cols[zoneIdx] || "").trim();
  let zoneIdxInList = zoneIndexMap.get(zone);
  if (zoneIdxInList === undefined) {
    zoneIdxInList = zones.length;
    zones.push(zone);
    zoneIndexMap.set(zone, zoneIdxInList);
  }

  const parsedEta = Number.parseInt(cols[etaIdx], 10);
  const etaDays = Number.isFinite(parsedEta) && parsedEta >= 0 ? parsedEta : 0;

  const prefix = pincode.slice(0, 3);
  const suffix = pincode.slice(3);
  const entry = `${suffix}:${zoneIdxInList},${etaDays}`;

  if (!prefixBuckets.has(prefix)) {
    prefixBuckets.set(prefix, []);
  }
  prefixBuckets.get(prefix).push(entry);
  serviceableCount++;
}

const p = {};
for (const [prefix, entries] of prefixBuckets.entries()) {
  p[prefix] = entries.join("|");
}

const jsonString = JSON.stringify({ z: zones, p });
fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
fs.writeFileSync(path.resolve(outputPath), jsonString, "utf8");

const byteSize = Buffer.byteLength(jsonString, "utf8");
console.log(`Converted ${serviceableCount + nonServiceableCount} rows -> ${outputPath}`);
console.log(
  `  Serviceable: ${serviceableCount}, Non-serviceable: ${nonServiceableCount}, Skipped: ${skipped}`
);
console.log(`  Prefix buckets: ${prefixBuckets.size}, Zones: ${zones.length}`);
console.log(`  JSON size: ${byteSize} bytes (${(byteSize / 1024).toFixed(2)} KB)`);
