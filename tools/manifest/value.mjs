// The rules about a value that an administrator enters.
import { isIPv4, isIPv6 } from "node:net";
import { control, manyClasses, patternSetting, tooLong } from "./forms.mjs";
import { matchesWhole, parsePattern, PatternProblem, stepsOf } from "./pattern.mjs";
import { characters } from "./problem.mjs";

/** The longest value of a variable. */
export const valueLimit = 20_000;

const hostName = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
// What stands before the @. Quotes and comments are allowed in theory, but only cause trouble.
const mailbox = /^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+$/;

/** Returns the problem of a value for a question, or an empty text. It never repeats the value, which may be a secret. */
export function checkValue(ask, value) {
  if (value === "") return ask.optional ? "" : "Bu alan zorunludur.";
  if (characters(value) > valueLimit) return tooLong(valueLimit);
  const problem = checkType(ask, value);
  if (problem !== "" || ask.pattern === "") return problem;
  const { tree } = wholeValue(ask.pattern);
  if (tree !== undefined && matchesWhole(tree, value)) return "";
  return `Değer istenen biçimde değil.${ask.example === "" ? " Alanın açıklamasına bakın." : ` Örnek: ${ask.example}`}`;
}

function checkType({ type, choices }, value) {
  switch (type) {
    case "number":
      return isInteger(value) ? "" : "Bir tam sayı yazın; nokta ve virgül kullanmayın.";
    case "boolean":
      return value === "true" || value === "false" ? "" : "Değer true ya da false olmalıdır.";
    case "choice":
      return choices.some((choice) => choice.value === value) ? "" : "Listedeki seçeneklerden birini seçin.";
    case "url":
      return isWebAddress(value) ? "" : "http:// ya da https:// ile başlayan bir web adresi yazın; örneğin https://ornek.example.org.";
    case "email":
      return isEmail(value) ? "" : "Geçerli bir e-posta adresi yazın; örneğin bilgi@example.org.";
    case "host":
      return isHost(value) ? "" : "Bir sunucu adı ya da IP adresi yazın; örneğin 10.0.0.5 ya da db.example.local.";
    case "multiline":
    case "secret": // It may be a key of several lines.
      return control.test(value) ? "Değerde görünmeyen bir karakter var. Değeri yeniden yazın ya da kopyalayın." : "";
    default:
      return /[\n\r\t]/.test(value) || control.test(value) ? "Değeri tek satırda yazın; satır sonu ve sekme kullanmayın." : "";
  }
}

// The limits of a regular expression. Without them, a small file could keep the panel busy for hours.
const patternLimit = 200;
const patternSteps = 1000;

/**
 * Reads the regular expression of a question.
 *
 * @returns {{tree?: object, problem: string}} The tree is only there without a problem.
 */
export function wholeValue(pattern) {
  if (characters(pattern) > patternLimit) return { problem: tooLong(patternLimit) };
  if (patternSetting.test(pattern)) {
    return { problem: "Düzenli ifadede (?i) gibi bir ayar kullanılamaz. Büyük ve küçük harfi birlikte yazın; örneğin [Tt][Rr]." };
  }
  if (manyClasses.test(pattern)) {
    return { problem: "\\p ile yazılan harf sınıfları bir düzenli ifadede en fazla 5 kez kullanılabilir. Tekrar için sayı yazın; örneğin [\\p{L} ]{2,60}." };
  }
  try {
    const tree = parsePattern(pattern);
    if (stepsOf(tree) <= patternSteps) return { tree, problem: "" };
  } catch (error) {
    if (!(error instanceof PatternProblem)) throw error;
  }
  return { problem: "Bu düzenli ifade geçerli değil ya da çok fazla tekrar içeriyor. RE2 yazımını kullanın; örneğin [A-Z]{3}-[0-9]+." };
}

// A whole number of 64 bits.
function isInteger(value) {
  if (!/^-?[0-9]+$/.test(value)) return false;
  const digits = value.replace(/^-?0*/, "");
  return digits.length < 19 || (digits.length === 19 && digits <= (value.startsWith("-") ? "9223372036854775808" : "9223372036854775807"));
}

function isWebAddress(value) {
  const [, account, host, path, fragment = ""] =
    value.match(/^https?:\/\/(?:([^/?#]*)@)?([^/?#]*)([^?#]*)(?:\?[^#]*)?(?:#([\s\S]*))?$/i) ?? [];
  if (host === undefined || /[\0- \x7f]/.test(value)) return false;
  if (account !== undefined && !/^[A-Za-z0-9._:~!$&'()*+,;=%@-]*$/.test(account)) return false;
  // A "%" stands before two digits of a number with the base 16.
  if ([account ?? "", path, fragment].some((part) => /%(?![0-9A-Fa-f]{2})/.test(part))) return false;
  const [, inBrackets, plain] = host.match(/^(?:\[([^\]]*)\]|([^:[\]]*))(?::[0-9]*)?$/) ?? [];
  if (inBrackets === undefined) return plain !== undefined && isHost(plain);
  const address = inBrackets.replace(/%25[A-Za-z0-9._~-]+$/, "");
  return isIPv6(address) && !address.includes("%");
}

function isEmail(value) {
  const at = value.lastIndexOf("@");
  const host = value.slice(at + 1);
  return at > 0 && value.length <= 254 && mailbox.test(value.slice(0, at)) && host.length <= 253 && hostName.test(host);
}

// An address of the version 6 may name the network card behind a "%".
const isHost = (value) => isIPv4(value) || isIPv6(value.replace(/%[\s\S]+$/, "")) || (value.length <= 253 && hostName.test(value));
