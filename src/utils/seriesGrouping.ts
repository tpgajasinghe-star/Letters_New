import { ProductItemRow } from '../types';
import { IndexedCatalogItem, matchOrderItemToCatalog } from './catalogSearch';

/**
 * Strips raw catalog/item codes (e.g. "3000000537 - ", "4000001247 - ", "KEV-SW-101 - ")
 * from a description string so the letter table displays clean product names only.
 */
export function cleanDescriptionForLetter(rawDesc: string, itemCode?: string): string {
  if (!rawDesc) return '';
  let cleaned = rawDesc.trim();

  // Strip known item code if at start
  if (itemCode && itemCode.trim()) {
    const code = itemCode.trim();
    const esc = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`^${esc}\\s*[-–—:]*\\s*`, 'i'), '');
  }

  // Strip numeric item codes like 3000000537, 4000001247
  cleaned = cleaned.replace(/^\b\d{7,14}\b\s*[-–—:]*\s*/i, '');

  // Strip alphanumeric codes like KEV-SW-101, KV-101, MS-10, MD-10 at start if followed by dash
  cleaned = cleaned.replace(/^[A-Z0-9]{2,8}(?:-[A-Z0-9]{1,8})+\s*[-–—:]+\s*/i, '');

  // Strip leading dashes or colons
  cleaned = cleaned.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim();

  return cleaned || rawDesc.trim();
}

/**
 * Formats a list of strings or numbers with comma and ampersand:
 * [1, 2, 3] -> "1, 2 & 3"
 */
