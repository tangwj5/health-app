import { NextRequest, NextResponse } from 'next/server'

export const maxDuration = 30

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'API key not configured' }, { status: 500 })

  const { imageBase64, mimeType } = await req.json()
  if (!imageBase64) return NextResponse.json({ error: 'No image provided' }, { status: 400 })

  const prompt = `你是一個收據辨識工具。請仔細閱讀這張收據圖片，列出所有購買品項。

請回傳 JSON 格式：
{
  "store": "通路名稱（若圖片中有顯示，否則填空字串）",
  "items": [
    {
      "name": "品項名稱",
      "price": 每一件的單價（台幣數字；折扣/COUPON 行填負數，如折扣 -40 元則填 -40），
      "quantity": 購買數量（整數，預設1；收據顯示 ×N 則填 N），
      "category": "食物或食物且消耗品或用品或用品且消耗品"
    }
  ]
}

重要規則：
- price 是「每一件的單價」，不是整行金額。整行金額由 price × quantity 計算。
  - 範例：收據顯示「洗衣精 $122 ×2」→ price=122、quantity=2（整行金額 $244）。
  - 範例：收據顯示「餅乾 ×7 $21」→ price=21、quantity=7（整行金額 $147）。
- quantity 是購買數量（收據上顯示的 ×N），若無標示填 1。
- 折扣、COUPON、促銷回饋請保留為獨立品項，price 填負數（例如折扣 -40 元則 price=-40, quantity=1），不要直接修改其他品項的金額。
  - 折扣行辨識特徵：品項名稱含「折」「優惠」「回饋」「活動」「COUPON」「促銷」「贈」「特惠」，或與商品同名但後綴買N送M、買N優惠等促銷說明（例如「進口馬鈴薯 買二粒」→ price=-8，category=用品）。

分類規則（四選一，必須完全一致）：
- 食物：食品、飲料、生鮮、零食、即食品等食物類
- 食物且消耗品：需定期補充的食品，如橄欖油、蛋白粉、保健飲品、寵物飼料等
- 用品：衣物、電器、袋費、服務費、COUPON折扣等非消耗性品項
- 用品且消耗品：清潔劑、洗碗精、衛生紙、洗髮精、護膚品、藥品等定期補充的日用品

只回傳 JSON，不要其他文字或 markdown 格式。`

  const body = JSON.stringify({
    contents: [{ parts: [
      { text: prompt },
      { inlineData: { mimeType: mimeType || 'image/jpeg', data: imageBase64 } },
    ]}],
  })

  let res: Response | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 1500 * attempt))
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${apiKey}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
    )
    if (res.ok || res.status !== 503) break
  }

  if (!res || !res.ok) {
    const status = res?.status ?? 500
    const errText = res ? await res.text() : '無法連線'
    const userMsg = status === 503
      ? 'AI 辨識服務目前流量過高，請稍後再試'
      : `掃描失敗（${status}），請稍後再試`
    return NextResponse.json({ error: userMsg, detail: errText }, { status: 500 })
  }

  const data = await res.json()
  const text: string = data.candidates?.[0]?.content?.parts?.[0]?.text || ''

  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) return NextResponse.json({ error: '無法解析回應' }, { status: 500 })

  try {
    const parsed = JSON.parse(jsonMatch[0])
    return NextResponse.json(parsed)
  } catch {
    return NextResponse.json({ error: '回應格式錯誤' }, { status: 500 })
  }
}
