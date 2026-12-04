// LISTE AYARI NORMALLESTIRME -- GET /lcx/stocks?v=2 yanitindaki `unreferenced` nesnesi (referanssiz hisseler, Gorev 11).
// Saf JS: chrome ve depo yok. Sunucu govdesi guvenilmez veridir; buradan gecen nesne dondurulmus, bilinen dort alanli bir kopyadir.
//
// GECERLILIK tek sartla belirlenir: duz nesne VE capUsd > 0 tam sayi. Alim tavani istemcide YALNIZ metindeki sinirin dayanagidir
// (istemcide on kontrol yok: tavani sunucunun reddi ve arka plan, unrefGuard.js admitUnrefQuote / checkUnrefExec, uygular); tavani
// bilinmeyen bir liste v2 sayilmaz (client.js eski bicime duser, referanssiz satir hic yuklenmez).
// Diger uc alan kendi tipinde degilse yalniz o alan null olur (ayari dusurmez): istemci bunlari yalniz bilgi icin tasir.
//   mode            'on' | 'sell_only'              (sunucunun alim modu; satir modu 'full' | 'sell_only' ayridir)
//   capUsd          tam sayi > 0                    (alim tavani, USD)
//   sellCapUsd      tam sayi >= 0                   (0 = satimda tavan yok)
//   maxSlippageBps  tam sayi > 0                    (sunucunun kayma ust siniri)

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const MODES = new Set(['on', 'sell_only'])

/**
 * @param {unknown} raw liste yanitindaki `unreferenced`
 * @returns {Readonly<{ mode: 'on'|'sell_only'|null, capUsd: number, sellCapUsd: number|null, maxSlippageBps: number|null }>|null}
 *   gecersizse null
 */
export function normalizeUnrefConfig(raw) {
    if (!isObject(raw)) return null
    const { mode, capUsd, sellCapUsd, maxSlippageBps } = raw
    if (!Number.isInteger(capUsd) || !(capUsd > 0)) return null
    return Object.freeze({
        mode: typeof mode === 'string' && MODES.has(mode) ? mode : null,
        capUsd,
        sellCapUsd: Number.isInteger(sellCapUsd) && sellCapUsd >= 0 ? sellCapUsd : null,
        maxSlippageBps: Number.isInteger(maxSlippageBps) && maxSlippageBps > 0 ? maxSlippageBps : null,
    })
}
