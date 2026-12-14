// @ts-check

/**
 * @typedef {import("../generated/api").CartValidationsGenerateRunInput} CartValidationsGenerateRunInput
 * @typedef {import("../generated/api").CartValidationsGenerateRunResult} CartValidationsGenerateRunResult
 */

const INDIA_COUNTRY_CODE = "IN";
const SIX_DIGIT_PINCODE_RE = /^\d{6}$/;

/**
 * Normalizes a postal code by trimming whitespace and validating 6 digits.
 * @param {string | null | undefined} rawZip
 * @returns {string | null}
 */
function normalizePincode(rawZip) {
  if (typeof rawZip !== "string") return null;
  const trimmed = rawZip.trim();
  return SIX_DIGIT_PINCODE_RE.test(trimmed) ? trimmed : null;
}

/**
 * Builds a prefix Map (`"110" -> "001:0,2|002:0,2"`) from the shop metafield JSON.
 * Grouping by 3-digit prefix keeps the Map under ~900 keys even for 5,000+ rows.
 *
 * @param {string | null | undefined} rawValue
 * @returns {Map<string, string> | null}
 */
function buildPrefixMap(rawValue) {
  if (!rawValue || typeof rawValue !== "string") return null;
  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== "object" || !parsed.p || typeof parsed.p !== "object") {
      return null;
    }
    return new Map(Object.entries(parsed.p));
  } catch {
    return null;
  }
}

/**
 * Checks whether a 6-digit pincode exists in the prefix bucket string.
 * @param {Map<string, string>} prefixMap
 * @param {string} pincode
 * @returns {boolean}
 */
function isPincodeServiceable(prefixMap, pincode) {
  const prefix = pincode.slice(0, 3);
  const suffix = pincode.slice(3);
  const bucket = prefixMap.get(prefix);
  if (!bucket) return false;

  // Each entry in bucket is `XXX:zoneIdx,etaDays` separated by `|`
  return (
    bucket.startsWith(`${suffix}:`) ||
    bucket.includes(`|${suffix}:`)
  );
}

/**
 * @param {CartValidationsGenerateRunInput} input
 * @returns {CartValidationsGenerateRunResult}
 */
export function cartValidationsGenerateRun(input) {
  const deliveryGroups = input?.cart?.deliveryGroups ?? [];
  if (deliveryGroups.length === 0) {
    return { operations: [{ validationAdd: { errors: [] } }] };
  }

  const prefixMap = buildPrefixMap(input?.shop?.metafield?.value);
  if (!prefixMap || prefixMap.size === 0) {
    // Empty or unconfigured metafield: fail-open so checkout is not broken.
    return { operations: [{ validationAdd: { errors: [] } }] };
  }

  /** @type {Array<{ message: string, target: string }>} */
  const errors = [];

  for (const group of deliveryGroups) {
    const address = group?.deliveryAddress;
    if (!address) continue;

    // Skip pincode check for non-India shipping addresses.
    if (address.countryCode && address.countryCode !== INDIA_COUNTRY_CODE) {
      continue;
    }

    const rawZip = address.zip;
    if (!rawZip || typeof rawZip !== "string" || rawZip.trim() === "") {
      continue;
    }

    const pincode = normalizePincode(rawZip);
    if (!pincode) {
      errors.push({
        message: "Please enter a valid 6-digit Indian delivery pincode.",
        target: "$.cart",
      });
      break;
    }

    if (!isPincodeServiceable(prefixMap, pincode)) {
      errors.push({
        message: `Sorry, we do not deliver to pincode ${pincode}.`,
        target: "$.cart",
      });
      break;
    }
  }

  return {
    operations: [
      {
        validationAdd: {
          errors,
        },
      },
    ],
  };
}
