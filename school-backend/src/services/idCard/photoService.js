// Best-effort download of a student photo URL into local storage.
// The ID card renderer uses html2canvas, which cannot export images from
// origins without CORS headers. Copying the photo to our own /uploads folder
// makes PDF/PNG export reliable.

const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const UPLOAD_ROOT = path.join(__dirname, "../../../uploads/id-cards");

function isPrivateIp(ip) {
  if (!net.isIP(ip)) return true;
  if (ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("127.") || ip.startsWith("10.") || ip.startsWith("192.168.")) return true;
  if (ip.startsWith("169.254.")) return true;
  if (ip.startsWith("172.")) {
    const second = Number(ip.split(".")[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:")) return true;
  return false;
}

async function assertPublicHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local")) {
    throw new Error("Private hosts are not allowed.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private addresses are not allowed.");
    return;
  }
  const addresses = await dns.lookup(host, { all: true });
  if (!addresses.length) throw new Error("Unable to resolve the photo host.");
  for (const entry of addresses) {
    if (isPrivateIp(entry.address)) throw new Error("Private addresses are not allowed.");
  }
}

function extensionFor(contentType) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("png")) return "png";
  if (type.includes("webp")) return "webp";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  return null;
}

/**
 * Downloads and stores a photo. Returns the public avatar URL or null.
 * Never throws: callers treat photos as best-effort.
 */
async function savePhotoFromUrl(tenantId, studentId, photoUrl) {
  try {
    if (!photoUrl) return null;
    let current = new URL(String(photoUrl).trim());
    let response = null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (!["http:", "https:"].includes(current.protocol)) return null;
      await assertPublicHost(current.hostname);

      response = await fetch(current.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        headers: {
          "User-Agent": "SmartSchoolERP-IDCard/1.0",
          Accept: "image/*",
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) return null;
        current = new URL(location, current);
        continue;
      }
      break;
    }

    if (!response || !response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().startsWith("image/")) return null;

    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_PHOTO_BYTES) return null;

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES) return null;

    const extension = extensionFor(contentType);
    if (!extension) return null;

    const folder = path.join(UPLOAD_ROOT, String(tenantId));
    fs.mkdirSync(folder, { recursive: true });
    for (const oldExtension of ["jpg", "png", "webp"]) {
      const oldPath = path.join(folder, `${studentId}.${oldExtension}`);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    fs.writeFileSync(path.join(folder, `${studentId}.${extension}`), buffer);
    return `/api/admin/id-cards/students/${studentId}/photo?v=${Date.now()}`;
  } catch {
    return null;
  }
}

module.exports = { savePhotoFromUrl, MAX_PHOTO_BYTES, UPLOAD_ROOT };
