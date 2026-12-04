// LCX SUNUCU ISTEMCISI -- eklentinin /lcx/* uclarina tek giris kapisi. Saf JS: chrome ve depo yok;
// fetch ve saat dis dunyadan verilebilir (testler `fetchImpl` ve `now` enjekte eder).
//
// Eklenti LCX'e DOGRUDAN konusmaz: API anahtari sunucudadir. Sunucu LCX'in cevabini su sozlesmeye
// yazar (server/controllers/lcxController.js):
//   teklif     200 { success: true, kind, data }
//   build      200 { success: true, tx: { to, data, value }, approval: { target } | null }
//   stablecoin 200 { success: true, chains: [{ chainId, coins: [{ address, symbol, decimals, currency }] }] }
//   hisseler   200 { success: true, usEquitiesOpen, asOf, rows: [...] }   (GET /lcx/stocks; satir ayrintisi stockRows.js / tokenizedStocks.js)
//              ?v=2: 200 { success: true, v: 2, usEquitiesOpen, asOf, unreferenced: { mode, capUsd, sellCapUsd, maxSlippageBps }, rows }
//              (rows referanssiz satirlari da tasir: referenced:false, priceUsd:null). Istemci listeyi HEP ?v=2 ister; v2 gecerli
//              sayilmazsa (eski sunucu, bozuk govde) bugunku bicim ayrilir ve referanssiz satir hic yuklenmez (fetchLcxStocks).
//   teklif v2  POST /lcx/quote?v=2 (yalniz { v2: true } ile; govde ayni 6 alan): ayni basari bicimi, data.guard ile referanssiz rejim.
//   red        400/409/410/422 { success: false, code, details }   (400: { code: 'bad_request', field })
//   ulasilamaz 503 { success: false, code: 'lcx_unavailable', reason }   ve bizim IP limiter'imiz 429 (reason 'rate_limited')
//
// IKI HATA TURU, IKI FARKLI KARAR (cagiranlar ayirt eder):
//   LcxUnavailableError -> LCX yolu KULLANILAMAZ; bugunku (yedek) takas yoluna dusulur.
//   LcxRefusalError     -> LCX bu takasi bilincli REDDETTI (off_peg, use_rwa, ...); yedege DUSULMEZ,
//                          kullaniciya sebep gosterilir.
// Beklenmeyen HER sey (baska durum kodu, JSON olmayan govde, success:true olmayan 200) yedege dusurur:
// kapali basarisizlik, yani belirsizlikte LCX yolu secilmez.
//
// ZAMAN ASIMLARI (LCX_TIMEOUT_MS): teklif ve build 6 sn, liste uclari (/lcx/stablecoins, /lcx/stocks) 5 sn; cagri basina
// `timeoutMs` ile YALNIZ daraltilabilir (gecersiz ya da daha uzun deger yok sayilir: boundedTimeout). Sunucunun LCX'e karsi kendi
// 4 sn'si (lcxController REQUEST_TIMEOUT_MS) DEGISMEZ ve eklentinin beklemesinden kisa kalmak zorundadir (timeouts.test.js sunucu
// kaynagini okuyup iliskiyi sabitler).
//
// UCUSTAKI ISTEKLER: ayni build anahtari (quoteId|alici|kayma) icin eszamanli cagrilar TEK upstream istegini paylasir (buildInflight);
// hata onbellege yazilmaz ve ucus kaydi her sonda (basari, ret, zaman asimi) silinir. Stablecoin listesinde tekillestirme yoktur, ama
// evictLcxStablecoins'ten ONCE baslamis istegin yaniti onbellege yazilmaz (stablecoinsGen): bayat liste evict'i geri almaz.
// Teklifte ayni kural quoteInflight ile uygulanir: ayni kullanici anahtari icin uctaki oturtma dongusu tek soz olarak paylasilir.
//
// OTURTMA DONGUSU (fetchLcxQuote, spec 4.2.1): /lcx/build yalniz teklifin ISTENDIGI kaymayi kabul eder; stable ve referansli hisse
// tekliflerinde ise LCX uygulanan kaymayi (data.stablecoin.slippageBps / data.rwa.slippageBps) istenenden dusurup en az cikti
// alanini genis birakabilir (ilk cevap gevsektir: gosterilenden daha az cikti imzalatir). Bu yuzden bu iki turde, uygulanan kayma
// hem teklifin kaymasindan hem de son ISTENEN kaymadan kucukse AYNI govdeyle, yalniz o kaymayla yeniden teklif alinir (en cok
// SETTLE_MAX_REQUOTES = 2 tur) ve donen cevap SON cevaptir: ara cevaplar onbellege ve ust katmanlara hic girmez. Toplam sure butcesi
// SETTLE_BUDGET_MS = 7000 ms'dir (cagri basina min(6000, kalan)); kalan sure SETTLE_MIN_REQUOTE_MS = 2000'in altindaysa gereken
// yeniden teklif BASLAMAZ ve teklif settle_timeout ile biter. KESILEN DONGU HIC KABUL EDILMEZ (K13): sure bitti ya da yeniden
// teklif cagrisi dustu (zaman asimi, ag, ret) ise teklifin tamami o hatayla biter, ilk gevsek cevap kullanilmaz. Iki tur dolup
// hala oturmadiysa son cevap KABUL EDILIR (K4; console.warn('lcx settle', kind, 'unconverged')) ve lcxSwapData ayni kurallarla
// dogrular. `kind swap` asla yeniden teklif almaz. Sekil denetimi bu dongude YOK: bozuk govdede dongu durur, bad_quote'u lcxSwapData verir.
import { normalizeUnrefConfig } from './unrefConfig.js'

