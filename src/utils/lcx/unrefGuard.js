// REFERANSSIZ HISSE PARA YOLU CEKIRDEGI (Gorev 14; spec 5.3). SAF modul: ICE AKTARMA YOK (ethers, chrome, ag yok), tutarlar ham tam sayi
// dizeleri ve BigInt ile karsilastirilir. background.js (Gorev 15) imza atilip atilmayacagina BURADAKI kararlarla bakar; bu yuzden her kural
// KAPALI-BASARISIZDIR: bozuk, eksik ya da beklenmedik bicim "izin ver" degil "reddet" sonucu verir.
//
// Neden ayri bir modul: referanssiz hissede (LCX'in Chainlink referansi yok) korumayi SUNUCU uygular (lcxUnreferenced.js); ama kullanici
// penceresi guvenilmez ve sunucu yanitinin gelip gelmedigi arka planin kendi kararidir. Arka plan:
//   - TEKLIF ANI  (admitUnrefQuote): teklif referanssiz mi (imza kurali), sunucunun guard blogu gecerli mi, odeme stable mi, kayma blok
//     tavanini asiyor mu, tutar tavani asiyor mu; gecerliyse yurutmede karsilastirilacak 7 alanli KAYIT ve pencereye giden GOSTERIM.
//   - YURUTME ANI (checkUnrefExec): pencerenin gonderdigi teklif kayitla bire bir esit mi (ele gecirilmis pencere zincir ustu tabani
//     gevsetemesin), tavan, ve (yalniz imza) kullanicinin uyari onayi.
// KAPSAM: bu kontroller SWAP ve ATS ucret teklifi yolunda bayat ya da degistirilmis bir hisse teklifini durdurur. Rastgele islem
// gonderebilen bir pencereye karsi SINIR DEGILDIR: o yetenek bu ozellikten bagimsiz olarak vardir (genel gonderim / imza yollari).
//
// GOSTERIM: pencere guard'i DEGIL ondan turetilen alti alanli GOSTERIMI alir (buildUnrefDisplay: side, capUsd, market, devBps, costBps,
// warnings; v / usd / maxSlippageBps gitmez). Pencere tarafi (motor) bu guvenilmez gosterimi parseUnrefDisplay ile dogrular. Alti alanin
// kurallari TEK ic fonksiyondadir (parseShownFields): parseUnrefGuard da onu cagirir, boylece guard ile gosterim kurali ayrismaz.
//
// IMZA KURALI (isUnreferencedQuote): HAM `data` uzerinde. `data.guard` varsa ya da `rwa.refDeviationBps` sonlu SAYI degilse teklif
// referanssiz sayilir; satirdaki `referenced` bayragina guvenilmez. Referanssiz sayilip da gecerli blok yoksa LCX_UNAVAILABLE.

const SIDES = new Set(['buy', 'sell'])
const WARNINGS = new Set(['band', 'cost', 'no_impact', 'no_market'])
// Hisse ondaligi sunucuda 0..36 (lcxUnreferenced.js); odeme tokeni icin de ayni ust sinir: 10n ** BigInt(buyuk sayi) bellegi sisirmesin.
const MAX_DECIMALS = 36
// Blok kayma tavaninin ust siniri: sunucu ayarinin araligi (LCX_UNREF_MAX_SLIPPAGE_BPS 1..2000). Ustundeki deger en az cikti tabanini
// (alimda floor(amountOut * (10000 - maxSlippageBps) / 10000)) sifira ya da eksiye indirirdi.
const MAX_GUARD_SLIPPAGE_BPS = 2000
// Native coin gosterimleri (utils/nativeAsset.js ile ayni kume; ICE AKTARMA yasak oldugu icin burada yinelenir).
const NATIVE_ADDRESSES = new Set([
    '0x0',
    '0x0000000000000000000000000000000000000000',
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
])

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isSide = (v) => SIDES.has(v)
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)
const isNonNegativeInt = (v) => Number.isInteger(v) && v >= 0
const validDecimals = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_DECIMALS
// Tek nesne argumanli karar / dogrulama fonksiyonlari null ya da nesne olmayan argumanla FIRLATMAZ: arguman bos sayilir ve kapali-basarisiz
// sonuc doner. ISTISNA: iki kurucu (buildUnrefRecord, buildUnrefDisplay) DOGRULANMIS girdi bekler (admitUnrefQuote onlari guard ve teklif
// kontrollerinden sonra cagirir) ve bu sozun disindadir: bozuk girdiyle firlatabilirler.
const optionsOf = (v) => (isObject(v) ? v : {})

