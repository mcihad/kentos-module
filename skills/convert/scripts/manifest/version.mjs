// The order of versions, of modules such as "2.4.1-rc.1" as well as of services such as "16" and "19.0".
import { moduleVersion } from "./forms.mjs";

/** Says whether a text is the version of a module, such as "2.4.1" or "2.5.0-rc.1". */
export const isVersion = (text) => moduleVersion.problem(text) === "";

/**
 * Returns -1 if a is older, 0 if both are equal, and 1 if a is newer. A missing number counts as 0, so "16" equals
 * "16.0". A version with a suffix comes before the finished one, as semantic versioning says.
 */
export function compareVersions(a, b) {
  const [aNumbers, aSuffix] = cut(cut(a, "+")[0], "-");
  const [bNumbers, bSuffix] = cut(cut(b, "+")[0], "-");
  const [aParts, bParts] = [aNumbers.split("."), bNumbers.split(".")];
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const order = comparePart(aParts[i] ?? "0", bParts[i] ?? "0");
    if (order !== 0) return order;
  }
  return compareSuffix(aSuffix, bSuffix);
}

/** Returns what stands before and after the first separator. */
export function cut(text, separator) {
  const at = text.indexOf(separator);
  return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + separator.length)];
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const leadingNumber = (part) => [part.match(/^[0-9]*/)[0], part.replace(/^[0-9]*/, "")];
const isNumber = (text) => /^[0-9]+$/.test(text);

// Compares one part between the dots, such as "19" or "19beta1".
function comparePart(a, b) {
  const [aNumber, aRest] = leadingNumber(a);
  const [bNumber, bRest] = leadingNumber(b);
  return compareNumbers(aNumber, bNumber) || compareSuffix(aRest, bRest);
}

// The numbers may be longer than what JavaScript can count.
function compareNumbers(a, b) {
  const [aShort, bShort] = [a.replace(/^0+/, ""), b.replace(/^0+/, "")];
  return compare(aShort.length, bShort.length) || compare(aShort, bShort);
}

// Compares what follows the numbers, such as "rc.1". Nothing is newer than something.
function compareSuffix(a, b) {
  if (a === b) return 0;
  if (a === "") return 1;
  if (b === "") return -1;
  const [aParts, bParts] = [a.split("."), b.split(".")];
  for (let i = 0; i < Math.min(aParts.length, bParts.length); i++) {
    const order = compareIdentifier(aParts[i], bParts[i]);
    if (order !== 0) return order;
  }
  return compare(aParts.length, bParts.length);
}

// A number is older than a word.
function compareIdentifier(a, b) {
  if (isNumber(a)) return isNumber(b) ? compareNumbers(a, b) : -1;
  return isNumber(b) ? 1 : compare(a, b);
}
