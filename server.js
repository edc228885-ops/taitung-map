const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8788);
const ROOT = __dirname;

const TOWNS = {
  V01: "01", V02: "02", V03: "03", V04: "04",
  V05: "05", V06: "06", V07: "07", V08: "08",
  V09: "09", V10: "10", V11: "11", V12: "12",
  V13: "13", V14: "14", V15: "15", V16: "16"
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function sendText(res, status, text, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store"
  });
  res.end(text);
}

function normalizeTown(town) {
  if (!town) return "";
  const value = String(town).trim();
  if (TOWNS[value]) return TOWNS[value];
  return value.replace(/^V/i, "").padStart(2, "0");
}

function splitLandNo(raw) {
  const normalized = String(raw || "").trim().replace(/[－—–_/\s]+/g, "-");
  const [mainRaw, subRaw = "0"] = normalized.split("-");
  const main = Number(mainRaw.replace(/\D/g, ""));
  const sub = Number(subRaw.replace(/\D/g, ""));
  if (!Number.isFinite(main) || !Number.isFinite(sub) || main <= 0) {
    throw new Error("地號格式錯誤，請輸入 872-4 或 340 這類格式。");
  }
  return { main, sub };
}

function postForm(url, data) {
  return new Promise((resolve, reject) => {
    const payload = new URLSearchParams(data).toString();
    const req = https.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "content-length": Buffer.byteLength(payload),
        "user-agent": "Mozilla/5.0 Codex local parcel navigator",
        "referer": "https://ttgis.taitung.gov.tw/m_public/"
      },
      timeout: 15000
    }, (remoteRes) => {
      let body = "";
      remoteRes.setEncoding("utf8");
      remoteRes.on("data", (chunk) => { body += chunk; });
      remoteRes.on("end", () => {
        if (remoteRes.statusCode < 200 || remoteRes.statusCode >= 300) {
          reject(new Error(`台東地籍通回應 HTTP ${remoteRes.statusCode}`));
          return;
        }
        resolve(body);
      });
    });
    req.on("timeout", () => {
      req.destroy(new Error("台東地籍通連線逾時"));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

function parseJsonFromColdFusion(text) {
  const source = String(text || "").trim();
  try {
    return JSON.parse(source);
  } catch (_) {
    const startArray = source.indexOf("[");
    const startObject = source.indexOf("{");
    const start = [startArray, startObject].filter((x) => x >= 0).sort((a, b) => a - b)[0];
    const endArray = source.lastIndexOf("]");
    const endObject = source.lastIndexOf("}");
    const end = Math.max(endArray, endObject);
    if (start >= 0 && end > start) return JSON.parse(source.slice(start, end + 1));
    throw new Error("台東地籍通回傳內容不是 JSON");
  }
}

function parsePointWkt(wkt) {
  const match = String(wkt || "").match(/POINT\s*\(\s*([0-9.]+)\s+([0-9.]+)\s*\)/i);
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

function twd97ToWgs84(x, y) {
  const a = 6378137.0;
  const b = 6356752.314245;
  const lng0 = 121 * Math.PI / 180;
  const k0 = 0.9999;
  const dx = 250000;
  const e = Math.sqrt(1 - (b * b) / (a * a));
  const e2 = (e * e) / (1 - e * e);
  const xAdj = Number(x) - dx;
  const yAdj = Number(y);
  const m = yAdj / k0;
  const mu = m / (a * (1 - e ** 2 / 4 - 3 * e ** 4 / 64 - 5 * e ** 6 / 256));
  const e1 = (1 - Math.sqrt(1 - e ** 2)) / (1 + Math.sqrt(1 - e ** 2));
  const fp = mu
    + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu)
    + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const c1 = e2 * Math.cos(fp) ** 2;
  const t1 = Math.tan(fp) ** 2;
  const r1 = a * (1 - e ** 2) / (1 - e ** 2 * Math.sin(fp) ** 2) ** 1.5;
  const n1 = a / Math.sqrt(1 - e ** 2 * Math.sin(fp) ** 2);
  const d = xAdj / (n1 * k0);
  const lat = fp - (n1 * Math.tan(fp) / r1) * (
    d ** 2 / 2
    - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * e2) * d ** 4 / 24
    + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * e2 - 3 * c1 ** 2) * d ** 6 / 720
  );
  const lng = lng0 + (
    d
    - (1 + 2 * t1 + c1) * d ** 3 / 6
    + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * e2 + 24 * t1 ** 2) * d ** 5 / 120
  ) / Math.cos(fp);
  return { lat: lat * 180 / Math.PI, lng: lng * 180 / Math.PI };
}