// eklenti -> sunucu zaman asimlari (spec 4.5, L7a). Sunucu LCX'ten 4 sn'de vazgecip yapilandirilmis 503 doner; eklenti bunu
// (~4,05 sn'de) almak icin ondan UZUN beklemelidir, yoksa yarisi kaybeder, kullanici tekrar basar ve LCX iki kez build eder.
//   call: teklif ve build (POST)   list: liste uclari (GET /lcx/stablecoins, /lcx/stocks)
export const LCX_TIMEOUT_MS = Object.freeze({ call: 6000, list: 5000 })

// Eklenti onbellekleri (Global Constraints). Modul kapsaminda: arka plan hizmet isciligi bellegi, yani
// isci oldurulunce kendiliginden bosalir; kalici depoya HICBIR sey yazilmaz.
const QUOTE_TTL_MS = 18_000
const BUILD_TTL_MS = 18_000
const STABLECOINS_TTL_MS = 3_600_000

// Her onbellek en fazla bu kadar girdi tutar (en eskisi atilir). TTL kontrolu okumada yapildigindan
// hic okunmayan girdiler suresiz kalirdi; hizmet isciligi uzun yasarsa bellek siniri bu.
const MAX_CACHE_ENTRIES = 64

// Sunucunun bilincli red olarak dondugu HTTP durumlari (lcxController REFUSAL_STATUSES ile ayni).
const REFUSAL_STATUSES = new Set([400, 409, 410, 422])

export class LcxUnavailableError extends Error {
    /** @param {string} reason timeout | network | upstream_5xx | rate_limited | disabled | quota_exceeded | auth | bad_quote | settle_timeout ... */
    constructor(reason) {
        super(`LCX kullanilamiyor: ${reason}`)
        this.name = 'LcxUnavailableError'
        this.reason = reason
    }
}

