import { describe, expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { drawtextFilters, ffQuote } from "./drawtext.ts";

describe("drawtextFilters", () => {
  it("draws the Spanish unit label on the title frame", () => {
    const layers: string[] = [];
    withContentLanguage("es", () =>
      drawtextFilters(
        [{ start: 0, end: 10, unit: 2, unitTitle: "Medición", title: "Área", n: 1 }],
        { font: "Arial", boldFont: "Arial Bold", label: "Geometría" },
        (name, text) => {
          layers.push(text);
          return name;
        },
      ),
    );
    expect(layers).toEqual(["Unidad 2  ·  Medición", "Área", "1 / 1", "Geometría"]);
  });

  it("writes three timed text layers per segment plus one fixed label", () => {
    const written = new Map<string, string>();
    const filter = drawtextFilters(
      [{ start: 0, end: 12.345, unit: 1, unitTitle: "Atoms", title: "atom", n: 1 }],
      { font: "/f/A.ttf", boldFont: "/f/A Bold.ttf", label: "Brain Factory's" },
      (name, text) => {
        written.set(name, text);
        return `/tmp/${name}.txt`;
      },
    );
    expect(written.get("u0")).toBe("Unit 1  ·  Atoms");
    expect(written.get("n0")).toBe("1 / 1");
    expect(written.get("label")).toBe("Brain Factory's");
    expect(filter.split(",drawtext")).toHaveLength(4);
    expect(filter).toContain("enable='between(t\\,0.00\\,12.35)'");
    expect(filter).toContain("fontfile='/f/A Bold.ttf':textfile='/tmp/t0.txt'");
  });
});

describe("ffQuote", () => {
  it("closes and reopens the quote around an apostrophe", () => {
    expect(ffQuote("it's")).toBe("'it'\\''s'");
  });
});
