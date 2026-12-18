import { describe, expect, it } from "vitest";
import { language } from "../../../contracts/course/notation.ts";
import { withContentLanguage } from "../language.ts";
import { drawExhibit, exhibitFromNotation, latexSteps } from "./board.ts";

describe("board exhibits", () => {
  it("isolates simultaneous Spanish and English math, table and code descriptions", async () => {
    const formula = exhibitFromNotation("f", { format: "latex", text: "2+3=5", language: null });
    const program = exhibitFromNotation("p", { format: "code", text: "x\ny", language: null });
    const [es, en] = await Promise.all([
      withContentLanguage("es", () => drawExhibit(formula)),
      withContentLanguage("en", () => drawExhibit(formula)),
    ]);
    expect(es.alt).toBe("dos más tres igual cinco");
    expect(en.alt).toBe("2 plus 3 equals 5");
    expect((await drawExhibit(formula)).alt).toBe(en.alt);
    await withContentLanguage("es", async () => {
      expect((await drawExhibit(program)).alt).toBe("Código en texto plano, 2 líneas");
      const table = await drawExhibit({
        ...program,
        kind: "table",
        notation: "Años | Meses\n2 | 24",
      });
      expect(table.alt).toContain("Fila uno. Años vale dos, Meses vale veinticuatro");
    });
  });

  it("draws a formula with KaTeX and speaks its alt text", async () => {
    const exhibit = exhibitFromNotation("e1", {
      format: "latex",
      text: "a^2 + b^2 = c^2",
      language: null,
    });
    expect(exhibit.kind).toBe("formula");
    const drawn = await drawExhibit(exhibit);
    expect(drawn.html).toContain('class="katex-display"');
    expect(drawn.alt).toBe("a squared plus b squared equals c squared");
  });

  it("turns a worked calculation into one drawn line per step", async () => {
    const latex = String.raw`\begin{aligned} 2x + 3 &= 7 \\ 2x &= 4 \\ x &= 2 \end{aligned}`;
    expect(latexSteps(latex)).toEqual(["2x + 3 = 7", "2x = 4", "x = 2"]);
    const exhibit = exhibitFromNotation("e2", { format: "latex", text: latex, language: null });
    expect(exhibit.kind).toBe("worked");
    const drawn = await drawExhibit(exhibit);
    expect(drawn.html.match(/katex-display/g)).toHaveLength(3);
  });

  it("colours code with Shiki and describes it", async () => {
    const exhibit = exhibitFromNotation("e3", {
      format: "code",
      text: "<h1>Hello</h1>\n<p>Hi</p>",
      language: language.parse("html"),
    });
    const drawn = await drawExhibit(exhibit);
    expect(drawn.html).toContain("shiki");
    expect(drawn.html).toContain("style=");
    expect(drawn.alt).toBe("html code, 2 lines");
  });

  it("reuses a loaded grammar for aliases without mixing up the source or language labels", async () => {
    const draw = (id: string, text: string, language: string) =>
      drawExhibit(exhibitFromNotation(id, { format: "code", text, language }));
    const first = await draw("one", "const first = 1;", "javascript");
    const alias = await draw("two", "const second = 2;", "js");
    const repeated = await draw("three", "const second = 2;", "javascript");
    expect(alias.html).toBe(repeated.html);
    expect(alias.html).not.toBe(first.html);
    expect(alias.html).toContain("second");
    expect(alias.alt).toBe("js code, 1 line");
    expect(repeated.alt).toBe("javascript code, 1 line");
  });

  it("refuses LaTeX that KaTeX cannot draw", async () => {
    const exhibit = exhibitFromNotation("e4", {
      format: "latex",
      text: "\\frac{1}{",
      language: null,
    });
    await expect(drawExhibit(exhibit)).rejects.toThrow();
  });

  it("draws a table as a table and reads it row by row", async () => {
    const drawn = await drawExhibit({
      id: "e5",
      kind: "table",
      notation: "Port | Depth <m>\nRotterdam | 24\nHamburg | 15",
      language: null,
      steps: [],
      alt: "",
    });
    expect(drawn.html).toBe(
      "<table><thead><tr><th>Port</th><th>Depth &lt;m&gt;</th></tr></thead><tbody><tr><td>Rotterdam</td><td>24</td></tr><tr><td>Hamburg</td><td>15</td></tr></tbody></table>",
    );
    expect(drawn.alt).toBe(
      "Table with columns Port, Depth <m>. Row one: Port is Rotterdam, Depth <m> is twenty-four. Row two: Port is Hamburg, Depth <m> is fifteen",
    );
  });
});
