import type { Plugin } from "vite";

/**
 * Takes notes, spaces and most ends of lines out of a shader. What it says stays the same, and so does its machine code. Next to
 * + and - spaces stay, because two of them in a row are another sign. Lines that begin with # stay lines.
 */
export function squeeze(shader: string): string {
  const lines = shader.split("\n").map((line) => line.replace(/\/\/.*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const isRule = (line: string | undefined) => line === undefined || line.startsWith("#");
  return lines.map((line, i) => (isRule(line) ? line : line.replace(/ ?([=*/<>,;(){}?:&|!]) ?/g, "$1")) + (isRule(line) || isRule(lines[i + 1]) || !/[;{}]$/.test(line) ? "\n" : "")).join("").trimEnd();
}

/** Squeezes all shaders of a build. While one works on them they stay as they are written. */
export const shaders: Plugin = {
  name: "shaders",
  apply: "build",
  transform: {
    filter: { id: /\.glsl\?raw$/ },
    // The module is one text and nothing else.
    handler: (code) => code.replace(/"(?:[^"\\]|\\.)*"/, (text) => JSON.stringify(squeeze(JSON.parse(text) as string))),
  },
};