/**
 * Ham tutari normal ondalik dizeye cevirir: '007' / 7n / 7 -> '7'. Negatif, ondalikli, '0x10', bos, bosluklu, guvenli olmayan sayi,
 * nesne ve baska her sey null (BigInt hicbir yerde bozuk girdiyle firlatmaz).
 * @param {unknown} v
 * @returns {string|null}
 */
export function normalizeRawAmount(v) {
    if (typeof v === 'bigint') return v >= 0n ? v.toString() : null
    if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? String(v) : null
    if (typeof v === 'string' && /^[0-9]+$/.test(v)) return BigInt(v).toString()
    return null
}

// Iki ham tutar normallesince esit mi? Biri bozuksa false.
function sameRawAmount(a, b) {
    const x = normalizeRawAmount(a)
    return x !== null && x === normalizeRawAmount(b)
}

/**
 * IMZA KURALI: teklif referanssiz mi? HAM `data` verilir (lcxSwapData degil: o saf kalir ve blogu tasimaz).
 * Nesne degilse true; `guard` anahtari varsa (null / bos dahil) true; aksi halde `data.rwa.refDeviationBps` sonlu number degilse
 * (yok, null, dize, NaN, Infinity; `rwa` yoksa da) true. -26.66 ve 0 referansli (false).
 * @param {unknown} data
 * @returns {boolean}
 */
export function isUnreferencedQuote(data) {
    if (!isObject(data)) return true
    if (data.guard !== undefined) return true
    return !isFiniteNumber(data.rwa?.refDeviationBps)
}

/**
 * @typedef {{ v: 1, side: 'buy'|'sell', usd: number, capUsd: number, maxSlippageBps: number,
 *   market: { usd: number, updatedAt: number|null }|null, devBps: number|null, costBps: number|null,
 *   warnings: Array<'band'|'cost'|'no_impact'|'no_market'> }} UnrefGuard
 * @typedef {{ side: 'buy'|'sell', capUsd: number, market: { usd: number, updatedAt: number|null }|null,
 *   devBps: number|null, costBps: number|null, warnings: string[] }} UnrefDisplay
 */

// ALTI ORTAK ALAN (side, capUsd, market, devBps, costBps, warnings): sunucunun guard blogu ve pencerenin gosterimi AYNI kurallarla
// dogrulanir; kural metni yalniz burada durur (parseUnrefGuard ve parseUnrefDisplay cagirir). Gecerliyse bu alti alani bu sirayla,
// ham nesneden bagimsiz TAZE ve DONMAMIS degerlerle dondurur (`market` ve `warnings` kopya); degilse null.
//   side 'buy' | 'sell' ve ham side ona esit; capUsd tam sayi >= 0; market null | { usd sonlu > 0, updatedAt sonlu | null };
//   devBps / costBps null | sonlu; warnings dizisi band | cost | no_impact | no_market altkumesi.
//   ALIMDA ayrica market, devBps, costBps null DEGIL ve warnings BOS (sunucu alimda bunlari ancak hepsi varken gecirir).
function parseShownFields(raw, side) {
    if (!isSide(side) || !isObject(raw) || raw.side !== side) return null
    if (!isNonNegativeInt(raw.capUsd)) return null

    let market = null
    if (raw.market !== null) {
        const m = raw.market
        if (!isObject(m) || !isFiniteNumber(m.usd) || !(m.usd > 0)) return null
        if (m.updatedAt !== null && !isFiniteNumber(m.updatedAt)) return null
        market = { usd: m.usd, updatedAt: m.updatedAt }
    }
    for (const bps of [raw.devBps, raw.costBps]) {
        if (bps !== null && !isFiniteNumber(bps)) return null
    }
    if (!Array.isArray(raw.warnings) || !raw.warnings.every((w) => WARNINGS.has(w))) return null

    if (side === 'buy' && (market === null || raw.devBps === null || raw.costBps === null || raw.warnings.length !== 0)) return null

    return { side, capUsd: raw.capUsd, market, devBps: raw.devBps, costBps: raw.costBps, warnings: [...raw.warnings] }
}

