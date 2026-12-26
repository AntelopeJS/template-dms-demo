import type { DataType } from "@antelopejs/interface-dms/base/data-types";
import { isObject, isText } from "./json";

/** The longest name, and the longest part of an address, a document prints. */
export const NAME_LENGTH = 120;
/** The longest e-mail address a mail server accepts (RFC 5321). */
export const EMAIL_LENGTH = 254;
/** The longest web address and phone number of the company. */
export const URL_LENGTH = 200;
export const PHONE_LENGTH = 40;
/** The longest reason a quote was turned down for. */
export const REASON_LENGTH = 200;
/** The longest invoice footer, formatting tags included. */
export const FOOTER_LENGTH = 5000;

/**
 * `type`, refusing a text longer than `max` characters, or an object holding
 * one, such as an address. It answers like `StringType`'s `maxLength`, for the
 * types that have no such option.
 */
export function limited<Type extends DataType>(type: Type, max: number): Type {
  const validation = type.getValidation().superRefine((value, context) => {
    const texts: [string, unknown][] = isObject(value)
      ? Object.entries(value)
      : [["", value]];
    for (const [key, text] of texts)
      if (isText(text) && text.length > max)
        context.addIssue({
          code: "too_big",
          origin: "string",
          maximum: max,
          inclusive: true,
          path: key ? [key] : [],
        });
  });
  type.getValidation = () => validation;
  return type;
}
