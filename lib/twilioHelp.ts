// Plain-language explanations for Twilio / WhatsApp errors, and a check for where a
// template's header image comes from. Shared by the chat, the campaigns dashboard and API routes.

export type ErrorAdvice = {
  /** One-line summary a non-technical user understands. */
  title: string;
  /** What to do about it. */
  advice: string;
};

const ADVICE: Record<string, ErrorAdvice> = {
  "63049": {
    title: "WhatsApp (Meta) chose not to deliver this marketing message.",
    advice:
      "Meta limits how many marketing messages one person receives, especially if they haven't read or replied to recent ones. Our side worked fine. Don't resend right away: try again after a day or two, or ask the contact to message you first (that opens a 24-hour window for normal chat).",
  },
  "63016": {
    title: "This contact hasn't messaged you in the last 24 hours.",
    advice: "WhatsApp only allows free-form messages within 24 hours of the contact's last message. Send an approved template instead.",
  },
  "63024": {
    title: "This number can't receive this WhatsApp message.",
    advice: "Check the number is correct, includes the country code (e.g. +91), and is registered on WhatsApp.",
  },
  "63003": {
    title: "This number isn't reachable on WhatsApp.",
    advice: "Check the number is correct, includes the country code (e.g. +91), and is registered on WhatsApp.",
  },
  "63032": {
    title: "WhatsApp blocked this message for this user.",
    advice: "This is a WhatsApp-side restriction on the recipient. Try again later or reach them through another channel.",
  },
  "21211": {
    title: "The phone number is not valid.",
    advice: "Enter the full number with country code, e.g. +919876543210.",
  },
  "21408": {
    title: "Sending to this country isn't enabled.",
    advice: "Enable the destination country in Twilio's Messaging Geo-Permissions, or check the country code.",
  },
  "21610": {
    title: "This contact has opted out (replied STOP).",
    advice: "They won't receive messages until they opt back in by sending START.",
  },
  "21655": {
    title: "The template SID is not valid.",
    advice: "Re-select the template from the Twilio list; the saved SID may be wrong or the template deleted.",
  },
  "21656": {
    title: "The template variables are not valid.",
    advice: "Make sure every {{variable}} in the template has a value and none are empty.",
  },
  "63027": {
    title: "WhatsApp couldn't deliver this template.",
    advice: "Usually the template isn't approved yet, was paused by Meta, or the variables don't match. Check its status in Twilio.",
  },
  "63028": {
    title: "The number of template variables doesn't match.",
    advice: "Fill every {{variable}} the template expects, no more and no fewer.",
  },
  "63018": {
    title: "Sending too fast: WhatsApp rate limit reached.",
    advice: "Slow the campaign down (bigger delay between messages) and retry the failed ones later.",
  },
  "63019": {
    title: "WhatsApp couldn't download the attached media.",
    advice: "Check the file link opens in a private browser window, and that the file isn't too large (images ≤5 MB, documents ≤100 MB).",
  },
  "11200": {
    title: "Twilio couldn't fetch the attached file.",
    advice: "Check the file link is public and opens in a private browser window.",
  },
  "12300": {
    title: "The attached file type isn't supported.",
    advice: "Use a JPG/PNG image or a PDF.",
  },
  "63112": {
    title: "The WhatsApp Business account is restricted or disabled by Meta.",
    advice: "Check the account status in Meta Business Manager / Twilio console.",
  },
  "30003": { title: "The recipient's phone is unreachable.", advice: "Their phone may be off or out of coverage. Try again later." },
  "30005": { title: "The number doesn't exist or is no longer active.", advice: "Check the number with the contact." },
  "30006": { title: "This number can't receive messages.", advice: "It may be a landline or an unsupported number." },
  "30007": { title: "The message was filtered as spam.", advice: "Review the content and try again later." },
  "30008": { title: "Delivery failed for an unknown reason.", advice: "Try again later. If it keeps happening, check the message in the Twilio console." },
  "20003": { title: "Twilio rejected our credentials.", advice: "The Twilio account SID / auth token on the server is wrong or expired. Contact the admin." },
};

/** Explains a Twilio error code in plain language. Falls back to the raw message. */
export function explainTwilioError(code?: string | number | null, rawMessage?: string | null): ErrorAdvice {
  const key = code === undefined || code === null ? "" : String(code).trim();
  const known = key ? ADVICE[key] : undefined;
  if (known) return known;
  return {
    title: rawMessage?.trim() || "The message could not be delivered.",
    advice: key
      ? `Twilio error ${key}. Look it up at twilio.com/docs/api/errors/${key} or check the message in the Twilio console.`
      : "Try again. If it keeps failing, check the message in the Twilio console.",
  };
}

/** One-line form for logs, alerts and table cells. */
export function describeTwilioError(code?: string | number | null, rawMessage?: string | null): string {
  const { title, advice } = explainTwilioError(code, rawMessage);
  const suffix = code ? ` (code ${code})` : "";
  return `${title} ${advice}${suffix}`;
}

export type TemplateMediaInfo =
  | { kind: "none" }
  /** Image/file is hard-coded into the approved template; a per-send file is ignored. */
  | { kind: "fixed"; url: string }
  /** Image/file link contains a {{variable}}; the variable decides the file. */
  | { kind: "variable"; url: string; variables: string[] };

/** Reads where a Twilio Content template's header media comes from. */
type TemplateLike = { media?: unknown; types?: Record<string, { media?: unknown } | null> } | null | undefined;

export function getTemplateMediaInfo(template: TemplateLike): TemplateMediaInfo {
  if (!template) return { kind: "none" };
  let urls: string[] = Array.isArray(template.media) ? template.media : [];
  if (urls.length === 0 && template.types && typeof template.types === "object") {
    for (const t of Object.values(template.types)) {
      if (t && Array.isArray(t.media) && t.media.length) {
        urls = t.media;
        break;
      }
    }
  }
  const url = urls.find((u) => typeof u === "string" && u.trim());
  if (!url) return { kind: "none" };
  const vars = Array.from(url.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)).map((m) => m[1]);
  if (vars.length) return { kind: "variable", url, variables: vars };
  return { kind: "fixed", url };
}

/** Short file name from a media URL, for display. */
export function mediaFileLabel(url: string): string {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    const last = path.split("/").pop() || url;
    return last.replace(/^drive\//, "").replace(/^\d{10,}_/, "");
  } catch {
    return url;
  }
}