export class LcxRefusalError extends Error {
    /**
     * @param {string} code LCX'in red kodu (off_peg, use_rwa, bad_request, ...)
     * @param {object} [details] sunucunun gecirdigi ek alanlar
     */
    constructor(code, details) {
        super(`LCX reddetti: ${code}`)
        this.name = 'LcxRefusalError'
        this.code = code
        this.details = details
    }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Vite bu ifadeyi derlemede metin sabitine cevirir; cagri ANINDA okunur ki testler vi.stubEnv ile degistirebilsin.
const apiBase = () => String(import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '')

// `reason` sunucudan gelir ama yalniz bir etikettir; beklenmedik bicimdeki metin hata nesnesine tasinmaz.
const REASON_RE = /^[a-z0-9_]{1,40}$/
const reasonOf = (body, fallback) => (isObject(body) && typeof body.reason === 'string' && REASON_RE.test(body.reason) ? body.reason : fallback)

/**
 * Sunucu yanitini sozlesmeye gore ayirir: basari govdesini dondurur, digerlerini firlatir.
 * @returns {object} success:true govdesi
 */
function classify(status, body) {
    if (status === 200) {
        if (isObject(body) && body.success === true) return body
        throw new LcxUnavailableError('upstream_5xx')
    }
    if (status === 429) throw new LcxUnavailableError(reasonOf(body, 'rate_limited'))
    if (status === 503) throw new LcxUnavailableError(reasonOf(body, 'upstream_5xx'))
    if (REFUSAL_STATUSES.has(status) && isObject(body) && body.success === false && typeof body.code === 'string' && body.code) {
        // 400 bad_request { field } govdesinde `details` yoktur; bozuk alan adi details icinde gecirilir.
        const details = body.details !== undefined ? body.details : body.field !== undefined ? { field: body.field } : undefined
        throw new LcxRefusalError(body.code, details)
    }
    throw new LcxUnavailableError('upstream_5xx')
}

// Cagri basina sure yalniz DARALTIR: sonlu ve > 0 ise `maxMs`'e kirpilir; gecersizse (NaN, 0, negatif, null, Infinity, dize, nesne)
// `maxMs` uygulanir. Aksi halde setTimeout(NaN) ve (0) istegi aninda keser (liste bos Map doner, stable cift sessizce 'swap' siniflanir),
// asiri buyuk deger de beklemeyi basliktaki siniri asacak kadar uzatirdi.
const boundedTimeout = (value, maxMs) => (Number.isFinite(value) && value > 0 ? Math.min(value, maxMs) : maxMs)

/**
 * Tek HTTP degisimi: fetch + govde okuma TOPLAMI `timeoutMs` ile sinirlidir (yalniz baslik degil); varsayilan LCX_TIMEOUT_MS.call
 * (liste uclari LCX_TIMEOUT_MS.list'i cagri basina verir). `timeoutMs` yalniz daraltir: gecersizse ya da `maxMs`'i (varsayilan
 * LCX_TIMEOUT_MS.call; liste cagrilari LCX_TIMEOUT_MS.list verir) asarsa `maxMs` uygulanir (boundedTimeout). Sureyi AbortController'in
 * dinlenmesine BAGLAMAYIZ: enjekte edilen sahte fetch sinyali yok sayabilir; yaris her durumda sonlanir ve sinyal yalniz asil istegi de iptal eder.
 * @returns {Promise<object>} success:true govdesi
 */
async function call(path, { method, body, fetchImpl, timeoutMs = LCX_TIMEOUT_MS.call, maxMs = LCX_TIMEOUT_MS.call }) {
    const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args))
    const controller = new AbortController()
    const init = { method, signal: controller.signal }
    if (body !== undefined) {
        init.headers = { 'Content-Type': 'application/json' }
        init.body = JSON.stringify(body)
    }
    const url = `${apiBase()}${path}`

    let timer
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            controller.abort()
            reject(new LcxUnavailableError('timeout'))
        }, boundedTimeout(timeoutMs, maxMs))
    })
    const exchange = (async () => {
        let res
        try {
            res = await doFetch(url, init)
        } catch {
            throw new LcxUnavailableError('network')
        }
        let parsed = null
        try {
            parsed = await res.json()
        } catch {
            parsed = null
        }
        return classify(res.status, parsed)
    })()

    try {
        return await Promise.race([exchange, timeout])
    } finally {
        clearTimeout(timer)
    }
}

// --- Onbellek -------------------------------------------------------------------------------------

const quoteCache = new Map()
const buildCache = new Map()
let stablecoinsCache = null // { value: Map, at: number }
// Liste nesli: evictLcxStablecoins ve _resetLcxCaches artirir. Bir liste istegi baslarken nesli okur ve yanitini yalniz nesil degismediyse
// onbellege yazar; yoksa evict'ten ONCE istenmis bayat liste evict'i geri alir ve cift bir saat ayni siniflamada kalirdi.
let stablecoinsGen = 0

