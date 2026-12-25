import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import { getSession, unauthorized } from "@/lib/auth";
import { UPLOAD_DIR } from "@/lib/store";
import { detectImageType, forbiddenOrigin, verifySameOrigin } from "@/lib/security";

const MAX_FILES = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return forbiddenOrigin();
  if (!(await getSession())) return unauthorized();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Invalid upload payload" }, { status: 400 });
  }
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return Response.json({ error: "No file" }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `Max ${MAX_FILES} files at once` }, { status: 400 });
  await fs.mkdir(UPLOAD_DIR, { recursive: true, mode: 0o750 });
  const urls: string[] = [];
  for (const file of files) {
    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      return Response.json({ error: `${file.name} must be between 1B and 15MB` }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const detected = detectImageType(buf);
    if (!detected) {
      return Response.json({ error: `Invalid image file: ${file.name}` }, { status: 400 });
    }
    const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${detected.ext}`;
    await fs.writeFile(path.join(UPLOAD_DIR, name), buf, { mode: 0o640 });
    urls.push(`/uploads/${name}`);
  }
  return Response.json({ urls });
}
