# 台東地籍多點導航網站部署

這個版本可以部署成公開網站。前端放在 `public/index.html`，後端 API 放在 `api/`，資料來源是台東地籍導航通：

- `/api/sections`：查詢鄉鎮地段清單
- `/api/parcel`：查詢指定地號，取得地籍通回傳中心點並轉成 WGS84 經緯度

## 建議部署方式：Vercel

1. 到 https://vercel.com 建立帳號。
2. 建立一個新的 GitHub repository，放入本資料夾內容。
3. 在 Vercel 選擇 `Add New Project`，匯入該 repository。
4. Framework Preset 選 `Other` 或維持自動偵測。
5. Deploy。

部署完成後，公開網址會像：

```text
https://your-project-name.vercel.app
```

## 本機測試

如果要用本機代理測試，可以執行：

```powershell
.\start-local-server.bat
```

然後開啟：

```text
http://127.0.0.1:8789/taitung_multi_parcel_navigation_fixed.html
```

## 為什麼不能只用 GitHub Pages

GitHub Pages 只能提供靜態檔案，瀏覽器會因 CORS 擋住直接連線到台東地籍導航通的查詢端點。這個專案需要 `/api` 代理，所以要部署到 Vercel、Netlify Functions、Cloudflare Workers 或其他支援後端函式的平台。
