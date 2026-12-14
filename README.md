# Pincode Checkout Validator (Shopify Functions + Checkout UI Extension)

Extension-only Shopify app (no backend, no proxy) that:
1. **Blocks checkout** via a Cart & Checkout Validation Function (`pincode-validation`) when an Indian delivery pincode is not serviceable or invalid.
2. **Displays delivery ETA & zone** via a Checkout UI Extension (`pincode-eta-banner`) near the shipping address section:
   - Serviceable: `Delivery in X days (Zone)`
   - Non-serviceable: `Sorry, we do not deliver to this pincode`

---

## Data Flow (Google Sheet → Checkout)

```
Google Sheet (pincode, serviceable, zone, eta_days)
   │  File → Download → Comma Separated Values (.csv)
   ▼
scripts/csv-to-metafield-json.mjs
   │  Normalizes 6-digit pincodes, filters serviceable ("Y") rows,
   │  and builds a compact 3-digit prefix map JSON:
   │  { "z": ["Delhi NCR", ...], "p": { "110": "001:0,2|002:0,2" } }
   ▼
Shopify Admin GraphQL (metafieldsSet)
   │  Stores JSON in Shop Metafield:
   │  namespace: "pincode_validator", key: "serviceability", type: "json"
   ▼
┌─────────────────────────────────┬────────────────────────────────────┐
│ Cart Validation Function (WASM) │ Checkout UI Extension (Preact)     │
│ - Reads shop.metafield.value    │ - Reads shopify.appMetafields      │
│ - Builds prefix Map (O(1))      │ - Reads shopify.shippingAddress    │
│ - Blocks non-serviceable/invalid│ - Shows ETA + zone or error banner │
└─────────────────────────────────┴────────────────────────────────────┘
```

---

## Update Sheet, Export, Re-upload Steps

1. **Update Google Sheet**: Edit rows in your Google Sheet (`pincode`, `serviceable` (`Y`/`N`), `zone`, `eta_days`).
2. **Export CSV**: In Google Sheets, click **File → Download → Comma Separated Values (.csv)** and save as `data/pincodes.csv`.
3. **Convert CSV to Metafield JSON**:
   ```bash
   node scripts/csv-to-metafield-json.mjs data/pincodes.csv data/pincodes.json
   ```
4. **Generate GraphQL Variables** (replace `<SHOP_ID>` with your dev store's Shop ID):
   ```bash
   node scripts/build-graphql-variables.mjs gid://shopify/Shop/<SHOP_ID> data/pincodes.json data/metafields-set-variables.json
   ```
5. **Upload via Shopify GraphiQL** (or `shopify app dev` → press `g` to open GraphiQL):
   - First query your Shop ID if needed:
     ```graphql
     query { shop { id name } }
     ```
   - Run the mutation in `scripts/metafields-set.graphql` with the contents of `data/metafields-set-variables.json`.

---

## Running & Testing on Your Development Store

1. **Run unit/integration tests** (7 test cases):
   ```bash
   cd extensions/pincode-validation && pnpm exec vitest run
   ```
2. **Start dev server** (select your **personal** Partner account & **development store**):
   ```bash
   shopify app dev
   ```
3. **Upload metafield**: Press `g` in the `shopify app dev` terminal to open GraphiQL and run `metafieldsSet`.
4. **Enable Validation Rule**: In your Dev Store Admin → **Settings → Checkout → Checkout rules**, add the **pincode-validation** rule and activate it.
5. **Add UI Extension**: In **Settings → Checkout → Customize**, add the **pincode-eta-banner** block to the Delivery section and save.

---

## Performance Benchmark (5,500 Rows)

Tested against the compiled WASM (`dist/function.wasm`) using `shopify app function run`:

- **Dataset**: 5,500 rows (4,400 serviceable, 1,100 non-serviceable)
- **Metafield JSON size**: `34.51 KB`
- **Instructions executed**: `2,385,816` (Shopify Function limit: `11,000,000` — **~21.7% of limit**)
- **Memory usage**: `1,408 KB`