// Ucustaki istekler: anahtar -> o anahtarin tek Promise'i. Onbellek yalniz BITMIS sonucu tutar; bunlar henuz bitmemis olani paylasir.
// buildInflight fetchLcxBuild'in, quoteInflight fetchLcxQuote'un (oturtma dongusunun tamami tek soz) kayididir.
// Kayit her sonda silinir ve hata ASLA onbellege yazilmaz; ikisi de _resetLcxCaches ile bosalir.
const quoteInflight = new Map()
const buildInflight = new Map()

function cacheGet(cache, key, ttlMs, nowMs) {
    const hit = cache.get(key)
    if (!hit) return undefined
    // `>` : tam ttlMs yasindaki girdi hala gecerlidir ("18 000 ms icinde"); ttlMs + 1'de gecersiz.
    if (nowMs - hit.at > ttlMs) {
        cache.delete(key)
        return undefined
    }
    return hit.value
}

function cacheSet(cache, key, value, nowMs) {
    cache.delete(key) // yeniden yazilan girdi en yeni sayilir (Map ekleme sirasini korur)
    cache.set(key, { value, at: nowMs })
    while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
}

/** YALNIZ testler icin: uc onbellegin ve iki ucus kaydinin hepsini bosaltir; ucustaki liste istegi de gecersiz sayilir (stablecoinsGen). */
export function _resetLcxCaches() {
    quoteCache.clear()
    buildCache.clear()
    stablecoinsCache = null
    stablecoinsGen += 1
    quoteInflight.clear()
    buildInflight.clear()
}

// --- Uclar ----------------------------------------------------------------------------------------

const lower = (v) => String(v).toLowerCase()

// 0x + 40 onaltilik hane (buyuk/kucuk harf serbest; checksum denetimi routerGuard'da).
const ANY_CASE_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/

// Teklif onbellegi anahtari. fetchLcxQuote ve evictLcxQuote AYNI fonksiyonu kullanir: iki ayri kopya olsaydi biri
// degistiginde silme sessizce yanlis girdiyi hedefler ve eski teklif onbellekte kalirdi.
function quoteCacheKey({ kind, chainId, tokenIn, tokenOut, amountIn, slippageBps }) {
    const amount = typeof amountIn === 'bigint' ? amountIn.toString() : amountIn
    return [kind, chainId, lower(tokenIn), lower(tokenOut), amount, slippageBps].join('|')
}

/**
 * Teklif onbellegindeki TEK girdiyi siler (fetchLcxQuote ile ayni anahtar: kind, chainId, adresler, ham tutar, kayma).
 * Arka plan, yurutmede teklifin suresi doldu / fiyat kaydi (LCX_REQUOTE) diye reddedilince cagirir: yoksa ekranin yeniden
 * teklifi ayni (bayat) teklifi 18 sn'lik onbellekten alir ve kullanici "fiyat degisti" mesajini tekrar tekrar gorurdu.
 * Baska girdilere ve build onbellegine DOKUNMAZ. Girdi yoksa sessizce hicbir sey yapmaz.
 * @param {{ kind: string, chainId: number, tokenIn: string, tokenOut: string, amountIn: string|bigint, slippageBps: number }} params
 */
export function evictLcxQuote(params) {
    quoteCache.delete(quoteCacheKey(params))
}

// Oturtma dongusunun sabitleri (spec 2 ve 4.2.1). Testler sayilari kendisi de sabitler.
export const SETTLE_MAX_REQUOTES = 2
export const SETTLE_BUDGET_MS = 7000
export const SETTLE_MIN_REQUOTE_MS = 2000

// Teklif turu -> cevapta LCX'in UYGULADIGI kaymayi tasiyan blok. `swap` icin blok yoktur: asla yeniden teklif almaz.
// Prototipsiz nesne (kasitli, brief duz nesne yazar): 'constructor' ya da '__proto__' gibi bir tur adi mirasla bir blok adi uretmez.
// Fark yalniz cevapta String(Object) ya da '[object Object]' adli bir anahtar varsa gorunur; client.test.js bunu sabitler (tek cagri).
const SETTLE_BLOCKS = Object.freeze({ __proto__: null, stable: 'stablecoin', rwa: 'rwa' })