/**
 * Sunucunun `guard` blogunu dogrular (sozlesme: server/utils/lcxUnreferenced.js buildGuard). Gecerliyse DONMUS, ham nesneden bagimsiz
 * bir kopya dondurur (yalniz bilinen 9 anahtar); degilse null. Kendi uc kurali: v === 1; usd sonlu >= 0; maxSlippageBps tam sayi 1..2000
 * (sunucu ayarinin araligi).
 * Geri kalan alti alanin kurallari parseShownFields'tadir (parseUnrefDisplay ile ortak).
 * @param {unknown} raw
 * @param {{ side: 'buy'|'sell' }} opts null / nesne olmayan secenek bos sayilir (sonuc null)
 * @returns {Readonly<UnrefGuard>|null}
 */
export function parseUnrefGuard(raw, opts) {
    const { side } = optionsOf(opts)
    if (!isObject(raw) || raw.v !== 1) return null
    if (!isFiniteNumber(raw.usd) || raw.usd < 0) return null
    if (!Number.isInteger(raw.maxSlippageBps) || raw.maxSlippageBps < 1 || raw.maxSlippageBps > MAX_GUARD_SLIPPAGE_BPS) return null

    const shown = parseShownFields(raw, side)
    if (shown === null) return null

    return Object.freeze({
        v: 1,
        side: shown.side,
        usd: raw.usd,
        capUsd: shown.capUsd,
        maxSlippageBps: raw.maxSlippageBps,
        market: shown.market === null ? null : Object.freeze(shown.market),
        devBps: shown.devBps,
        costBps: shown.costBps,
        warnings: Object.freeze(shown.warnings),
    })
}

/**
 * Pencerenin aldigi GUVENILMEZ gosterimi dogrular (arka planin buildUnrefDisplay ciktisi; guard degil). Gecerliyse tam alti anahtarli
 * (side, capUsd, market, devBps, costBps, warnings; bu sirayla) TAZE ve DONMAMIS bir nesne dondurur (`market` ve `warnings` kopya);
 * degilse null. Alti alanin disindaki anahtarlar (guard'in v / usd / maxSlippageBps'i dahil) yok sayilir ve kopyalanmaz. Kurallar guard'in
 * ayni alanlarinkiyle ESITTIR (parseShownFields); istegin yonu `side` ile verilir.
 * @param {unknown} raw
 * @param {{ side: 'buy'|'sell' }} opts null / nesne olmayan secenek bos sayilir (sonuc null)
 * @returns {UnrefDisplay|null}
 */
export function parseUnrefDisplay(raw, opts) {
    return parseShownFields(raw, optionsOf(opts).side)
}

/**
 * Tavan asildi mi? Alimda `amountIn` (odenen stable), satimda `amountOut` (alinan stable) kiyaslanir:
 * BigInt(tutar) > BigInt(capUsd) * 10n ** BigInt(stableDecimals).
 * Sira (kapali-basarisiz): gecersiz yon ya da capUsd tam sayi >= 0 degil -> true; SATIMDA capUsd === 0 -> false (tavan yok, tutara bakilmaz);
 * gecersiz stableDecimals ya da tutar -> true. Argumanin kendisi null / nesne degilse bos sayilir (sonuc true).
 * @param {{ side: 'buy'|'sell', capUsd: number, amountIn: unknown, amountOut: unknown, stableDecimals: number }} p
 * @returns {boolean}
 */
