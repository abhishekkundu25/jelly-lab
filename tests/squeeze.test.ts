import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { squeeze } from "../scripts/squeeze.ts";

const folder = new URL("../src/render/shaders/", import.meta.url), files = readdirSync(folder);
/** The words and signs of a shader, line by line only for the lines that begin with #. */
function wordsOf(text: string): string[] {
  const plain = text.replace(/\/\/.*/g, "");
  const words = (line: string) => line.match(/\+\+|--|[-+*/<>=!&|^]=|<<|>>|&&|\|\||\w+(?:\.\w*)?|\.\d+|\S/g) ?? [];
  return plain.split("\n").flatMap((line) => (line.trim().startsWith("#") ? [words(line).join(" ") + "\n"] : words(line)));
}

test("a squeezed shader says the same, and is a good deal shorter", () => {
  let before = 0, after = 0;
  for (const file of files) {
    const text = readFileSync(new URL(file, folder), "utf8"), short = squeeze(text);
    expect(wordsOf(short), file).toEqual(wordsOf(text));
    expect(squeeze(short), file).toBe(short);
    before += text.length;
    after += short.length;
  }
  expect(files.length).toBeGreaterThan(50);
  expect(after).toBeLessThan(0.8 * before);
});

test("signs that would become another one stay apart, and so do lines that begin with #", () => {
  expect(squeeze("float a = b - -c; // why\n")).toBe("float a=b - -c;");
  expect(squeeze("  a = 1.0;\n#ifdef X\n  b = 2.0;\n#endif\n  c = 3.0;\n  d = 4.0;\n")).toBe("a=1.0;\n#ifdef X\nb=2.0;\n#endif\nc=3.0;d=4.0;");
});
