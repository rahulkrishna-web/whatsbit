import { NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";

// Local-disk upload, used only when NEXT_PUBLIC_USE_LOCAL_UPLOAD=true (otherwise the chat uploads
// straight to Firebase Storage). Files land in public/uploads/, so this only suits a self-hosted
// server with a writable disk, not serverless hosting.
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const contactId = formData.get("contactId");

    if (!(file instanceof File) || typeof contactId !== "string" || !contactId) {
      return NextResponse.json({ success: false, error: "Missing file or contactId" }, { status: 400 });
    }

    // Both values end up in a filesystem path: keep only safe characters so "../" can't escape public/uploads.
    const safeContact = contactId.replace(/[^0-9A-Za-z+_-]/g, "");
    const safeName = file.name.replace(/\s+/g, "_").replace(/[^0-9A-Za-z._-]/g, "").replace(/^\.+/, "") || "file";
    if (!safeContact) {
      return NextResponse.json({ success: false, error: "Invalid contactId" }, { status: 400 });
    }

    const relativeDir = `uploads/${safeContact}`;
    const uploadDir = join(process.cwd(), "public", relativeDir);
    await mkdir(uploadDir, { recursive: true });

    const filename = `${Date.now()}_${safeName}`;
    await writeFile(join(uploadDir, filename), Buffer.from(await file.arrayBuffer()));

    // Twilio fetches the file itself, so the URL must be absolute.
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
    const protocol = request.headers.get("x-forwarded-proto") || "http";
    const publicUrl = `${protocol}://${host}/${relativeDir}/${encodeURIComponent(filename)}`;

    return NextResponse.json({ success: true, url: publicUrl });
  } catch (error: any) {
    console.error("Local upload error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