export function unrefCapExceeded(p) {
    const { side, capUsd, amountIn, amountOut, stableDecimals } = optionsOf(p)
    if (!isSide(side) || !isNonNegativeInt(capUsd)) return true
    if (side === 'sell' && capUsd === 0) return false
    if (!validDecimals(stableDecimals)) return true
    const amount = normalizeRawAmount(side === 'buy' ? amountIn : amountOut)
    if (amount === null) return true
    return BigInt(amount) > BigInt(capUsd) * 10n ** BigInt(stableDecimals)
}

/**
 * Teklif kaydindaki `unref` nesnesi (rwaQuoteMemory'e gider): tam 7 alan, tutarlar normallesmis dize. Girdiler admitUnrefQuote'ta
 * dogrulanmis olmalidir; bozuk bir tutar null kalir ve isValidRecord kaydi reddeder.
 * @param {{ guard: UnrefGuard, lcxQuote: { quoteId: string, amountIn: unknown, amountOut: unknown, minOut: unknown, slippageBps: number } }} p
 */
export function buildUnrefRecord({ guard, lcxQuote }) {
    return {
        capUsd: guard.capUsd,
        side: guard.side,
        quoteId: lcxQuote.quoteId,
        amountIn: normalizeRawAmount(lcxQuote.amountIn),
        amountOut: normalizeRawAmount(lcxQuote.amountOut),
        minOut: normalizeRawAmount(lcxQuote.minOut),
        slippageBps: lcxQuote.slippageBps,
    }
}

// Kayit gecerli mi? (7 alanin hepsi bicimce dogru.) Eksik / bozuk kayit hicbir yerde "gecer" sayilmaz.
function isValidRecord(rec) {
    return (
        isObject(rec) &&
        isNonNegativeInt(rec.capUsd) &&
        isSide(rec.side) &&
        typeof rec.quoteId === 'string' &&
        rec.quoteId !== '' &&
        normalizeRawAmount(rec.amountIn) !== null &&
        normalizeRawAmount(rec.amountOut) !== null &&
        normalizeRawAmount(rec.minOut) !== null &&
        Number.isInteger(rec.slippageBps) &&
        rec.slippageBps >= 1
    )
}

/**
 * Pencereye giden gosterim (yalniz ekran icindir, hicbir karar buna dayanmaz): guard'in taze kopyasi, donmus degil, guard ile bagi yok.
 * Pencere tarafi onu parseUnrefDisplay ile dogrular. Girdi parseUnrefGuard ciktisi olmalidir (dogrulanmis girdi; bozuk girdi icin sozlesme yok).
 * @param {UnrefGuard} guard parseUnrefGuard ciktisi
 * @returns {UnrefDisplay}
 */
export function buildUnrefDisplay(guard) {
    return {
        side: guard.side,
        capUsd: guard.capUsd,
        market: guard.market === null ? null : { usd: guard.market.usd, updatedAt: guard.market.updatedAt },
        devBps: guard.devBps,
        costBps: guard.costBps,
        warnings: [...guard.warnings],
    }
}

/**
 * Kullanici onayinin beklenen degeri: '<chainId>:<hisse kucuk harf>:<yon>'. Anahtar HISSE ve YON basinadir (baska hisse / yon icin
 * verilen onay gecmez). Bozuk girdi (null / nesne olmayan arguman dahil) null (cagiran null'i "onay yok" sayar, asla eslesme saymaz).
 * @param {{ chainId: number, stockAddress: string, side: 'buy'|'sell' }} p
 * @returns {string|null}
 */
export function unrefAckValue(p) {
    const { chainId, stockAddress, side } = optionsOf(p)
    if (!Number.isSafeInteger(chainId) || chainId <= 0) return null
    if (typeof stockAddress !== 'string' || stockAddress === '' || stockAddress.includes(':')) return null
    if (!isSide(side)) return null
    return `${chainId}:${stockAddress.toLowerCase()}:${side}`
}

