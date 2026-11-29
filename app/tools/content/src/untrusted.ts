/** Wraps web text for a model prompt. A closing tag inside the text cannot end the wrapper early. */
export function wrapUntrusted(text: string): string {
  const safe = text.replace(/<\/?\s*untrusted\s*>/gi, "[tag removed]");
  return `<untrusted>${safe}</untrusted>`;
}
