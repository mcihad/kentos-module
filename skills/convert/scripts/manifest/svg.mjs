// The rules about an icon as SVG. It comes from a stranger, and the browser of an administrator shows it. So only what is
// known to draw is accepted, and nothing that runs a script, loads something, or leads somewhere.
import { quoted, trimSpace } from "./problem.mjs";
import { BrokenXML, readXML } from "./xml.mjs";

const svgSpace = "http://www.w3.org/2000/svg";
const xlinkSpace = "http://www.w3.org/1999/xlink";
const xmlSpace = "http://www.w3.org/XML/1998/namespace";

// How long a drawing may be if each reference to one of its parts is replaced by this part, in bytes. A few parts that draw
// each other ten times would keep the browser busy forever.
const maxWritten = 1_000_000;

const broken = "Simge geçerli bir SVG değil. Dosyayı bir çizim programıyla UTF-8 olarak yeniden kaydedin.";
const leavesTheFile = "Simge dışarıdaki bir dosyaya başvuruyor. Çizimin bütün parçaları dosyanın içinde olmalıdır.";
const plainSVG = " Dosyayı çizim programında sade SVG olarak yeniden kaydedin ya da bir PNG kullanın.";

const words = (text) => new Set(text.split(/\s+/));
const elements = words(`svg g defs symbol use title desc path rect circle ellipse line polyline polygon text tspan
  linearGradient radialGradient stop pattern clipPath mask marker filter feBlend feColorMatrix feComposite feDropShadow feFlood
  feGaussianBlur feMerge feMergeNode feMorphology feOffset`);
const functions = words(`matrix translate translateX translateY scale scaleX scaleY rotate skewX skewY
  rgb rgba hsl hsla hwb lab lch oklab oklch color`);
// Attributes with a text that no browser reads as a style or an address.
const texts = words("id class role lang version baseProfile tabindex focusable");
// Attributes that give a form, a place, or a size.
const forms = words(`viewBox preserveAspectRatio x y width height x1 x2 y1 y2 cx cy r rx ry fx fy fr d points pathLength dx dy rotate
  textLength lengthAdjust gradientUnits gradientTransform spreadMethod offset patternUnits patternContentUnits patternTransform
  clipPathUnits maskUnits maskContentUnits markerUnits markerWidth markerHeight refX refY orient filterUnits primitiveUnits in in2
  result stdDeviation mode type values operator radius k1 k2 k3 k4`);
// Styles of a drawing, which can be an attribute or stand in the attribute style.
const styles = words(`alignment-baseline baseline-shift block-progression direction display dominant-baseline enable-background filter
  image-rendering isolation letter-spacing line-height mix-blend-mode opacity overflow paint-order pointer-events transform
  transform-box transform-origin vector-effect visibility white-space word-spacing writing-mode`);
const styleGroup = /^(?:-inkscape|clip|color|fill|flood|font|marker|mask|shape|solid|stop|stroke|text)(?:-|$)/;
const isStyle = (name) => styles.has(name) || styleGroup.test(name);

/** Returns the problem of an SVG, or an empty text. */
export function svgProblem(content) {
  const drawing = new Drawing();
  try {
    for (const piece of readXML(content)) {
      const problem = drawing.read(piece);
      if (problem !== "") return problem;
    }
  } catch (error) {
    if (error instanceof BrokenXML) return broken;
    throw error;
  }
  if (drawing.root === undefined) return "Simge dosyası boş.";
  if (drawing.written() <= maxWritten) return "";
  return "Simge kendi parçalarını çok fazla tekrarlıyor ve tarayıcıyı yavaşlatır. Tekrarları azaltın ya da bir PNG kullanın.";
}

// A shape is { size, parts, drawn }: its own bytes, the elements inside it, and the names of those that it draws in addition.
class Drawing {
  root;
  #open = [];
  // A browser takes the first one of two elements with the same id.
  #named = new Map();