// Yeniden teklif hedefi (K3 + K13): uygulanan kayma (blok, b) hem teklifin kaymasindan (q) hem de son ISTENEN kaymadan (asked)
// kucukse o deger, degilse null (oturdu). Tetik b < q && b < asked; kesin azalan oldugundan dusman bir sunucu donguyu surdurmez.
// `asked` ilk turda kullanicinin kendi bps'idir, sonraki turlarda onceki hedeftir. Referanssiz satirda (sunucumuz min(S, 200) yollar,
// LCX 200 yankilar, blok 200) yeniden teklifi bastiran sey b < q'dur (200 < 200 yanlis); b < asked orada hep dogrudur (200 < 2000).
// b < asked yalniz q'dan kucuk ama istenenden kucuk OLMAYAN dusman bir cevabi bastirir (q 500, blok 300, istenen 100: yeniden teklif
// yok). SEKIL DENETIMI YOK: blok ya da kayma yok / tam sayi degil / 1'den kucukse null doner ve bad_quote'u lcxSwapData verir
// (kind ile govde uyusmazligi burada firlatmaz). `data` her zaman nesnedir (ask denetler).
function requoteTarget(data, block, asked) {
    const q = data.quote
    const b = data[block]
    if (!isObject(q) || !isObject(b)) return null
    if (!Number.isInteger(q.slippageBps) || !Number.isInteger(b.slippageBps) || b.slippageBps < 1) return null
    return b.slippageBps < q.slippageBps && b.slippageBps < asked ? b.slippageBps : null
}

// quote.slippageBps yeniden teklifte ISTENENDEN buyuk olamaz (yanki istenenin ustune cikmaz): cikarsa teklif atilir.
function badQuote(field) {
    const err = new LcxUnavailableError('bad_quote')
    err.field = field
    err.message = `${err.message} (${field})`
    return err
}

// Tek teklifin tum yasami: ilk cagri, gerekirse en cok SETTLE_MAX_REQUOTES yeniden teklif, tek onbellek yazimi (yalniz SON cevap,
// yalniz kullanicinin anahtariyla). Stable ve rwa'da gerekli bir yeniden teklif yapilamazsa ilk (gevsek) cevap disariya CIKMAZ: hata firlar.
async function settleQuote(params, { fetchImpl, now, v2, budgetMs, key }) {
    const { kind, chainId, tokenIn, tokenOut } = params
    const amountIn = typeof params.amountIn === 'bigint' ? params.amountIn.toString() : params.amountIn
    const path = v2 === true ? '/lcx/quote?v=2' : '/lcx/quote'
    const block = SETTLE_BLOCKS[kind]
    // Gecersiz budgetMs (NaN, 0, negatif, sonsuz, sayi olmayan) yok sayilir: setTimeout(NaN) istegi aninda keserdi.
    const cap = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : Infinity
    const budget = Math.min(SETTLE_BUDGET_MS, cap)
    const t0 = now()

    // Her cagrinin govdesi tam alti alandir; yalniz slippageBps degisir.
    const ask = async (slippageBps, timeoutMs) => {
        const body = await call(path, {
            method: 'POST',
            body: { kind, chainId, tokenIn, tokenOut, amountIn, slippageBps },
            fetchImpl,
            timeoutMs,
        })
        if (!isObject(body.data)) throw new LcxUnavailableError('upstream_5xx')
        return body.data
    }

    let asked = params.slippageBps
    let data = await ask(asked, Math.min(LCX_TIMEOUT_MS.call, budget))
    if (block !== undefined) {
        for (let turn = 0; turn < SETTLE_MAX_REQUOTES; turn += 1) {
            const target = requoteTarget(data, block, asked)
            if (target === null) break
            // Belirsizlikte kapali-basarisiz: gereken yeniden teklife yetecek sure yoksa ilk (gevsek) cevap kullanilmaz.
            const left = budget - (now() - t0)
            // Saat bozuksa (now() NaN, sonsuz) sure olculemez: o da kapali-basarisiz (NaN ile `left < ...` yanlis olurdu).
            if (!Number.isFinite(left) || left < SETTLE_MIN_REQUOTE_MS) throw new LcxUnavailableError('settle_timeout')
            data = await ask(target, Math.min(LCX_TIMEOUT_MS.call, left))
            if (isObject(data.quote) && Number.isInteger(data.quote.slippageBps) && data.quote.slippageBps > target) throw badQuote('slippageBps')
            asked = target
        }
        // K4: tur siniri doldu ve hala oturmadiysa son cevap kabul edilir (lcxSwapData ayni kurallarla dogrular); adres/tutar yazilmaz.
        if (requoteTarget(data, block, asked) !== null) console.warn('lcx settle', kind, 'unconverged')
    }
    cacheSet(quoteCache, key, data, now())
    return data
}