export function formatListWithAmpersand(items: (string | number)[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return String(items[0]);
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

interface IntermediateItem {
  rawItemCode?: string;
  cleanName: string;
  category: string;
  subCategory: string;
  productBrand: string;
  warrantyPeriod: string;
  isUnmatched: boolean;
}

/**
 * Detects whether an item is a Modular Gang Switch and extracts series, gang number, and way.
 */
function parseGangSwitchDetails(
  itemName: string,
  category: string
): {
  isSwitch: boolean;
  series: string;
  gang: number;
  isTwoWay: boolean;
  isIntermediate: boolean;
} | null {
  const nameLower = itemName.toLowerCase();
  const fullLower = `${category} ${itemName}`.toLowerCase();

  // Must be a gang switch, not a double pole switch, socket, bell press, or blank plate
  if (
    nameLower.includes('double pole') ||
    nameLower.includes('d / p') ||
    nameLower.includes('d/p') ||
    nameLower.includes('dp switch')
  ) {
    return null;
  }
  if (
    nameLower.includes('socket') ||
    nameLower.includes('bell press') ||
    nameLower.includes('blank plate') ||
    nameLower.includes('fan regulator') ||
    nameLower.includes('dimmer')
  ) {
    return null;
  }

  const isSwitchMatch =
    nameLower.includes('gang') ||
    nameLower.includes('1way') ||
    nameLower.includes('1 way') ||
    nameLower.includes('2way') ||
    nameLower.includes('2 way') ||
    nameLower.includes('intermediate') ||
    fullLower.includes('gang switch');

  if (!isSwitchMatch) return null;

  // Determine series
  let series = 'Modular White Switches';
  let brandPrefix = 'Kevilton – White Series';

  if (fullLower.includes('black') || fullLower.includes('bl ') || fullLower.includes('– bl')) {
    series = 'Modular Black Switches';
    brandPrefix = 'Kevilton – Modular Black';
  } else if (fullLower.includes('gold') || fullLower.includes('gl ') || fullLower.includes('– gl')) {
    series = 'Modular Gold Switches';
    brandPrefix = 'Kevilton – Modular Gold';
  } else if (fullLower.includes('silver') || fullLower.includes('sl ') || fullLower.includes('– sl')) {
    series = 'Modular Silver Switches';
    brandPrefix = 'Kevilton – Modular Silver';
  } else if (fullLower.includes('jet bl') || fullLower.includes('matt')) {
    series = 'Matt Series Switches (Jet Black)';
    brandPrefix = 'Kevilton Matt Series';
  } else if (fullLower.includes('mahogany') || fullLower.includes('mahogani')) {
    series = 'Nature Series Switches (Mahogany)';
    brandPrefix = 'Kevilton Nature Series - Mahogany';
  } else if (fullLower.includes('kumbuk')) {
    series = 'Nature Series Switches (Kumbuk)';
    brandPrefix = 'Kevilton Nature Series - Kumbuk';
  } else if (fullLower.includes('teak')) {
    series = 'Nature Series Switches (Teak)';
    brandPrefix = 'Kevilton Nature Series - Teak';
  } else if (fullLower.includes('deep')) {
    series = 'Nature Series Switches (Deep)';
    brandPrefix = 'Kevilton Nature Series - Deep';
  } else if (fullLower.includes('cloudy gray')) {
    series = 'Nature Series Switches (Cloudy Gray)';
    brandPrefix = 'Kevilton Nature Series - Cloudy Gray';
  } else if (fullLower.includes('frosty white')) {
    series = 'Nature Series Switches (Frosty White)';
    brandPrefix = 'Kevilton Nature Series - Frosty White';
  } else {
    series = 'Modular White Switches';
    brandPrefix = 'Kevilton – White Series';
  }

  const isIntermediate = fullLower.includes('intermediate');
  const isTwoWay =
    fullLower.includes('2way') ||
    fullLower.includes('2 way') ||
    fullLower.includes('two way') ||
    fullLower.includes('2w');

  // Detect gang count (1 to 5)
  let gang = 1;
  const gangMatch = fullLower.match(/(\d)\s*(?:gang|g\b)/i);
  if (gangMatch) {
    gang = parseInt(gangMatch[1], 10);
  } else if (
    fullLower.includes('one gang') ||
    fullLower.includes('1 g') ||
    fullLower.includes('ms-10') ||
    fullLower.includes('md10-1')
  ) {
    gang = 1;
  } else if (
    fullLower.includes('two gang') ||
    fullLower.includes('2 g') ||
    fullLower.includes('ms2-') ||
    fullLower.includes('md2-')
  ) {
    gang = 2;
  } else if (
    fullLower.includes('three gang') ||
    fullLower.includes('3 g') ||
    fullLower.includes('ms3-') ||
    fullLower.includes('md3-')
  ) {
    gang = 3;
  } else if (
    fullLower.includes('four gang') ||
    fullLower.includes('4 g') ||
    fullLower.includes('ms4-') ||
    fullLower.includes('md4-')
  ) {
    gang = 4;
  } else if (
    fullLower.includes('five gang') ||
    fullLower.includes('5 g') ||
    fullLower.includes('ms5-') ||
    fullLower.includes('md5-')
  ) {
    gang = 5;
  }

  return {
    isSwitch: true,
    series: `${series}__${brandPrefix}`,
    gang,
    isTwoWay,
    isIntermediate,
  };
}

/**
 * Detects whether an item is an MCB and extracts breaking capacity, pole, curve/series, and amp rating.
 */
function parseMcbDetails(
  itemName: string
): {
  isMcb: boolean;
  groupKey: string;
  ka: string;
  pole: string;
  curve: string;
  ampRating: number;
} | null {
  const lower = itemName.toLowerCase();
  // Must be MCB, not RCCB, MCCB or Isolator
  if (lower.includes('rccb') || lower.includes('mccb') || lower.includes('isolator')) {
    return null;
  }
  if (!lower.includes('mcb')) {
    return null;
  }

  // Extract kA (e.g. 10kA, 6kA)
  let ka = '';
  const kaMatch = itemName.match(/(\d+)\s*ka/i);
  if (kaMatch) {
    ka = `${kaMatch[1]}kA`;
  }

  // Extract Pole (e.g. 1 Pole, 2 Pole, 3 Pole, 4 Pole, 1P, 2P, 3P, 4P)
  let pole = '1 Pole';
  const poleMatch = itemName.match(/(\d+)\s*(?:pole|p\b)/i);
  if (poleMatch) {
    pole = `${poleMatch[1]} Pole`;
  }

  // Extract curve/series in brackets or word (e.g. K10C, K6C, Curve C)
  let curve = '';
  const curveMatch = itemName.match(/\((K\d+C|curve\s*[a-z0-9]+)\)/i) || itemName.match(/\b(K\d+C)\b/i);
  if (curveMatch) {
    curve = curveMatch[1].toUpperCase();
  }

  // Extract amp rating (e.g. 6A, 10A, 16A, 20A, 25A, 32A, 40A, 50A, 63A)
  let ampRating = 0;
  const ampMatch = itemName.match(/\b(\d+)\s*a\b/i);
  if (ampMatch) {
    ampRating = parseInt(ampMatch[1], 10);
  }

  const groupKey = `MCB__${ka}__${pole}__${curve}`;
  return {
    isMcb: true,
    groupKey,
    ka,
    pole,
    curve,
    ampRating,
  };
}

/**
 * Strict deduplication by itemCode and cleaned description across 1 to 20 orders.
 * Returns clean ProductItemRow objects without item codes in description.
 */
export function deduplicateItems(
  rawItems: Array<{ itemCode?: string; description?: string; qty?: string }>,
  catalog: IndexedCatalogItem[]
): ProductItemRow[] {
  const seenCodes = new Set<string>();
  const seenDescs = new Set<string>();
  const deduplicated: ProductItemRow[] = [];

  for (const raw of rawItems) {
    const code = (raw.itemCode || '').trim();
    const cleanDesc = cleanDescriptionForLetter(raw.description || '', code);
    const descKey = cleanDesc.toLowerCase().replace(/[^a-z0-9]/g, '');

    // Skip duplicate by code
    if (code && seenCodes.has(code.toLowerCase())) {
      continue;
    }
    // Skip duplicate by clean description
    if (descKey && seenDescs.has(descKey)) {
      continue;
    }

    if (code) seenCodes.add(code.toLowerCase());
    if (descKey) seenDescs.add(descKey);

    const match = matchOrderItemToCatalog({ itemCode: code, description: cleanDesc }, catalog);

    deduplicated.push({
      itemCode: match.itemCode || code,
      description: cleanDesc,
      productBrand: match.productBrand || 'Wiring Devices',
      warrantyPeriod: match.warrantyPeriod || '1 Year',
      qty: raw.qty || '',
      isUnmatched: !match.matched,
    });
  }

  return deduplicated;
}

/**
 * Smart Series Grouping:
 * Consolidates same-series variants into a single clean row in the letter table:
 * 1. Modular Switches (same series): Combine 1/2/3/4 Gang (1-Way) and 1/2 Gang (2-Way)
 * 2. MCBs (same breaking capacity, pole, curve): Combine different amp ratings ascending
 * 3. RCCBs / Sockets / DP Switches / Fans / Other products: deduplicated into 1 concise row
 */
export function groupItemsBySeries(
  items: Array<{ itemCode?: string; description?: string; qty?: string }>,
  catalog: IndexedCatalogItem[]
): ProductItemRow[] {
  // Step 1: Deduplicate base items first
  const deduped = deduplicateItems(items, catalog);

  // Group maps
  const switchGroups: Map<
    string,
    {
      seriesName: string;
      brandName: string;
      warrantyPeriod: string;
      oneWayGangs: Set<number>;
      twoWayGangs: Set<number>;
      hasIntermediate: boolean;
    }
  > = new Map();

  const mcbGroups: Map<
    string,
    {
      ka: string;
      pole: string;
      curve: string;
      ampRatings: Set<number>;
      brandName: string;
      warrantyPeriod: string;
    }
  > = new Map();

  const otherItems: ProductItemRow[] = [];

  for (const item of deduped) {
    const desc = item.description || '';

    // Check Gang Switches
    const switchDetails = parseGangSwitchDetails(desc, item.productBrand || '');
    if (switchDetails) {
      const [seriesName, brandName] = switchDetails.series.split('__');
      let grp = switchGroups.get(switchDetails.series);
      if (!grp) {
        grp = {
          seriesName,
          brandName: brandName || item.productBrand || 'Kevilton',
          warrantyPeriod: item.warrantyPeriod && item.warrantyPeriod !== '1 Year' ? item.warrantyPeriod : 'Lifetime',
          oneWayGangs: new Set<number>(),
          twoWayGangs: new Set<number>(),
          hasIntermediate: false,
        };
        switchGroups.set(switchDetails.series, grp);
      }
      if (switchDetails.isIntermediate) {
        grp.hasIntermediate = true;
      } else if (switchDetails.isTwoWay) {
        grp.twoWayGangs.add(switchDetails.gang);
      } else {
        grp.oneWayGangs.add(switchDetails.gang);
      }
      continue;
    }

    // Check MCBs
    const mcbDetails = parseMcbDetails(desc);
    if (mcbDetails) {
      let grp = mcbGroups.get(mcbDetails.groupKey);
      if (!grp) {
        grp = {
          ka: mcbDetails.ka,
          pole: mcbDetails.pole,
          curve: mcbDetails.curve,
          ampRatings: new Set<number>(),
          brandName: 'Kevilton',
          warrantyPeriod: item.warrantyPeriod || '10 Years',
        };
        mcbGroups.set(mcbDetails.groupKey, grp);
      }
      if (mcbDetails.ampRating > 0) {
        grp.ampRatings.add(mcbDetails.ampRating);
      }
      continue;
    }

    // Other items: sockets, double pole switches, RCCBs, fans, etc.
    otherItems.push(item);
  }

  const resultRows: ProductItemRow[] = [];

  // 1. Build consolidated rows for Switch Groups
  for (const grp of switchGroups.values()) {
    const oneWaySorted = Array.from(grp.oneWayGangs).sort((a, b) => a - b);
    const twoWaySorted = Array.from(grp.twoWayGangs).sort((a, b) => a - b);

    const parts: string[] = [];
    if (oneWaySorted.length > 0) {
      const gangText = formatListWithAmpersand(oneWaySorted);
      parts.push(`${gangText} Gang (1-Way)`);
    }
    if (twoWaySorted.length > 0) {
      const gangText = formatListWithAmpersand(twoWaySorted);
      parts.push(`${gangText} Gang (2-Way)`);
    }
    if (grp.hasIntermediate) {
      parts.push('Intermediate');
    }

    const subText = parts.join(' & ');
    const finalDescription = subText ? `${grp.seriesName} – ${subText}` : grp.seriesName;

    resultRows.push({
      description: finalDescription,
      productBrand: grp.brandName,
      warrantyPeriod: grp.warrantyPeriod,
    });
  }

  // 2. Build consolidated rows for MCB Groups
  for (const grp of mcbGroups.values()) {
    const ratingsSorted = Array.from(grp.ampRatings).sort((a, b) => a - b);
    const ratingsText = ratingsSorted.map((r) => `${r}A`);
    const ampsFormatted = ratingsText.length > 0 ? `(${formatListWithAmpersand(ratingsText)})` : '';

    const pieces = [
      'MCB',
      grp.ka || '',
      grp.pole || '1 Pole',
      ampsFormatted,
      grp.curve ? `(${grp.curve})` : '',
    ].filter(Boolean);

    resultRows.push({
      description: pieces.join(' '),
      productBrand: grp.brandName,
      warrantyPeriod: grp.warrantyPeriod,
    });
  }

  // 3. Add other items (clean sockets, RCCBs, fans, etc.)
  for (const item of otherItems) {
    resultRows.push({
      itemCode: item.itemCode,
      description: item.description,
      productBrand: item.productBrand,
      warrantyPeriod: item.warrantyPeriod,
      qty: item.qty,
      isUnmatched: item.isUnmatched,
    });
  }

  return resultRows;
}