// Odeme tokeni kullanilabilir mi? Referanssiz hissede odeme STABLE olmali: native (isaret, sifir adres, 0xEeee...) ya da adresi olmayan
// satir, ve ondaligi 0..36 tam sayi olmayan satir kullanilamaz.
function usablePay(pay) {
    if (!isObject(pay) || pay.native === true) return false
    if (typeof pay.address !== 'string') return false
    const address = pay.address.trim().toLowerCase()
    if (address === '' || NATIVE_ADDRESSES.has(address)) return false
    return validDecimals(pay.decimals)
}

/**
 * TEKLIF ANI karari. Donus:
 *   null                       -> teklif referansli: bu kural uygulanmaz (cagiran bugunku yolla surer)
 *   { ok: true, record, display } -> referanssiz ve kabul: `record` teklif kaydina (rememberRwaQuote `unref`), `display` pencereye gider
 *   { ok: false, code }        -> LCX_UNAVAILABLE (blok bozuk / odeme uygun degil / kayma blok tavanini asiyor) ya da LCX_UNREF_CAP
 * Sira: referanssiz degilse null; odeme yok / native / ondalik tam sayi degil -> LCX_UNAVAILABLE; blok gecersiz -> LCX_UNAVAILABLE;
 * lcxQuote.slippageBps tam sayi degil ya da blok maxSlippageBps'ini asiyor -> LCX_UNAVAILABLE; ALIMDA lcxQuote.minOut
 * floor(amountOut * (10000 - maxSlippageBps) / 10000)'in altinda (ya da tutarlar normallesmiyor) -> LCX_UNAVAILABLE; tavan -> LCX_UNREF_CAP;
 * kayit tutarlari normallesemiyorsa -> LCX_UNAVAILABLE. `data` HICBIR ZAMAN degistirilmez (paylasilan 18 sn onbellek nesnesi olabilir).
 * TAVAN: alimda cagiranin `amountIn`i VE (normallesiyorsa) kayda girecek `lcxQuote.amountIn` ayri ayri olculur; biri tavani asarsa
 * LCX_UNREF_CAP. Normallesmeyen `lcxQuote.amountIn` tavan sonucunu degistirmez (kayit kontrolu LCX_UNAVAILABLE der). Satimda yalniz
 * `lcxQuote.amountOut` (alinan stable) olculur. Argumanin kendisi null / nesne degilse bos sayilir (sonuc LCX_UNAVAILABLE).
 * @param {{ data: unknown, side: 'buy'|'sell', pay: object, amountIn: unknown, lcxQuote: object }} p
 *   `amountIn` istegin ham tutari (alimda odenen stable); `lcxQuote` lcxSwapData ciktisindaki teklif.
 */
export function admitUnrefQuote(p) {
    const { data, side, pay, amountIn, lcxQuote } = optionsOf(p)
    if (!isUnreferencedQuote(data)) return null
    const refuse = (code) => ({ ok: false, code })

    if (!usablePay(pay)) return refuse('LCX_UNAVAILABLE')
    const guard = parseUnrefGuard(data?.guard, { side })
    if (guard === null) return refuse('LCX_UNAVAILABLE')

    const bps = lcxQuote?.slippageBps
    if (!Number.isInteger(bps) || bps > guard.maxSlippageBps) return refuse('LCX_UNAVAILABLE')

    // ALIMDA EN AZ CIKTI (final inceleme srv-core-10): LCX'in minOut'u blok kayma tavaninin izin verdigi tabandan asagi olamaz,
    // minOut >= floor(amountOut * (10000 - maxSlippageBps) / 10000) (BigInt, normallesmis tutarlar). Sunucu kaymayi kirpar ama minOut'u
    // olcmez; burada olculmezse en kotu dolum yalniz kullanicinin kaymasiyla (en fazla %20) sinirli kalirdi. Satista bakilmaz.
    if (side === 'buy') {
        const out = normalizeRawAmount(lcxQuote.amountOut)
        const min = normalizeRawAmount(lcxQuote.minOut)
        if (out === null || min === null) return refuse('LCX_UNAVAILABLE')
        if (BigInt(min) < (BigInt(out) * BigInt(10000 - guard.maxSlippageBps)) / 10000n) return refuse('LCX_UNAVAILABLE')
    }

    const overCap = (amount) =>
        unrefCapExceeded({ side, capUsd: guard.capUsd, amountIn: amount, amountOut: lcxQuote.amountOut, stableDecimals: pay.decimals })
    // Alimda kayda giren deger lcxQuote.amountIn'dir: cagiranin tutari tavan altinda kalsa da teklifin kendi tutari tavani asamaz.
    const quotedIn = side === 'buy' ? normalizeRawAmount(lcxQuote.amountIn) : null
    if (overCap(amountIn) || (quotedIn !== null && overCap(quotedIn))) return refuse('LCX_UNREF_CAP')

    const record = buildUnrefRecord({ guard, lcxQuote })
    if (!isValidRecord(record)) return refuse('LCX_UNAVAILABLE')
    return { ok: true, record, display: buildUnrefDisplay(guard) }
}

