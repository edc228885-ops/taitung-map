const { normalizeTown, parseColdFusionJson, postForm, sendJson } = require("./_ttgis");

module.exports = async function handler(req, res) {
  try {
    const town = normalizeTown(req.query.town);
    if (!town) return sendJson(res, 400, { ok: false, error: "缺少鄉鎮代碼" });

    const text = await postForm("https://ttgis.taitung.gov.tw/m_public/CFM2/getParcelSection.cfm", {
      TOWN: town
    });
    const rows = parseColdFusionJson(text);
    const sections = rows.map((row) => ({
      code: row.VALUE,
      name: row.KEY
    }));
    sendJson(res, 200, { ok: true, sections });
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error.message || String(error) });
  }
};
