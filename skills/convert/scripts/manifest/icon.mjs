// The rules about the icon of a module.
import { iconFile } from "./forms.mjs";
import { svgProblem } from "./svg.mjs";

/** The largest size of an icon in bytes. */
export const maxIconSize = 64 << 10;

// A file of a few kilobytes can have a billion pixels, which would fill the memory of the browser.
const maxPixels = 1024;

const [svg, png, webp] = ["image/svg+xml", "image/png", "image/webp"];
const types = new Map(Object.entries({ svg, png, webp }));

/** Checks an icon and returns it as a data address, or its problem. */
export function readIcon(name, content) {
  const type = types.get(name.split(".").at(-1));
  let problem = "";
  if (type === undefined) problem = iconFile.message;
  else if (content.length > maxIconSize) problem = `Simge en fazla ${maxIconSize >> 10} KB olabilir.`;
  else problem = type === svg ? svgProblem(content) : pixelProblem(type, content);
  return problem === "" ? { address: `data:${type};base64,${content.toString("base64")}`, problem } : { problem };
}

function pixelProblem(type, content) {
  const [width, height] = pixels(type, content);
  if (width === 0 || height === 0) return "Simge dosyasının içeriği adındaki türle uyuşmuyor. Dosyayı yeniden kaydedin.";
  if (width > maxPixels || height > maxPixels) {
    return `Simge en fazla ${maxPixels} piksel genişliğinde ve yüksekliğinde olabilir. Daha küçük kaydedin; 256 piksel yeterlidir.`;
  }
  return "";
}

// Returns the width and the height from the first 30 bytes of a PNG or a WebP. They are 0 if the file does not start like one.
function pixels(type, content) {
  const unknown = [0, 0];
  if (content.length < 30) return unknown;
  const at = (start, end) => content.toString("latin1", start, end);
  if (type === png) {
    return at(0, 16) === "\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR" ? [content.readUInt32BE(16), content.readUInt32BE(20)] : unknown;
  }
  if (at(0, 4) !== "RIFF" || at(8, 12) !== "WEBP") return unknown;
  const form = at(12, 16);
  if (form === "VP8 " && at(23, 26) === "\x9d\x01\x2a") return [content.readUInt16LE(26) & 0x3fff, content.readUInt16LE(28) & 0x3fff];
  if (form === "VP8L" && content[20] === 0x2f) {
    const both = content.readUInt32LE(21);
    return [(both & 0x3fff) + 1, ((both >>> 14) & 0x3fff) + 1];
  }
  return form === "VP8X" ? [content.readUIntLE(24, 3) + 1, content.readUIntLE(27, 3) + 1] : unknown;
}
