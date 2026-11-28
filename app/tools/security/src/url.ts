import { ToolError } from "./report.ts";

/** Accept only an http or https URL. */
export function parseTargetUrl(arg: string | undefined, usage: string): string {
  if (!arg) {
    throw new ToolError(`Missing URL. Usage: ${usage}`);
  }
  let url: URL;
  try {
    url = new URL(arg);
  } catch {
    throw new ToolError(`"${arg}" is not a valid URL. Usage: ${usage}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ToolError(
      `Only http and https URLs are supported, got ${url.protocol}`,
    );
  }
  return url.href;
}
