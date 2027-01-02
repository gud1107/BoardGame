import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** globals.css raises every text-[Npx] below 11px to 11px on phones — class by class, so a new size has to be listed. */
const SRC = join(process.cwd(), "src");
const css = readFileSync(join(SRC, "app/globals.css"), "utf8");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [p] : [];
  });
}

describe("phone text floor", () => {
  it("covers every text-[Npx] size under 11px used in the code, upright and sideways", () => {
    const small = new Set<string>();
    for (const file of sources(SRC)) {
      for (const m of readFileSync(file, "utf8").matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
        if (Number(m[1]) < 11) small.add(m[1]);
      }
    }
    expect(small.size).toBeGreaterThan(0);
    const missing = [...small].filter((n) => css.split(`.text-\\[${n.replace(".", "\\.")}px\\]`).length - 1 < 2);
    expect(missing).toEqual([]);
  });
});
