// Streams media that contacts send us. Twilio stores inbound WhatsApp media behind HTTP Basic auth
// (https://api.twilio.com/.../Media/ME...), so the browser can't load those URLs directly; the chat
// UI points <img>/<video>/<audio>/document links here instead (see getMediaUrl in app/page.tsx).
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const url = searchParams.get("url");

    if (!url) {
      return new Response("Missing url parameter", { status: 400 });
    }

    // Only proxy Twilio media URLs, so this can't be used to fetch arbitrary hosts with our credentials.
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return new Response("Invalid url parameter", { status: 400 });
    }
    if (target.protocol !== "https:" || target.hostname !== "api.twilio.com") {
      return new Response("Unauthorized proxy target", { status: 403 });
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;

    if (!accountSid || !authToken) {
      return new Response("Twilio credentials not configured", { status: 500 });
    }

    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString("base64");

    // Twilio answers with a redirect to a short-lived signed URL; fetch follows it and drops the
    // Authorization header on the cross-origin hop.
    const response = await fetch(target, {
      headers: { Authorization: `Basic ${credentials}` },
    });

    if (!response.ok || !response.body) {
      return new Response(`Failed to fetch media from Twilio: ${response.status} ${response.statusText}`, {
        status: response.status === 200 ? 502 : response.status,
      });
    }

    const headers = new Headers({
      "Content-Type": response.headers.get("content-type") || "application/octet-stream",
      // Media for a given SID never changes; keep it out of shared caches since it's customer content.
      "Cache-Control": "private, max-age=86400",
    });
    const length = response.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    const disposition = response.headers.get("content-disposition");
    if (disposition) headers.set("Content-Disposition", disposition.replace(/^attachment/i, "inline"));

    return new Response(response.body, { headers });
  } catch (error: any) {
    console.error("Media proxy error:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
}