function isTaiwanCoordinate(lat, lng) {
  return lat >= 21 && lat <= 26 && lng >= 119 && lng <= 123;
}

async function handleSections(reqUrl, res) {
  const town = normalizeTown(reqUrl.searchParams.get("town"));
  if (!town) return sendJson(res, 400, { ok: false, error: "缺少鄉鎮代碼" });
  const text = await postForm("https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelSection.cfm", { TOWN: town });
  const rows = parseJsonFromColdFusion(text);
  sendJson(res, 200, {
    ok: true,
    sections: rows.map((row) => ({ code: row.VALUE, name: row.KEY }))
  });
}

async function handleParcel(reqUrl, res) {
  const town = normalizeTown(reqUrl.searchParams.get("town"));
  const section = String(reqUrl.searchParams.get("sect") || "").trim();
  const rawLandNo = String(reqUrl.searchParams.get("landNo") || "").trim();
  if (!town || !section || !rawLandNo) return sendJson(res, 400, { ok: false, error: "缺少鄉鎮、地段或地號" });

  const { main, sub } = splitLandNo(rawLandNo);
  const text = await postForm("https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelLocal.cfm", {
    town_code: town,
    sect_code: section,
    parcel_no1: String(main),
    parcel_no2: sub === 0 ? "" : String(sub)
  });
  const rows = parseJsonFromColdFusion(text);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return sendJson(res, 404, { ok: false, error: "地籍通查無此地號" });

  const point = parsePointWkt(row.XY_WKT);
  if (!point) return sendJson(res, 502, { ok: false, error: "地籍通回傳資料缺少中心點" });
  const center = twd97ToWgs84(point.x, point.y);
  if (!isTaiwanCoordinate(center.lat, center.lng)) return sendJson(res, 502, { ok: false, error: "中心點轉換後不在台灣範圍" });

  sendJson(res, 200, {
    ok: true,
    parcel: {
      label: `${row.TOWN || ""}${row.SECT_NAME || ""}${row.LAND_CODE || rawLandNo}地號`,
      lat: center.lat,
      lng: center.lng,
      townCode: row.TOWNCODE,
      sectionCode: row.SCNO,
      landNo8: row.LANDNO8,
      landCode: row.LAND_CODE,
      sectionName: row.SECT_NAME,
      source: "ttgis",
      ttgisUrl: `https://ttgis.taitung.gov.tw/m_public/place/${encodeURIComponent(`${row.TOWN || ""}${row.SECT_NAME || ""}${row.LAND_CODE || rawLandNo}地號`)}`
    },
    raw: row
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (reqUrl.pathname === "/api/sections") return await handleSections(reqUrl, res);
    if (reqUrl.pathname === "/api/parcel") return await handleParcel(reqUrl, res);

    const pathname = reqUrl.pathname === "/" ? "/taitung_multi_parcel_navigation_fixed.html" : reqUrl.pathname;
    const filePath = path.resolve(ROOT, "." + pathname);
    if (!filePath.startsWith(ROOT)) return sendText(res, 403, "Forbidden");
    fs.readFile(filePath, (err, data) => {
      if (err) return sendText(res, 404, "Not found");
      const ext = path.extname(filePath).toLowerCase();
      const type = ext === ".html" ? "text/html; charset=utf-8"
        : ext === ".js" ? "application/javascript; charset=utf-8"
        : ext === ".css" ? "text/css; charset=utf-8"
        : "application/octet-stream";
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
      res.end(data);
    });
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error.message || String(error) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`台東地籍多點導航本機服務：http://127.0.0.1:${PORT}/`);
});
