#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

/**
 * Builds the GraphQL variables JSON for the metafieldsSet mutation.
 *
 * Usage:
 *   node scripts/build-graphql-variables.mjs <shop-gid> [json-path] [output-path]
 * Example:
 *   node scripts/build-graphql-variables.mjs gid://shopify/Shop/123456789
 */

const shopId = process.argv[2];
const inputJsonPath = process.argv[3] || "data/pincodes.json";
const outputPath = process.argv[4] || "data/metafields-set-variables.json";

if (!shopId || !shopId.startsWith("gid://shopify/Shop/")) {
  console.error(
    "Usage: node scripts/build-graphql-variables.mjs gid://shopify/Shop/<ID> [input.json] [output.json]"
  );
  process.exit(1);
}

const rawJson = fs.readFileSync(path.resolve(inputJsonPath), "utf8").trim();
// Validate JSON before wrapping
JSON.parse(rawJson);

const variables = {
  metafields: [
    {
      ownerId: shopId,
      namespace: "pincode_validator",
      key: "serviceability",
      type: "json",
      value: rawJson,
    },
  ],
};

fs.writeFileSync(
  path.resolve(outputPath),
  JSON.stringify(variables, null, 2),
  "utf8"
);
console.log(`Generated GraphQL variables -> ${outputPath}`);
