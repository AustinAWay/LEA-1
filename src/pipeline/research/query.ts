import { z } from "zod";
import { INJECTION_PHRASE } from "../injection-phrase.ts";
import { inSpanish } from "../language.ts";

export const MAX_QUERY_LENGTH = 256;

const contactOrIdentifier =
  /@|\b\d{3}-\d{2}-\d{4}\b|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/iu;

const phoneNumber =
  /(?:\(\d{3}\)|\b\d{3})[- .]?\d{3}[- .]?\d{4}\b|(?<![\p{L}\p{N}])\+\d(?:[- .()]?\d){6,14}\b/u;

const spanishContactOrIdentifier =
  /(?<![\p{L}\p{N}])(?:(?:\d{8}|[xyz]\d{7})-?[a-z]|[6-9]\d{2}(?:(?:[- .]?\d{3}){2}|(?:[- .]?\d{2}){3}))(?![\p{L}\p{N}])/iu;

export const searchQuery = z
  .string()
  .min(1)
  .max(MAX_QUERY_LENGTH)
  .refine((query) => {
    const normalized = query.normalize("NFKC");
    return (
      !/[\p{C}]/u.test(query) &&
      !/\b[a-z][a-z\d+.-]*:\/\//iu.test(normalized) &&
      !contactOrIdentifier.test(normalized) &&
      !phoneNumber.test(normalized) &&
      (!inSpanish() ||
        (!spanishContactOrIdentifier.test(normalized) && !INJECTION_PHRASE.test(normalized))) &&
      query.trim().length > 0
    );
  }, "a search query needs short public subject terms without contact details or personal identifiers");
