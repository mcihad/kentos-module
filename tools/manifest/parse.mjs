// Reads kentos.module.json and checks all of its rules.
import { check } from "./check.mjs";
import { fill } from "./decode.mjs";
import { manifestFields } from "./fields.mjs";
import { position, readJSON, SyntaxProblem } from "./json.mjs";
import { Report } from "./problem.mjs";

/** The largest size of a manifest in bytes. */
export const maxSize = 200_000;

// The only version of the format that exists so far.
const currentVersion = 1;

/**
 * Reads a manifest.
 *
 * @param {Buffer} bytes
 * @returns {{manifest?: object, problems: {field: string, message: string}[]}} The manifest is only there without problems.
 */
export function parse(bytes) {
  if (bytes.length > maxSize) return failed(`Dosya en fazla ${maxSize / 1000} KB olabilir.`);
  let read;
  try {
    read = readJSON(bytes);
  } catch (error) {
    if (!(error instanceof SyntaxProblem)) throw error;
    return failed(syntaxProblem(bytes, error.offset));
  }
  if (read.rest) return failed("Dosyada tek bir nesne bulunur, kapanan } ayracından sonra ise başka metin var. Fazlasını silin.");
  const report = new Report();
  const manifest = fill("", manifestFields, read.value, report);
  const { manifestVersion } = manifest;
  if (manifestVersion > currentVersion && report.readable("manifestVersion")) {
    // Everything else could mean something different there.
    return failed(
      `Bu dosyanın biçimi ${manifestVersion}. KentOS'un bu sürümü yalnızca ${currentVersion} biçimini okur. KentOS'u güncelleyin.`,
      "manifestVersion",
    );
  }
  if (manifestVersion !== currentVersion) report.add("manifestVersion", `Biçimin sürümü ${currentVersion} olmalıdır.`);
  if (report.readable("")) check(manifest, report);
  return report.problems.length > 0 ? { problems: report.problems } : { manifest, problems: [] };
}

const failed = (message, field = "") => ({ problems: [{ field, message }] });

function syntaxProblem(bytes, offset) {
  if (offset === undefined) return "Dosya yarım kalmış ya da boş. Bütün { ve [ ayraçlarını ve tırnakları kapatın.";
  return `Dosya geçerli bir JSON değil: ${position(bytes, offset)} hata var. Eksik ya da fazla bir virgül, tırnak ya da ayraç olabilir. Açıklama satırları da kullanılamaz.`;
}
