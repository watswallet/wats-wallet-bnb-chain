// LCX teklifini Takas ekraninin BEKLEDIGI bicime (SwapData) esler -- saf modul: ag yok, chrome yok.
//
// Swap.vue saglayiciyi bilmez; `expectedOutput`, `exchangeRate`, `priceImpact`, `estimatedGasFee.totalCost`
// ve `depthGateWarning` okur (TON/ATS satis yollariyla AYNI sozlesme). Bu modul o alanlari uretir ve
// yanina `lcxQuote` ekler; `lcxQuote` yurutmeye (Gorev 7) AYNEN geri gelir ve imzalanacak islemin
// dogrulayicisina (routerGuard) beklenen degerleri verir.
//
// ONDALIKLAR CAGIRANDAN GELIR (R3), LCX yanitindan DEGIL: arka plan token ondaliklarini zincirden okur ve
// buraya acikca verir. Gosterim (expectedOutput, minimumReceived, kur) YALNIZ bu ondaliklarla bicimlenir -- yanlis/oyunlu
// bir ondalik, gosterilen cikti miktarini kat kat yanlis yapardi ve kullanici o rakama bakarak onay verirdi.
// Yanitin `input.decimals` / `output.decimals` alanlari YALNIZ TUTARLILIK denetimidir (R18): tam sayi olarak geliyorlarsa
// cagirandaki ondaliga esit olmak zorundadir, degilse teklif reddedilir. Boylece zincir okumasi sessizce 18'e dustugunde
// (6 ondalikli token icin amountIn 10^12 kat buyur ve sunucu onu aynen yansitir) imzalanacak teklif kurulmaz. Alan yoksa
// ya da tam sayi degilse denetim atlanir (LCX bunlari hep gondermeyebilir); gosterim yine cagirandan gelir.
//
// YANIT, CAGIRANIN GONDERDIGIYLE BIRE BIR ORTUSMEK ZORUNDADIR (R14). Cagiran LCX'e gonderdigi chainId, tokenIn,
// tokenOut ve ham amountIn'i buraya geri verir; yanittaki chainId, input.token, output.token ve input.amount
// bunlardan biri bile farkliysa teklif REDDEDILIR. Aksi halde ekran kullanicinin yazmadigi bir tutar icin cikti ve
// kur gosterirdi; ustelik `lcxQuote.amountIn` ayni guvenilmez yanittan gelirse routerGuard calldata'yi o degerle
// karsilastirir ve uyusmazligi YAKALAYAMAZ. `lcxQuote` bu yuzden cagiranin degerlerini tasir, yanitinkini degil.
//
// IMZALANACAK ALT SINIR KULLANICININ KAYMASINA BAGLIDIR (C1). `lcxQuote.minOut` LCX'ten gelir ve routerGuard calldata'nin
// minAmountOut'unu YALNIZ ona karsi denetler; tek basina guvenilmez bir sayidir. Bu yuzden yanit ancak su kosullarla kabul edilir:
//   output.amount > 0,  minOut > 0,  minOut >= floor(output.amount * (10000 - slippageBps) / 10000)  ve  minOut <= output.amount
// `slippageBps` cagiranin LCX'e GONDERDIGI (kullanicinin) kaymadir; minOut HER turde (swap, stable, rwa) son teklifin
// `quote.output.minimumAmount` degeridir: imzalanan calldata'nin en az ciktisi, yani gosterilen = zorlanan. floor LCX'in kendi
// yuvarlamasidir (dort fikstur de tam sinirda). Kosul tutmazsa bad_quote (yedek yol).
// KAYMA KURALI (I1, yurutmeyle AYNI): `lcxQuote.slippageBps` HER turde son teklifin `quote.slippageBps` degeridir = /v1/build parametresi
// (LCX build'i yalniz teklifin ISTENEN kaymasini kabul eder); en az 1 ve kullanicinin istediginden genis olamaz. Ayni iki kural
// yurutmede assertLcxQuoteMatches'te (calls.js) `lcxQuote.amountOut` ile tekrar uygulanir.
// OTURTMA KURALLARI (spec 4.2.2; hepsi bad_quote, bu sirayla; "tam sayi" = JSON sayisi: sayisal DIZE ('69', '0x45', ' 5 ') tam sayi sayilmaz, cunku oturtma dongusu
// (client.js requoteTarget) dizeyi yok sayip yeniden teklif ISTEMEZ ve gevsek ilk cevabi kabul etmek bu kuralin isi olmaz, K3): (1) quote.slippageBps tam sayi, 1 <= B <= kullanicinin bps'i; (2) stable -> data.stablecoin,
// rwa -> data.rwa nesne olmali (swap'ta aranmaz); (3) blok.slippageBps tam sayi, 1 <= A <= B; (4) blok.minOut ondalik dize ve >= quote.output.minimumAmount
// (blok imzalanan degerden ASLA gevsek degildir ve onun yerine gecmez); (5) minOut = quote.output.minimumAmount; (6) C1 (alt sinir ve minOut <= output.amount); (7) tolerans
// satiri min(kullanicinin yuzdesi, B / 100). Tek istisna sirada: (5)'in AYRISTIRMASI (output.minimumAmount ondalik dize degilse alan 'output.minimumAmount') kural 4 o degere
// ihtiyac duydugu icin (2)'den ONCE yapilir; kural kararlari yukaridaki sirayladir. LCX uyguladigi kaymayi dusurmus olabilir (blok A < B): bu durumda teklifin kendisi yeniden istenir (client.js fetchLcxQuote oturtma
// dongusu); sinir dolup oturmayan teklif de AYNI kurallarla dogrulanip kabul edilir (K4). Bu modul saftir: dongu burada degil, ilk gevsek cevabi da kabul eder.
// `lcxQuote.routeHops` (quote.routes[].hops toplami, 1..LCX_ROUTE_HOPS_MAX; yoksa ya da bozuksa null) ve `lcxQuote.usdIn` (quote.usdValueIn, sonlu ve >= 0;
// yoksa null) ucret onizlemesinin gaz tahmini girdileridir: bilgi amaclidir, hicbir kabul kararina girmez ve hicbir zaman firlatmaz.
//
// RWA (hisse) teklifi `lcxQuote.rwa` tasir (Bolum 2, Gorev 5): { issuer, marketOpen, refDeviationBps, referenceUsd, symbol, underlying }.
// `issuer` LCX'in `data.rwa.asset.issuer` adidir, sunucudaki normallestirmeyle (normalizeLcxIssuer) ayni kimlige cevrilir; arka plan onu
// katalog satirinin ihraccisiyla eslestirir ve ilk alim kapisi bu kimlikle sorulur. Normallestirilemezse null (eslesme onu reddeder).
// Diger alanlar BILGI amaclidir (ekran gosterimi): sonlu sayi / boolean / dize degilse null, uydurma deger yazilmaz; karar girdisi degildir.
//
// Bozuk ya da uyusmayan LCX yaniti `LcxUnavailableError('bad_quote')` firlatir (`field` hangi alan oldugunu soyler):
// cagiran yedek yola duser, yarim ya da uydurma bir teklif ekrana ASLA yazilmaz. Cagiranin kendi hatasi
// (eksik/gecersiz secenek) TypeError'dur ve yanit hatasi gibi gizlenmez.

