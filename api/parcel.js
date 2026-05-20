const {
  normalizeTown,
  parseColdFusionJson,
  parsePointWkt,
  postForm,
  sendJson,
  splitLandNo,
  twd97ToWgs84
} = require("./_ttgis");

module.exports = async function handler(req, res) {
  try {
    const town = normalizeTown(req.query.town);
    const section = String(req.query.sect || "").trim();
    const rawLandNo = String(req.query.landNo || "").trim();
    if (!town || !section || !rawLandNo) {
      return sendJson(res, 400, { ok: false, error: "缺少鄉鎮、地段或地號" });
    }

    const { main, sub } = splitLandNo(rawLandNo);
    const text = await postForm("https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelLocal.cfm", {
      town_code: town,
      sect_code: section,
      parcel_no1: String(main),
      parcel_no2: sub === 0 ? "" : String(sub)
    });

    const rows = parseColdFusionJson(text);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return sendJson(res, 404, { ok: false, error: "地籍通查無此地號" });

    const point = parsePointWkt(row.XY_WKT);
    if (!point) return sendJson(res, 502, { ok: false, error: "地籍通回傳資料缺少中心點" });

    const center = twd97ToWgs84(point.x, point.y);
    const label = `${row.TOWN || ""}${row.SECT_NAME || ""}${row.LAND_CODE || rawLandNo}地號`;

    sendJson(res, 200, {
      ok: true,
      parcel: {
        label,
        lat: center.lat,
        lng: center.lng,
        townCode: row.TOWNCODE,
        sectionCode: row.SCNO,
        landNo8: row.LANDNO8,
        landCode: row.LAND_CODE,
        sectionName: row.SECT_NAME,
        source: "ttgis",
        ttgisUrl: `https://ttgis.taitung.gov.tw/m_public/place/${encodeURIComponent(label)}`
      },
      raw: row
    });
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error.message || String(error) });
  }
};
