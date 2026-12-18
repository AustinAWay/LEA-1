import { z } from "zod";
import { inSpanish } from "../../language.ts";
import { spanishProse } from "../../reading/spanish.ts";

export const printable = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !/[\p{Cc}\p{Cs}\p{Bidi_Control}\ufffe\uffff]/u.test(value) &&
        /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(value),
      "Scene text must be printable",
    );

const placeholder = /^[\p{N}\p{Sm}\p{Sc} .,:%*/()-]*\?[\p{N}\p{Sm}\p{Sc} .,:%*/()-]*$/u;

export const text = (max: number, kind: "prose" | "term" = "prose") =>
  printable(max).refine(
    (value) => !inSpanish() || (kind === "term" && placeholder.test(value)) || !spanishProse(value),
    "Escribe el texto visible en español y usa los signos de apertura y cierre.",
  );