/**
 * POST /lcx/quote. Govdeye YALNIZ bu alti alan girer (cagirandaki fazlalik sizmaz).
 * Donen `data` LCX'in ham `data`sidir (quote, stable teklifte stablecoin, rwa teklifinde rwa);
 * onbellekten gelen AYNI nesne olabilir: DEGISTIRILMEMELIDIR (lcxSwapData yalniz okur).
 * Stable ve rwa tekliflerinde donen `data` OTURMUS (son) cevaptir: LCX uygulanan kaymayi dusurduyse en cok 2 yeniden teklif alinir
 * (basliktaki OTURTMA DONGUSU). Onbellek ve ucustaki tekillestirme KULLANICININ anahtarinadir (kind, chainId, adresler, ham tutar,
 * kullanicinin kaymasi): ayni anahtar icin uctaki dongu tek soz olarak paylasilir, ara cevaplar onbellege yazilmaz.
 * `opts.v2 === true` (referanssiz satir) yolu /lcx/quote?v=2 yapar; govde ve onbellek anahtari aynidir. Yalniz tam `true` secer;
 * satir bayragi yol secimidir, guvenlik siniri degil (karari sunucu siniflamasi ve arka plan imza kurali verir).
 * `opts.budgetMs` (yalniz sonlu ve > 0 ise) dongunun toplam butcesini SETTLE_BUDGET_MS'nin (7000) altina indirir, ustune cikarmaz.
 * @param {{ kind: string, chainId: number, tokenIn: string, tokenOut: string, amountIn: string|bigint, slippageBps: number }} params
 * @param {{ fetchImpl?: typeof fetch, now?: () => number, v2?: boolean, budgetMs?: number }} [opts]
 * @returns {Promise<object>} data
 * @throws {LcxUnavailableError|LcxRefusalError} (settle_timeout: gereken yeniden teklife sure kalmadi; bad_quote: yanki istenenden buyuk)
 */
export async function fetchLcxQuote(params, { fetchImpl, now = Date.now, v2 = false, budgetMs } = {}) {
    const key = quoteCacheKey(params)

    const cached = cacheGet(quoteCache, key, QUOTE_TTL_MS, now())
    if (cached !== undefined) return cached
    const pending = quoteInflight.get(key)
    if (pending) return pending

    const promise = settleQuote(params, { fetchImpl, now, v2, budgetMs, key })
    quoteInflight.set(key, promise)
    try {
        return await promise
    } finally {
        // Kimlik denetimi: _resetLcxCaches kaydi dusurduyse ve ayni anahtarla YENI bir ucus acildiysa, eski ucusun sonu yeni kaydi silmesin.
        if (quoteInflight.get(key) === promise) quoteInflight.delete(key)
    }
}

/**
 * POST /lcx/build. Govdeye YALNIZ bu dort alan girer.
 * Donen tx'e GUVENILMEZ: imzadan once routerGuard.verifyLcxSwapTx'ten gecmelidir.
 * TEKILLESTIRME (savunma derinligi): ayni anahtar (quoteId|alici|kayma) icin onbellekte BITMIS sonuc yoksa ama bir build zaten
 * UCUSTAYSA ikinci cagri yeni istek acmaz, o ucusun sonucuna (ya da hatasina) katilir: LCX ayni teklif icin iki build gormez.
 * Hedef yapida (onizleme build etmez, basis seri islem kuyrugundadir) iki eszamanli cagri olusmaz; tekillestirme yalniz o varsayim
 * bozulursa devreye girer.
 * @param {{ kind: string, quoteId: string, recipient: string, slippageBps: number }} params
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 * @returns {Promise<{ tx: { to: string, data: string, value: string }, approval: { target: string } | null }>}
 * @throws {LcxUnavailableError|LcxRefusalError}
 */
