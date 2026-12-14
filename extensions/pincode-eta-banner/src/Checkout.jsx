import "@shopify/ui-extensions/preact";
import { useShippingAddress } from "@shopify/ui-extensions/checkout/preact";
import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";

const INDIA_COUNTRY_CODE = "IN";
const SIX_DIGIT_PINCODE_RE = /^\d{6}$/;

const SHOP_METAFIELD_QUERY = `
  query PincodeServiceability {
    shop {
      metafield(namespace: "pincode_validator", key: "serviceability") {
        value
      }
    }
  }
`;

export default async () => {
  render(<Extension />, document.body);
};

/**
 * Parses the compact prefix-map JSON `{ z: string[], p: Record<string, string> }`
 * into `{ zones, prefixMap }` for O(1) prefix lookup.
 *
 * @param {string | undefined} rawValue
 */
function parsePincodeData(rawValue) {
  if (!rawValue || typeof rawValue !== "string") return null;
  try {
    const parsed = JSON.parse(rawValue);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.z) ||
      !parsed.p ||
      typeof parsed.p !== "object"
    ) {
      return null;
    }
    return {
      zones: parsed.z,
      prefixMap: new Map(Object.entries(parsed.p)),
    };
  } catch {
    return null;
  }
}

/**
 * Looks up a 6-digit pincode in the prefix map and returns `{ zone, etaDays }`
 * if serviceable, or `null` otherwise.
 *
 * @param {{ zones: string[], prefixMap: Map<string, string> }} data
 * @param {string} pincode
 */
function lookupPincode(data, pincode) {
  const prefix = pincode.slice(0, 3);
  const suffix = pincode.slice(3);
  const bucket = data.prefixMap.get(prefix);
  if (!bucket) return null;

  const entries = bucket.split("|");
  for (const entry of entries) {
    if (!entry.startsWith(`${suffix}:`)) continue;
    const [, rest] = entry.split(":");
    const [zoneIdxStr, etaStr] = rest.split(",");
    const zoneIdx = Number.parseInt(zoneIdxStr, 10);
    const etaDays = Number.parseInt(etaStr, 10);
    return {
      zone: data.zones[zoneIdx] ?? "",
      etaDays: Number.isFinite(etaDays) ? etaDays : 0,
    };
  }

  return null;
}

function Extension() {
  if (!shopify.shippingAddress) {
    return (
      <s-banner tone="warning">
        <s-text>
          Shipping address permission is not enabled. Enable Protected Customer
          Data (Address) for this app in your Shopify Dev Dashboard.
        </s-text>
      </s-banner>
    );
  }

  return <PincodeBanner />;
}

function PincodeBanner() {
  const shippingAddress = useShippingAddress();
  const appMetafields = shopify.appMetafields?.value ?? [];
  const [queriedValue, setQueriedValue] = useState(
    /** @type {string | undefined} */ (undefined)
  );
  const [queryError, setQueryError] = useState(
    /** @type {string | null} */ (null)
  );

  const appMetafieldValue = appMetafields.find(
    (entry) =>
      entry.target.type === "shop" &&
      entry.metafield.namespace === "pincode_validator" &&
      entry.metafield.key === "serviceability"
  )?.metafield?.value;

  useEffect(() => {
    if (typeof appMetafieldValue === "string") return;
    let cancelled = false;

    shopify
      .query(SHOP_METAFIELD_QUERY)
      .then((res) => {
        if (cancelled) return;
        const r = /** @type {any} */ (res);
        if (r?.errors?.length) {
          setQueryError(r.errors.map((e) => e.message).join("; "));
          return;
        }
        const val = r?.data?.shop?.metafield?.value;
        if (typeof val === "string") {
          setQueriedValue(val);
        } else {
          setQueryError("Shop metafield pincode_validator.serviceability returned null.");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setQueryError(String(err?.message || err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [appMetafieldValue]);

  const rawMetafield =
    typeof appMetafieldValue === "string" ? appMetafieldValue : queriedValue;

  const pincodeData = useMemo(
    () => parsePincodeData(rawMetafield),
    [rawMetafield]
  );

  if (queryError) {
    return (
      <s-banner tone="warning">
        <s-text>Pincode checker unavailable: {queryError}</s-text>
      </s-banner>
    );
  }

  if (!pincodeData || pincodeData.prefixMap.size === 0 || !shippingAddress) {
    return null;
  }

  // Skip pincode check for non-India shipping addresses.
  if (
    shippingAddress.countryCode &&
    shippingAddress.countryCode !== INDIA_COUNTRY_CODE
  ) {
    return null;
  }

  const rawZip = shippingAddress.zip;
  if (!rawZip || typeof rawZip !== "string") {
    return null;
  }

  const trimmed = rawZip.trim();
  if (!trimmed) {
    return null;
  }

  if (!SIX_DIGIT_PINCODE_RE.test(trimmed)) {
    if (trimmed.length >= 6) {
      return (
        <s-banner tone="warning">
          <s-text>Please enter a valid 6-digit Indian pincode.</s-text>
        </s-banner>
      );
    }
    return null;
  }

  const info = lookupPincode(pincodeData, trimmed);

  if (info) {
    const dayLabel = info.etaDays === 1 ? "day" : "days";
    const zoneText = info.zone ? ` (${info.zone})` : "";
    return (
      <s-banner tone="success">
        <s-text>
          Delivery in {info.etaDays} {dayLabel}
          {zoneText}
        </s-text>
      </s-banner>
    );
  }

  return (
    <s-banner tone="critical">
      <s-text>Sorry, we do not deliver to this pincode</s-text>
    </s-banner>
  );
}