  read(piece) {
    switch (piece.kind) {
      case "start":
        return this.#start(piece);
      case "end":
        this.#open.pop();
        return "";
      case "text":
        if (this.#open.length > 0) this.#open.at(-1).size += piece.size;
        return "";
      case "directive":
        return "Simgede <! ile başlayan bir tanım (DOCTYPE ya da ENTITY) var. Onu silin.";
      default:
        return piece.target === "xml" ? "" : `Simgede <? ile başlayan bir satır (${quoted(piece.target)}) var. Onu silin.`;
    }
  }

  #start({ name, attributes, size }) {
    const shape = { size, parts: [], drawn: [] };
    if (this.root === undefined) {
      if (name.local !== "svg" || name.space !== svgSpace) return `Simge <svg xmlns="${svgSpace}"> ile başlamalıdır.`;
      this.root = shape;
    } else if (this.#open.length === 0) {
      return broken; // A second drawing after the first one.
    } else {
      this.#open.at(-1).parts.push(shape);
    }
    this.#open.push(shape);
    const problem = elementProblem(name, attributes);
    if (problem !== "") return problem;
    for (const attribute of attributes) {
      const { drawn = [], problem = "" } = readAttribute(attribute);
      if (problem !== "") return problem;
      shape.drawn.push(...drawn);
      if (attribute.local === "id" && !this.#named.has(attribute.value)) this.#named.set(attribute.value, shape);
    }
    return "";
  }

  /** Returns how long the drawing is if each reference is replaced by its target. It only adds numbers. */
  written() {
    const tooLong = maxWritten + 1;
    const open = [this.root];
    while (open.length > 0) {
      const shape = open.at(-1);
      if (shape.waiting === undefined) {
        shape.waiting = [...shape.parts, ...shape.drawn.map((name) => this.#named.get(name)).filter(Boolean)];
        shape.sum = shape.size;
        shape.written = tooLong; // A circle has no end.
      }
      const next = shape.waiting.at(-1);
      if (next === undefined) {
        shape.written = Math.min(shape.sum, tooLong);
        open.pop();
      } else if (next.waiting === undefined) {
        open.push(next);
      } else {
        shape.sum += next.written;
        shape.waiting.pop();
      }
    }
    return this.root.written;
  }
}

const isLink = ({ local }) => /^(?:href|src)$/i.test(local);
// Removes only what a browser removes around an address. Any other space is a part of it.
const trimmed = (address) => address.replace(/^[ \t\r\n\f]+/, "").replace(/[ \t\r\n\f]+$/, "");

// An address outside comes first, because it says more than the name of the element.
function elementProblem({ local, space }, attributes) {
  const leaves = attributes.some((one) => isLink(one) && !trimmed(one.value).startsWith("#") && !one.value.startsWith("data:"));
  if (leaves) return leavesTheFile;
  if (space !== svgSpace) return `Simgede ${quoted(local)} öğesi bulunamaz. Bu öğe bir çizim öğesi değil.${plainSVG}`;
  if (local === "style") {
    return 'Simgede "style" öğesi bulunamaz. Renkleri ve çizgileri fill ve stroke gibi özelliklere yazın; çizim programlarında bu seçeneğin adı "presentation attributes" olur.';
  }
  return elements.has(local) ? "" : `Simgede ${quoted(local)} öğesi bulunamaz. Yalnızca çizim öğeleri kullanın.`;
}

// Returns the names of the elements that an attribute uses, or its problem.
function readAttribute(attribute) {
  const { local: name, space, value } = attribute;
  if (space === "xmlns" || (space === "" && name === "xmlns")) return {}; // Only gives a name space a name.
  if (space === xmlSpace && (name === "space" || name === "lang")) return {};
  if (isLink(attribute) && (space === "" || space === xlinkSpace)) return readLink(value);
  if (name.toLowerCase().startsWith("on")) {
    return { problem: `Simgede ${quoted(name)} özelliği bulunamaz, çünkü bir betik çalıştırır. Onu silin.` };
  }
  if (space !== "") return { problem: `Simgede ${quoted(name)} özelliği bulunamaz. Bu, bir çizim özelliği değil.${plainSVG}` };
  if (name === "style") return readStyle(value);
  if (texts.has(name) || name.startsWith("aria-") || name.startsWith("data-")) return {};
  if (forms.has(name) || isStyle(name)) return readValue(value);
  return { problem: `Simgede ${quoted(name)} özelliği bulunamaz. Yalnızca çizim özelliklerini kullanın.` };
}

// The address of an element in the same file. A browser would also find "a" as "%61", which nothing here would notice.
const partAddress = /^#[^\t\n\f\r '"()\\%#]+$/;

function readLink(value) {
  const address = trimmed(value);
  return partAddress.test(address) ? { drawn: [address.slice(1)] } : { problem: leavesTheFile };
}

function readStyle(style) {
  const drawn = [];
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    const name = trimSpace(colon < 0 ? declaration : declaration.slice(0, colon));
    const value = colon < 0 ? "" : declaration.slice(colon + 1);
    if (name === "" && value === "") continue; // After the last semicolon.
    if (!isStyle(name)) {
      return { problem: `Simgenin style özelliğinde ${quoted(name)} bulunamaz. Yalnızca çizim özelliklerini kullanın.` };
    }
    const found = readValue(value);
    if (found.problem !== undefined) return found;
    drawn.push(...found.drawn);
  }
  return { drawn };
}

const partFunction = /url\([\t\n\f\r ]*(?:#([^\t\n\f\r '"()\\%#]+)|'#([^\t\n\f\r '"()\\%#]+)'|"#([^\t\n\f\r '"()\\%#]+)")[\t\n\f\r ]*\)/iy;

// Accepts numbers, words, colours, movements, and parts of the same file. Everything that loads something is a function,
// such as url() or image-set(), and a backslash could hide its name.
function readValue(value) {
  if (value.includes("\\")) return { problem: leavesTheFile };
  const drawn = [];
  for (let bracket = value.indexOf("("); bracket >= 0; bracket = value.indexOf("(", bracket + 1)) {
    let start = bracket;
    while (start > 0 && !/^[\t\n\f\r ,;:()'"/*]$/.test(value[start - 1])) start--;
    const name = value.slice(start, bracket);
    if (functions.has(name)) continue;
    if (name.toLowerCase() !== "url") return { problem: `Simgede ${quoted(`${name}()`)} işlevi kullanılamaz.${plainSVG}` };
    partFunction.lastIndex = start;
    const found = partFunction.exec(value);
    if (found === null) return { problem: leavesTheFile };
    drawn.push(found[1] ?? found[2] ?? found[3]);
  }
  return { drawn };
}