export async function fetchLcxBuild(params, { fetchImpl, now = Date.now } = {}) {
    const { kind, quoteId, recipient, slippageBps } = params
    const key = [quoteId, lower(recipient), slippageBps].join('|')

    const cached = cacheGet(buildCache, key, BUILD_TTL_MS, now())
    if (cached !== undefined) return cached
    const pending = buildInflight.get(key)
    if (pending) return pending

    const promise = runBuild({ kind, quoteId, recipient, slippageBps }, { fetchImpl, now, key })
    buildInflight.set(key, promise)
    try {
        return await promise
    } finally {
        // Kimlik denetimi: _resetLcxCaches kaydi dusurduyse ve ayni anahtarla YENI bir ucus acildiysa, eski ucusun sonu yeni kaydi silmesin.
        if (buildInflight.get(key) === promise) buildInflight.delete(key)
    }
}

// Tek upstream build'i: istek, sekil denetimi, onbellege yazma. Hata ve bozuk yanit onbellege YAZILMAZ.
async function runBuild({ kind, quoteId, recipient, slippageBps }, { fetchImpl, now, key }) {
    const body = await call('/lcx/build', {
        method: 'POST',
        body: { kind, quoteId, recipient, slippageBps },
        fetchImpl,
    })
    // SEKIL denetimi (icerik denetimi imzadan once routerGuard'indir): tx { to, data, value } UCU de dize olmali;
    // approval yok / null ya da { target: adres } olmali. Baska her sey bozuk yanittir: yedege dusulur, onbellege yazilmaz.
    const { tx, approval } = body
    if (!isObject(tx) || typeof tx.to !== 'string' || typeof tx.data !== 'string' || typeof tx.value !== 'string') {
        throw new LcxUnavailableError('upstream_5xx')
    }
    if (approval !== undefined && approval !== null) {
        if (!isObject(approval) || typeof approval.target !== 'string' || !ANY_CASE_ADDRESS_RE.test(approval.target)) {
            throw new LcxUnavailableError('upstream_5xx')
        }
    }
    const result = { tx, approval: approval ?? null }
    cacheSet(buildCache, key, result, now())
    return result
}

const ADDRESS_RE = /^0x[0-9a-f]{40}$/

// chains -> Map(chainId -> Set(kucuk harfli adres)); bozuk satirlar atlanir. Dizi degilse null.
function parseStablecoins(body) {
    if (!Array.isArray(body.chains)) return null
    const map = new Map()
    for (const group of body.chains) {
        if (!isObject(group) || !Number.isInteger(group.chainId) || !Array.isArray(group.coins)) continue
        const set = new Set()
        for (const coin of group.coins) {
            if (!isObject(coin) || typeof coin.address !== 'string') continue
            const address = coin.address.toLowerCase()
            if (ADDRESS_RE.test(address)) set.add(address)
        }
        if (set.size > 0) map.set(group.chainId, set)
    }
    return map
}

/**
 * GET /lcx/stablecoins -> Map(chainId -> Set(kucuk harfli adres)). 1 saat onbellek.
 * HICBIR hatada firlatmaz: bos Map doner (stable yolu kapanir, genel takas surer) ve basarisizlik ya da
 * bos liste ONBELLEGE YAZILMAZ -- gecici bir arizanin stable yolunu bir saat kapali tutmasi istenmez.
 * `timeoutMs` (varsayilan LCX_TIMEOUT_MS.list = 5000): cagiran ortak bir butceden kalan sureyi verebilir; sure dolunca da
 * firlatmaz, bos Map doner. Sure yalniz DARALTIR: gecersiz (NaN, 0, negatif, null, Infinity, dize, nesne) ya da 5000'den uzun
 * deger 5000 sayilir (boundedTimeout).
 * Evict (evictLcxStablecoins) ya da _resetLcxCaches bu istek ucustayken kosarsa donen liste onbellege YAZILMAZ (stablecoinsGen);
 * cagirana yine verilir.
 * @param {{ fetchImpl?: typeof fetch, now?: () => number, timeoutMs?: number }} [opts]
 * @returns {Promise<Map<number, Set<string>>>}
 */
