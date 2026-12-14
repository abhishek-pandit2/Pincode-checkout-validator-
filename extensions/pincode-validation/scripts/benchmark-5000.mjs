import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getFunctionInfo,
  runFunction,
} from "@shopify/shopify-function-test-helpers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const functionDir = path.resolve(__dirname, "..");

const ROW_COUNT = 5500;
const zones = ["Delhi NCR", "Mumbai Metro", "Bengaluru Metro", "North", "South", "East", "West"];
const map = {};

for (let i = 0; i < ROW_COUNT; i++) {
  const pincode = String(100000 + i);
  const serviceable = i % 5 !== 0; // 80% serviceable, 20% non-serviceable
  map[pincode] = {
    s: serviceable,
    z: zones[i % zones.length],
    e: serviceable ? (i % 5) + 2 : 0,
  };
}

const metafieldJson = JSON.stringify(map);
console.log(`Generated ${ROW_COUNT} pincodes (${(Buffer.byteLength(metafieldJson, "utf8") / 1024).toFixed(2)} KB)`);

const functionInfo = await getFunctionInfo(functionDir);
const { schemaPath, functionRunnerPath, wasmPath, targeting } = functionInfo;
const target = "cart.validations.generate.run";
const targetInputQueryPath = targeting[target].inputQueryPath;

async function runCase(label, zip) {
  const fixture = {
    export: "cart-validations-generate-run",
    target,
    input: {
      cart: {
        deliveryGroups: [
          {
            deliveryAddress: {
              zip,
              countryCode: "IN",
            },
          },
        ],
      },
      shop: {
        metafield: {
          value: metafieldJson,
        },
      },
    },
  };

  const res = await runFunction(
    fixture,
    functionRunnerPath,
    wasmPath,
    targetInputQueryPath,
    schemaPath
  );

  console.log(`\nCase: ${label} (zip=${zip})`);
  console.log("  Error:", res.error);
  console.log("  Instructions:", res.result?.instructions ?? "N/A");
  console.log("  Memory (KB):", res.result?.memory_usage ?? "N/A");
  console.log("  Output:", JSON.stringify(res.result?.output));
}

await runCase("Serviceable pincode (last row)", "105499");
await runCase("Non-serviceable pincode (row 5000)", "105000");
await runCase("Unlisted pincode", "999999");
