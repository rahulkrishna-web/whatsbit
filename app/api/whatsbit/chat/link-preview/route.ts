import { NextResponse } from "next/server";
import { lookup } from "dns/promises";
import { isIP } from "net";

// Fetches a page's OpenGraph metadata for the link cards in chat bubbles (LinkPreview in app/page.tsx).

const MAX_HTML_BYTES = 2 * 1024 * 1024; // enough for heavy pages (YouTube puts og: tags ~870KB in), bounded for the rest
const MAX_REDIRECTS = 4;

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

// The server fetches whatever URL appears in a chat, so refuse anything that points inside our network.
async function assertPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http(s) links are supported");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("Link points to a private address");
}

async function readCapped(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}

const decodeEntities = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url");

  if (!targetUrl) {
    return NextResponse.json({ success: false, error: "Missing url parameter" }, { status: 400 });
  }

  let current: URL;
  try {
    current = new URL(targetUrl);
  } catch {
    return NextResponse.json({ success: false, error: "Invalid URL" }, { status: 400 });
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    // Follow redirects by hand so every hop gets the private-address check.
    let response: Response;
    try {
      for (let hop = 0; ; hop++) {
        await assertPublicUrl(current);
        response = await fetch(current, {
          signal: controller.signal,
          redirect: "manual",
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; WhatsbitLinkPreview/1.0)",
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          },
        });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
          if (hop >= MAX_REDIRECTS) throw new Error("Too many redirects");
          current = new URL(location, current);
          continue;
        }
        break;
      }
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      return NextResponse.json({ success: false, error: `Failed to fetch URL (${response.status})` }, { status: 502 });
    }
    if (!(response.headers.get("content-type") || "").includes("html")) {
      return NextResponse.json({ success: false, error: "Not an HTML page" }, { status: 422 });
    }

    const html = await readCapped(response);

    const extractMeta = (key: string): string | null => {
      for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
        const name = tag.match(/\b(?:property|name)\s*=\s*(["'])(.*?)\1/i)?.[2];
        if (name?.toLowerCase() !== key) continue;
        const content = tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i)?.[2];
        if (content) return content;
      }
      return null;
    };

    const title = extractMeta("og:title") || extractMeta("twitter:title") || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
    const description = extractMeta("og:description") || extractMeta("twitter:description") || extractMeta("description") || "";
    let image = extractMeta("og:image") || extractMeta("twitter:image") || "";
    if (image) {
      try {
        image = new URL(decodeEntities(image), current).toString();
      } catch {
        image = "";
      }
    }

    return NextResponse.json({
      success: true,
      title: decodeEntities(title),
      description: decodeEntities(description),
      image,
      url: targetUrl,
    });
  } catch (err: any) {
    const blocked = /private address|Only http/.test(err?.message || "");
    if (!blocked) console.error("Link preview error:", err);
    return NextResponse.json(
      { success: false, error: err?.name === "AbortError" ? "Timed out" : err?.message || "Failed to parse metadata" },
      { status: blocked ? 403 : 500 }
    );
  }
}