/**
 * YURUTME ANI karari (kayit tuketilmez; 130 sn icinde tekrar ayni sinirdadir). Ilk hata kazanir; donus:
 *   null | { code: 'LCX_QUOTE_MISMATCH', field } | { code: 'LCX_UNREF_CAP' } | { code: 'LCX_UNREF_ACK' }
 * Sira: gecersiz kayit (field 'lcxQuote'), side, quoteId, amountIn (lcxQuote.amountIn VE req.amountIn kayda esit), amountOut, minOut,
 * slippageBps, payToken (stable degil), tavan, onay. Tutarlar normallestirilip karsilastirilir ('02000000' / 2000000n sahte ret uretmez);
 * minOut ve slippageBps KAYITLA ESIT olmali (pencere zincir ustu tabani gevsetemesin).
 * ONAY: yalniz LITERAL `signing === false` onayi atlar (ATS ucret teklifi imza uretmez); undefined, 'false', 0, null onay ister.
 * Argumanin kendisi null / nesne degilse bos sayilir (sonuc LCX_QUOTE_MISMATCH field 'lcxQuote').
 * @param {{ record: object, chainId: number, lcxQuote: object, req: { side: string, stockAddress: string, pay: object, amountIn: unknown },
 *   unrefAck: unknown, signing: boolean }} p
 */
export function checkUnrefExec(p) {
    const { record, chainId, lcxQuote, req, unrefAck, signing } = optionsOf(p)
    const mismatch = (field) => ({ code: 'LCX_QUOTE_MISMATCH', field })
    if (!isValidRecord(record) || !isObject(lcxQuote)) return mismatch('lcxQuote')
    const r = isObject(req) ? req : {}

    if (r.side !== record.side) return mismatch('side')
    if (lcxQuote.quoteId !== record.quoteId) return mismatch('quoteId')
    if (!sameRawAmount(lcxQuote.amountIn, record.amountIn) || !sameRawAmount(r.amountIn, record.amountIn)) return mismatch('amountIn')
    if (!sameRawAmount(lcxQuote.amountOut, record.amountOut)) return mismatch('amountOut')
    if (!sameRawAmount(lcxQuote.minOut, record.minOut)) return mismatch('minOut')
    if (lcxQuote.slippageBps !== record.slippageBps) return mismatch('slippageBps')
    if (!usablePay(r.pay)) return mismatch('payToken')

    if (unrefCapExceeded({ side: record.side, capUsd: record.capUsd, amountIn: r.amountIn, amountOut: record.amountOut, stableDecimals: r.pay.decimals })) {
        return { code: 'LCX_UNREF_CAP' }
    }

    if (signing !== false) {
        const expected = unrefAckValue({ chainId, stockAddress: r.stockAddress, side: record.side })
        if (expected === null || unrefAck !== expected) return { code: 'LCX_UNREF_ACK' }
    }
    return null
}