import { formatUnits, getAddress } from 'ethers'
import { LcxUnavailableError } from './client.js'
import { normalizeLcxIssuer } from '../tokenizedStocks'

const KINDS = new Set(['swap', 'stable', 'rwa'])
const DECIMAL_RE = /^\d+$/

function bad(field) {
    const err = new LcxUnavailableError('bad_quote')
    err.field = field
    err.message = `${err.message} (${field})`
    return err
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Ham token miktari: ondalik dizge (ya da guvenli tam sayi) -> ondalik dizge.
function rawAmount(value, field) {
    const s = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : value
    if (typeof s !== 'string' || !DECIMAL_RE.test(s)) throw bad(field)
    return s
}

function toInt(value, field) {
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
    if (!Number.isInteger(n) || n < 0) throw bad(field)
    return n
}

function toAddress(value, field) {
    try {
        return getAddress(value)
    } catch {
        throw bad(field)
    }
}

function checkDecimals(value, name) {
    if (!Number.isInteger(value) || value < 0 || value > 255) {
        throw new TypeError(`lcxSwapData: ${name} gecerli bir ondalik sayisi olmali`)
    }
}

// Cagiranin LCX'e gonderdigi adres: LCX bicimi (0x + 40 hane). '0x0' kisaltmasi burada KABUL EDILMEZ; cagiran
// toLcxToken'dan gecirmis olmali (yanittaki native adres tam sifir adrestir).
function callerAddress(value, name) {
    if (typeof value === 'string') {
        try {
            return getAddress(value)
        } catch {
            // asagidaki TypeError
        }
    }
    throw new TypeError(`lcxSwapData: ${name} gecerli bir adres olmali (LCX bicimi)`)
}

// Cagiranin LCX'e gonderdigi ham tutar: ondalik dizge ya da bigint -> normalize ondalik dizge.
function callerAmount(value) {
    const s = typeof value === 'bigint' && value >= 0n ? value.toString() : value
    if (typeof s !== 'string' || !DECIMAL_RE.test(s)) {
        throw new TypeError('lcxSwapData: amountIn negatif olmayan ham tam sayi dizgesi (ya da bigint) olmali')
    }
    return BigInt(s).toString()
}

// Teklifin sicrama sayisi ust siniri; gas.js LCX_GAS_MAX_HOPS ile AYNI deger (burada gas.js import edilmez; parite testi mapQuote.test.js'te).
export const LCX_ROUTE_HOPS_MAX = 64

// kind -> teklifteki zorunlu blok adi; swap'ta blok yoktur ve aranmaz.
const BLOCK_OF = { stable: 'stablecoin', rwa: 'rwa' }

// quote.routes[].hops toplami; routes yok / dizi degil / bir hops dizi degil / toplam 1..LCX_ROUTE_HOPS_MAX disi -> null (ASLA firlatmaz).
function routeHopsOf(q) {
    if (!Array.isArray(q.routes)) return null
    let total = 0
    for (const route of q.routes) {
        if (!isObject(route) || !Array.isArray(route.hops)) return null
        total += route.hops.length
    }
    return Number.isInteger(total) && total >= 1 && total <= LCX_ROUTE_HOPS_MAX ? total : null
}

// quote.usdValueIn: sonlu ve >= 0 bir sayi degilse null.
const usdInOf = (q) => (typeof q.usdValueIn === 'number' && Number.isFinite(q.usdValueIn) && q.usdValueIn >= 0 ? q.usdValueIn : null)

const finiteOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const stringOrNull = (v) => (typeof v === 'string' && v !== '' ? v : null)

// `lcxQuote.rwa`: data.rwa'dan. referenceUsd = referenceOut?.usd ?? referenceIn?.usd ?? null (cikis tarafi referansi once).
function rwaInfo(rwa) {
    const asset = isObject(rwa.asset) ? rwa.asset : {}
    return {
        issuer: normalizeLcxIssuer(asset.issuer),
        marketOpen: typeof rwa.marketOpen === 'boolean' ? rwa.marketOpen : null,
        refDeviationBps: finiteOrNull(rwa.refDeviationBps),
        referenceUsd: finiteOrNull(rwa.referenceOut?.usd ?? rwa.referenceIn?.usd ?? null),
        symbol: stringOrNull(asset.symbol),
        underlying: stringOrNull(asset.underlying),
    }
}

// Rakam gosterimi: sonlu degilse (0'a bolme, gecersiz miktar) NaN/Infinity yazilmaz.
const fixed6 = (n) => (Number.isFinite(n) ? n.toFixed(6) : '0')

/**
 * Kullanicinin kaymasiyla izin verilen en gevsek alt sinir: floor(amountOut * (10000 - slippageBps) / 10000).
 * calls.js assertLcxQuoteMatches yurutmede AYNI fonksiyonu kullanir (teklif ve yurutme tek kural).
 * @param {bigint} amountOut  > 0
 * @param {number} slippageBps tam sayi, 1..9999
 * @returns {bigint}
 */
export function lcxMinOutFloor(amountOut, slippageBps) {
    return (amountOut * BigInt(10000 - slippageBps)) / 10000n
}

/** Kullanicinin (LCX'e gonderilen) kaymasi: 1..9999 tam sayi bps. */
export const isUserSlippageBps = (v) => Number.isInteger(v) && v >= 1 && v < 10000

/**
 * @param {object} data    sunucunun /lcx/quote `data`si (LCX'in ham data'si)
 * @param {{ kind: 'swap'|'stable'|'rwa', chainId: number, tokenIn: string, tokenOut: string, amountIn: string|bigint,
 *   inDecimals: number, outDecimals: number, slippagePercent: number|string, slippageBps: number, nativeSymbol: string }} opts
 *   chainId, tokenIn (LCX bicimli adres), tokenOut, amountIn (ham ondalik dizge) ve slippageBps (kullanicinin kaymasi, bps)
 *   LCX'e GONDERILEN degerlerdir; yanit bunlarla bire bir eslesmek (kayma: asmamak) zorundadir. inDecimals/outDecimals zincirden
 *   okunan gercek ondaliklardir (yanittaki decimals varsa bunlarla ESIT olmalidir: R18).
 * @returns {object} SwapData + `routerType: { name: 'lcx' }` + `lcxQuote`
 * @throws {LcxUnavailableError} bozuk ya da cagiranin gonderdigiyle uyusmayan LCX yaniti (reason 'bad_quote', `field`:
 *   'chainId' | 'input.token' | 'output.token' | 'input.amount' | 'output.amount' | 'output.minimumAmount' | 'minOut' | 'slippageBps' |
 *   'stablecoin' | 'rwa' | 'stablecoin.slippageBps' | 'rwa.slippageBps' | 'stablecoin.minOut' | 'rwa.minOut' | ...)
 * @throws {TypeError} cagiran hatasi (kind, chainId, adresler, amountIn, ondaliklar, slippageBps)
 */
export function lcxSwapData(
    data,
    { kind, chainId, tokenIn, tokenOut, amountIn, inDecimals, outDecimals, slippagePercent, slippageBps: userBps, nativeSymbol } = {},
) {
    if (!KINDS.has(kind)) throw new TypeError('lcxSwapData: kind swap, stable ya da rwa olmali')
    if (!Number.isInteger(chainId) || chainId <= 0) throw new TypeError('lcxSwapData: chainId pozitif tam sayi olmali')
    const sentTokenIn = callerAddress(tokenIn, 'tokenIn')
    const sentTokenOut = callerAddress(tokenOut, 'tokenOut')
    const sentAmountIn = callerAmount(amountIn)
    checkDecimals(inDecimals, 'inDecimals')
    checkDecimals(outDecimals, 'outDecimals')
    if (!isUserSlippageBps(userBps)) throw new TypeError('lcxSwapData: slippageBps 1..9999 tam sayi olmali (LCX e gonderilen)')

    if (!isObject(data) || !isObject(data.quote)) throw bad('quote')
    const q = data.quote
    if (!isObject(q.input) || !isObject(q.output)) throw bad('input/output')

    const quoteId = q.quoteId
    if (typeof quoteId !== 'string' || quoteId === '') throw bad('quoteId')

    // R14: yanit, cagiranin gonderdigiyle bire bir ortusmeli. Biri farkliysa teklif atilir.
    if (toInt(q.chainId, 'chainId') !== chainId) throw bad('chainId')
    const respTokenIn = toAddress(q.input.token, 'input.token')
    if (respTokenIn !== sentTokenIn) throw bad('input.token')
    const respTokenOut = toAddress(q.output.token, 'output.token')
    if (respTokenOut !== sentTokenOut) throw bad('output.token')
    // Tutar BigInt olarak karsilastirilir (bicim farki -- ondeki sifir, sayi/dizge -- uyusmazlik sayilmaz, deger farki sayilir).
    if (BigInt(rawAmount(q.input.amount, 'input.amount')) !== BigInt(sentAmountIn)) throw bad('input.amount')
    const outAmountRaw = rawAmount(q.output.amount, 'output.amount')

    // R18: LCX ondaligi (varsa) cagirandaki ondalikla ayni olmali. Karsilastirma yalniz gosterimi degil, ham tutarin
    // (amountIn) hangi ondalikla uretildigini de dogrular.
    if (Number.isInteger(q.input.decimals) && q.input.decimals !== inDecimals) throw bad('input.decimals')
    if (Number.isInteger(q.output.decimals) && q.output.decimals !== outDecimals) throw bad('output.decimals')

    // Kaynak HER turde son teklifin quote'u; blok (stable / rwa) zorunlu ve imzalanan degerden ASLA gevsek degil (spec 4.2.2).
    // 1. I1: quote.slippageBps = /v1/build parametresi; en az 1 ve kullanicinin istediginden GENIS degil (yurutmeyle ayni kural).
    const slippageBps = q.slippageBps
    if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > userBps) throw bad('slippageBps')
    // 5. Imzalanan en az cikti = calldata'daki = quote.output.minimumAmount (gosterilen = zorlanan). Ayristirma burada (kural 4 degere ihtiyac duyar), karar 6'da.
    const minOutRaw = rawAmount(q.output.minimumAmount, 'output.minimumAmount')
    // 2-4. Blok: stable -> data.stablecoin, rwa -> data.rwa; swap'ta aranmaz.
    const blockName = BLOCK_OF[kind]
    if (blockName !== undefined) {
        const block = data[blockName]
        if (!isObject(block)) throw bad(blockName)
        // 3. LCX'in uyguladigi kayma istenenden (B) genis olamaz ve en az 1 olmalidir.
        const applied = block.slippageBps
        if (!Number.isInteger(applied) || applied < 1 || applied > slippageBps) throw bad(blockName + '.slippageBps')
        // 4. Blok en az ciktisi imzalanandan gevsek olamaz (yapi geregi boyle; aksi halde bozuk teklif).
        const blockMin = rawAmount(block.minOut, blockName + '.minOut')
        if (BigInt(blockMin) < BigInt(minOutRaw)) throw bad(blockName + '.minOut')
    }

    // 6. C1: alt sinir kullanicinin gordugu cikti ve istedigi kaymaya bagli; sifir cikti / sifir alt sinir kurulmaz. Ust sinir: en az cikti beklenen ciktidan buyuk
    // olamaz (bozuk ya da dusman cevap; ekran "Minimum alinan" > "Beklenen" gostermez).
    const outBig = BigInt(outAmountRaw)
    const minBig = BigInt(minOutRaw)
    if (outBig <= 0n) throw bad('output.amount')
    if (minBig <= 0n || minBig < lcxMinOutFloor(outBig, userBps) || minBig > outBig) throw bad('minOut')

    const lcxQuote = {
        kind,
        quoteId,
        // chainId, tokenIn, tokenOut ve amountIn: cagiranin gonderdigi (ve yanitla eslestigi dogrulanan) degerler.
        chainId,
        tokenIn: sentTokenIn,
        tokenOut: sentTokenOut,
        amountIn: sentAmountIn,
        // Kullanicinin gordugu cikti (expectedOutput'un ham hali): yurutme minOut sinirini bununla yeniden kurar.
        amountOut: outBig.toString(),
        minOut: minOutRaw,
        slippageBps,
        expiresAt: toInt(q.expiresAt, 'expiresAt'),
        spender: toAddress(q.spender, 'spender'),
        // Ucret onizlemesinin gaz tahmini girdileri (bilgi; kabul kararina girmez): sayi ya da null.
        routeHops: routeHopsOf(q),
        usdIn: usdInOf(q),
        ...(kind === 'rwa' ? { rwa: rwaInfo(data.rwa) } : {}),
    }

    const expectedOutput = formatUnits(outAmountRaw, outDecimals)
    // Gosterilen alt sinir, imzalanacak islemin kontrol edecegi alt sinirla AYNI degerdir (lcxQuote.minOut).
    const minimumReceived = formatUnits(minOutRaw, outDecimals)

    // Kurun girdisi kullanicinin yazdigi tutardir (R14: inDecimals olu parametre degil).
    const inNum = Number(formatUnits(sentAmountIn, inDecimals))
    const outNum = Number(expectedOutput)

    const impact = q.priceImpactPct
    const priceImpact = typeof impact === 'number' && Number.isFinite(impact) ? `${impact.toFixed(2)}%` : 'N/A%'

    // Gaz tahmini yoksa (ya da bozuksa) null: burada uydurma bir gaz rakami yazilmaz. Swap.vue null'u 0 SAYMAZ: native gaz
    // uyarisi ve MAX payi (swapReserve) bugunku ihtiyatli sabite (SWAP_GAS_FALLBACK x gaz fiyati, utils/nativeReserve.js) duser.
    let weiRaw = null
    try {
        weiRaw = rawAmount(q.gasEstimateWei, 'gasEstimateWei')
    } catch {
        weiRaw = null
    }
    const totalCost = weiRaw === null ? null : formatUnits(weiRaw, 18)
    const gasUsd = typeof q.gasFeeUSD === 'number' && Number.isFinite(q.gasFeeUSD) ? q.gasFeeUSD : null
    const estimatedGasFee = {
        totalCost,
        totalCostFormatted: totalCost === null ? null : nativeSymbol ? `${totalCost} ${nativeSymbol}` : totalCost,
        totalCostUSD: gasUsd,
        gasType: 'Estimated',
    }

    // 7. Gosterilen tolerans min(kullanicinin yuzdesi, B / 100): zorlanan en az ciktidan gevsek bir tolerans yazilmaz. Kullanicinin yuzdesi
    // sonlu bir sayi degilse (bos dize, null dahil) B / 100.
    const appliedPct = slippageBps / 100
    const pct =
        slippagePercent !== null && slippagePercent !== '' && Number.isFinite(Number(slippagePercent))
            ? Math.min(Number(slippagePercent), appliedPct)
            : appliedPct

    return {
        expectedOutput,
        slippageTolerance: `${pct.toFixed(2)}%`,
        minimumReceived,
        // V3 derinlik kapisi LCX'te yok; etki olculemediyse satir genel "olculemedi" metnini gosterir.
        depthGateWarning: false,
        priceImpact,
        liquidityProviderFee: 'N/A',
        exchangeRate: fixed6(outNum / inNum), // 1 girdi = ? cikti
        reverseExchangeRate: fixed6(inNum / outNum), // 1 cikti = ? girdi
        estimatedGasFee,
        routerType: { name: 'lcx' },
        lcxQuote,
    }
}