export async function fetchLcxStablecoins({ fetchImpl, now = Date.now, timeoutMs = LCX_TIMEOUT_MS.list } = {}) {
    if (stablecoinsCache && now() - stablecoinsCache.at <= STABLECOINS_TTL_MS) return stablecoinsCache.value
    const gen = stablecoinsGen
    try {
        const body = await call('/lcx/stablecoins', { method: 'GET', fetchImpl, timeoutMs, maxMs: LCX_TIMEOUT_MS.list })
        const map = parseStablecoins(body)
        if (!map || map.size === 0) return new Map()
        if (gen === stablecoinsGen) stablecoinsCache = { value: map, at: now() }
        return map
    } catch {
        return new Map()
    }
}

/**
 * Stablecoin listesinin 1 saatlik onbellegini bosaltir; sonraki fetchLcxStablecoins yeniden ag'a gider. Bos onbellekte sessizce
 * hicbir sey yapar (firlatmaz). Teklif ve build onbelleklerine DOKUNMAZ.
 * Neden: sunucu bir cifti "stablecoin degil" diye reddederse (not_a_stablecoin) cift coin listeden cikmis olabilir; liste bayat
 * kalirsa ayni cift bir saat boyunca ayni retle karsilasirdi. Ret yine gosterilir ve etrafindan dolasilmaz: bu yalniz sonraki
 * listeyi tazeletir. Cagiran: arka plan lcxQuoteResponse'un catch'i (not_a_stablecoin).
 * Evict'ten ONCE baslamis ve hala ucustaki bir liste istegi de gecersiz sayilir (stablecoinsGen): yaniti donunce onbellege yazilmaz,
 * yoksa bayat liste evict'i geri alirdi.
 */
export function evictLcxStablecoins() {
    stablecoinsCache = null
    stablecoinsGen += 1
}

/**
 * GET /lcx/stocks?v=2 -> { usEquitiesOpen, asOf, rows, unref }. ONBELLEK YOK: tazelik ve tek-ucus karari stockRows.js'tedir.
 * `rows` sunucunun HAM satirlaridir (icerik denetimi tokenizedStocks.toLcxStockRow'da); `asOf` sunucunun listeyi LCX'ten
 * yukledigi an (ms), sunucu vermediyse null. `usEquitiesOpen` bu ana kadar 24 saate dek bayat olabilir: asOf ile birlikte tutulur.
 * Bu uc icin bilincli RED yoktur: 4xx durumlari da LcxUnavailableError olur (LcxRefusalError DEGIL).
 * Liste ucudur: zaman asimi LCX_TIMEOUT_MS.list (5000 ms).
 *
 * V2 AYRIMI: liste HEP `?v=2` ile istenir. Yanit v2 sayilir ancak `body.v === 2` (sayi) VE `unreferenced` normallestirilebilirse
 * (unrefConfig.js: duz nesne, capUsd > 0 tam sayi). O zaman `unref` ayar nesnesidir ve referanssiz satirlar `rows` icindedir.
 * Aksi halde (eski sunucu, bozuk govde, 1.10.4'e ara katmanin sizdirdigi govde) bugunku bicim: `unref: null` ve `referenced === false`
 * satirlar ATILIR; boylece katalogda referanssiz satir varsa `unref.capUsd` de vardir.
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<{ usEquitiesOpen: boolean, asOf: number|null, rows: object[], unref: ReturnType<typeof normalizeUnrefConfig> }>}
 * @throws {LcxUnavailableError}
 */
export async function fetchLcxStocks({ fetchImpl } = {}) {
    let body
    try {
        body = await call('/lcx/stocks?v=2', { method: 'GET', fetchImpl, timeoutMs: LCX_TIMEOUT_MS.list })
    } catch (e) {
        if (e instanceof LcxRefusalError) throw new LcxUnavailableError('upstream_5xx')
        throw e
    }
    if (typeof body.usEquitiesOpen !== 'boolean' || !Array.isArray(body.rows)) throw new LcxUnavailableError('upstream_5xx')
    const unref = body.v === 2 ? normalizeUnrefConfig(body.unreferenced) : null
    return {
        usEquitiesOpen: body.usEquitiesOpen,
        asOf: Number.isFinite(body.asOf) ? body.asOf : null,
        rows: unref === null ? body.rows.filter((row) => !(isObject(row) && row.referenced === false)) : body.rows,
        unref,
    }
}
