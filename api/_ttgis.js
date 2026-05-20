const https = require("https");

const TOWNS = {
  V01: "01", V02: "02", V03: "03", V04: "04",
  V05: "05", V06: "06", V07: "07", V08: "08",
  V09: "09", V10: "10", V11: "11", V12: "12",
  V13: "13", V14: "14", V15: "15", V16: "16"
};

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
    throw new Error("地號格式錯誤，請輸入 872-4 或 340。");
  }
  return { main, sub };
}

function postForm(url, data) {
  return new Promise((resolve, reject) => {
    const payload = new URLSearchParams(data).toString();
    const request = https.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "content-length": Buffer.byteLength(payload),
        "user-agent": "Mozilla/5.0 Taitung parcel navigator",
        "referer": "https://ttgis.taitung.gov.tw/m_public/"
      },
      timeout: 15000
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`台東地籍通回應 HTTP ${response.statusCode}`));
          return;
        }
        resolve(body);
      });
    });
    request.on("timeout", () => request.destroy(new Error("台東地籍通連線逾時")));
    request.on("error", reject);
    request.write(payload);
    request.end();
  });
}

function parseColdFusionJson(text) {
  const source = String(text || "").trim();
  try {
    return JSON.parse(source);
  } catch (_) {
    const startArray = source.indexOf("[");
    const startObject = source.indexOf("{");
    const start = [startArray, startObject].filter((x) => x >= 0).sort((a, b) => a - b)[0];
    const end = Math.max(source.lastIndexOf("]"), source.lastIndexOf("}"));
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

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "s-maxage=300, stale-while-revalidate=86400");
  res.end(JSON.stringify(body));
}

module.exports = {
  normalizeTown,
  parseColdFusionJson,
  parsePointWkt,
  postForm,
  sendJson,
  splitLandNo,
  twd97ToWgs84
};
