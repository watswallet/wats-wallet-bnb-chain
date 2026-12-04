// LCX GAZ KURALLARI -- saf modul: ag yok, chrome yok, ethers yok; yalniz ./makerChains.js import edilir
// (atsPaymaster.js'in import grafigine ethers'in adlandirilmis import'lari sizmasin; routerGuard.js de import EDILMEZ).
// BigInt her yerde; sicrama sayilari JS sayisi, zincir kimlikleri sayi. BIRIM her yerde "cagri gazi": atsPaymaster.buildGasParams'in
// %25 payindan ONCE (lcxEoaGasLimit tek istisna: birimi TX gazidir).
//
// Bu modulun uc isi var:
//  1. ONIZLEME (build'siz ucret tahmini): lcxPreviewGas, zarf ailesi (lcxEnvelope) ve maker olasiligi (lcxMakerPossible).
//  2. GONDERIM: lcxSendFallback (calldata'dan gelen sicrama sayisiyla yedek butce), lcxSendGas (T12'nin TEK girisi: tavan
//     kurali + swap cagrisindaki `lcxGas` tanimlayicisi), sikistirma (lcxMakerBudget, lcxHintRaise), swap.gas ipucu
//     (parseLcxGasHint, lcxHintToCallGas) ve duz EOA limiti (lcxEoaGasLimit).
//  3. OGRENEN TABAN (createLcxLearnedFloor): ucret tavani asilinca bir sonraki onizlemenin alt siniri; Map + TTL + ayna burada,
//     chrome nesnesi disarida (storage enjekte edilir).
//
// `lcxGas` tanimlayici sozlesmesi (BigInt tasir; JSON / sendResponse'a GIRMEZ; yalniz hizmet iscisinin icinde yasar):
//   onizleme  { standIn: bigint, learnedTotal?: bigint }
//   gonderim  { fallback: bigint, maxTotal: bigint, hint?: bigint, maker?: true }
//
// TAVAN TABLOSU (LCX_GAS_CAP_BY_CHAIN, kapi sonucu K15/K17) tek duzenleme noktasidir: `lcxGasCap(zincir)` bir op'un butun gaz
// sinirlarinin toplamina izin verilen ust sinir (agin islem basi siniri - rolenin dis handleOps islemine ekledigi 300.000). Zincire
// bagli butun esikler ve test sayilari bu tablodan turer (client/src/test-utils/kapiSonucu.js). Tablo sekiz LCX agi icin sekiz satirdir;
// tabloda olmayan her deger (bozuk zincir kimligi, dokuzuncu ag) en DAR sinifi alir (K34.3): yalniz daha erken reddedilir.
import { LCX_MAKER_CHAIN_IDS } from './makerChains.js'

// Geriye uyum yolu; kanonik yol ./makerChains.js (kapatma anahtari orada: listeyi `[]` yap).
export { LCX_MAKER_CHAIN_IDS }

// ---- sabitler (spec bolum 2) ----
export const LCX_GAS_PER_HOP_SPLIT = 400_000n // swapSplit zarfi ve gonderim yedegi (sicrama basina)
export const LCX_GAS_PER_HOP_MAKER = 300_000n // makerSwap formulu (havuz + yedek bacaklari birlikte: P + F)
export const LCX_SWAP_GAS_FLOOR = 1_000_000n // atsPaymaster.LCX_SWAP_GAS_FALLBACK ile ESIT (gas.test.js sabitler)
export const LCX_MAKER_EXTRA_GAS = 500_000n // maker modulunun MAKER_HOP_GAS'i: basarisiz olursa yedek bacaklar calisir
export const LCX_MAKER_FACTOR = 2n // yalniz ONIZLEME maker dali
export const LCX_GAS_UNKNOWN_HOPS = 12 // bilinmeyen / gecersiz sicrama sayisi: olculen en buyuk simule rota (11) + 1
export const LCX_GAS_MAX_HOPS = 64 // yalniz ONIZLEMEDE routeHops ust siniri (isLcxHops); gonderimde tavan kurali baglar
export const LCX_GAS_STANDIN_MAX = 24_000_000n // onizleme yer tutucusunun (standIn) ve ogrenilen toplamin (learnedTotal) ust siniri; 137 / 42161 satirlariyla ayni deger, ayri karar
export const LCX_GAS_CAP_BY_CHAIN = Object.freeze({
    1: 16_477_216n, // Ethereum
    56: 16_477_216n, // BSC
    10: 16_477_216n, // Optimism
    8453: 16_477_216n, // Base
    25: 16_477_216n, // Cronos
    100: 14_700_000n, // Gnosis (blok siniri oylanan 17 M)
    137: 24_000_000n, // Polygon (gercek islem siniri 2^25; 24 M yargisi altinda kalir)
    42161: 24_000_000n, // Arbitrum (gercek islem siniri 32 M; 24 M yargisi altinda kalir)
})
// Tabloda KENDI anahtari olmayan deger (bozuk zincir kimligi, dokuzuncu ag) en DAR sinifi alir: yalniz daha erken reddedilir, hicbir
// zaman daha genis butcelenmez (K34.3). Dokuzuncu ag router tablosuna eklenirse buraya da satir eklenir (gas.test.js ikisini baglar).
const LCX_GAS_CAP_TIGHTEST = Object.values(LCX_GAS_CAP_BY_CHAIN).reduce((a, b) => (b < a ? b : a))
export const LCX_OP_FIXED_GAS = 1_000_000n // op'un cagri disi sabit gaz payi (spoke aglarda gercek pay 750 bin)
export const LCX_OP_MARGIN_PCT = 25n // atsPaymaster.buildGasParams(..., 25) ile ayni
export const LCX_MAKER_PREVIEW_MIN_USD = 250_000
export const LCX_HINT_MIN = 100_000n
export const LCX_HINT_MAX = 30_000_000n
export const LCX_HINT_MARGIN_PCT = 25n // swap.gas = ceil(1,25 x LCX simulasyonu)
export const LCX_GAS_LEARN_TTL_MS = 1_200_000
export const LCX_GAS_LEARN_MAX = 32
export const LCX_GAS_LEARN_MARGIN_PCT = 105n
export const LCX_GAS_LEARN_LOAD_TIMEOUT_MS = 500 // ayna okumasi bu surede cevap vermezse bellekten cevap verilir
export const LCX_GAS_LEARN_WRITE_TIMEOUT_MS = 500 // ayna yazimi bu surede bitmezse beklenmez; bellek girdisi kalir
export const LCX_GAS_LEARNED_STORAGE_KEY = 'lcx_gas_learned' // chrome.storage.session anahtari

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' // routerGuard.LCX_NATIVE ile ayni (gas.test.js esitligi sabitler)

const EOA_TX_OVERHEAD = 21_000n // duz islemin sabit gazi: TX gazi = cagri gazi + bu (lcxHintToCallGas'taki 21.000 ile ayni)

const bigMax = (a, b) => (a > b ? a : b)
const bigMin = (a, b) => (a < b ? a : b)
const isBig = (v) => typeof v === 'bigint'
const isCount = (n) => Number.isSafeInteger(n) && n >= 0

// ---- onizleme (spec 4.3.1) ----
export const isLcxHops = (h) => Number.isInteger(h) && h >= 1 && h <= LCX_GAS_MAX_HOPS

// perHop: LCX_GAS_PER_HOP_SPLIT ya da LCX_GAS_PER_HOP_MAKER. Gecersiz sicrama sayisi 12 sayilir.
export function lcxEnvelope(hops, perHop) {
    return bigMax(LCX_SWAP_GAS_FLOOR, perHop * BigInt(isLcxHops(hops) ? hops : LCX_GAS_UNKNOWN_HOPS))
}

// hasOwnProperty: 'toString' gibi anahtar fonksiyon dondurmesin; tabloda olmayan deger en dar sinifi alir (K34.3).
export function lcxGasCap(chainId) {
    return Object.prototype.hasOwnProperty.call(LCX_GAS_CAP_BY_CHAIN, chainId) ? LCX_GAS_CAP_BY_CHAIN[chainId] : LCX_GAS_CAP_TIGHTEST
}

// Tek op'un CAGRI GAZI toplaminin varsayimsal ust siniri (buildGasParams %25 payindan ONCE).
export function lcxMaxTotalGas(chainId) {
    return ((lcxGasCap(chainId) - LCX_OP_FIXED_GAS) * 100n) / (100n + LCX_OP_MARGIN_PCT)
}

// Onizlemede makerSwap OLASI mi? Yuksek tarafa hata: bilinmeyen tutar "olasi" sayilir; native girdi hic maker olmaz.
export function lcxMakerPossible({ chainId, tokenIn, usdIn, chains = LCX_MAKER_CHAIN_IDS }) {
    if (String(tokenIn).toLowerCase() === ZERO_ADDRESS) return false
    if (!chains.includes(Number(chainId))) return false // dize kimlik ('137') maker dalini dusurmesin: dusuk onizleme guvensiz yon
    return !(Number.isFinite(usdIn) && usdIn < LCX_MAKER_PREVIEW_MIN_USD)
}

export function lcxPreviewGas({ chainId, tokenIn, hops, usdIn, chains = LCX_MAKER_CHAIN_IDS }) {
    const maker = lcxMakerPossible({ chainId, tokenIn, usdIn, chains })
    const raw = maker
        ? LCX_MAKER_FACTOR * lcxEnvelope(hops, LCX_GAS_PER_HOP_MAKER) + LCX_MAKER_EXTRA_GAS
        : lcxEnvelope(hops, LCX_GAS_PER_HOP_SPLIT)
    return bigMin(lcxGasCap(chainId), raw)
}

// ---- gonderim yedegi ve tanimlayici (spec 4.3.1, 4.3.5 madde 3-5) ----
// poolHops / fallbackHops calldata'dan gelir (inspectLcxSwapTx). Gecersiz sayi ya da fn: TypeError (sessizce sifira inmez).
export function lcxSendFallback(fn, poolHops, fallbackHops = 0) {
    if (!isCount(poolHops) || !isCount(fallbackHops)) throw new TypeError('lcxSendFallback: sicrama sayisi gecersiz')
    if (fn === 'makerSwap') {
        return bigMax(LCX_SWAP_GAS_FLOOR, LCX_GAS_PER_HOP_MAKER * BigInt(poolHops + fallbackHops) + LCX_MAKER_EXTRA_GAS)
    }
    if (fn === 'swapSplit') return bigMax(LCX_SWAP_GAS_FLOOR, LCX_GAS_PER_HOP_SPLIT * BigInt(poolHops))
    throw new TypeError('lcxSendFallback: bilinmeyen fn')
}

// T12'nin TEK girisi: tavan kurali (tooLarge => too_large_for_block, imzadan ONCE) + buildLcxCalls'a verilecek tanimlayici
// (ya da null). `lcxGas` yalniz soylenecek bir sey varsa (ipucu, makerSwap ya da 1 M tabanini asan yedek) uretilir.
export function lcxSendGas({ fn, poolHops, fallbackHops = 0, hint = null, chainId }) {
    const fallback = lcxSendFallback(fn, poolHops, fallbackHops)
    const maxTotal = lcxMaxTotalGas(chainId)
    const lcxGas = hint !== null || fn === 'makerSwap' || fallback > LCX_SWAP_GAS_FLOOR
        ? { fallback, maxTotal, ...(hint !== null ? { hint } : {}), ...(fn === 'makerSwap' ? { maker: true } : {}) }
        : null
    return { fallback, maxTotal, tooLarge: fallback > maxTotal, lcxGas }
}

// ---- gonderim sikistirmasi (atsPaymaster.estimateBatchCallGas bunlari cagirir; spec 4.3.3 madde 2) ----
// Gecersiz yedek (bigint olmayan ya da <= 0) 1 M tabani; gecersiz maxTotal (bigint olmayan, <= 0 ya da etkin yedegin ALTINDA) yedege
// iner (en dar kural): maxTotal < yedek tutarsiz bir tanimlayicidir, butce yedegin altina inmez ve K25 kapisi ucretten once durdurur.
export const lcxEffectiveFallback = (lcxGas) => (isBig(lcxGas?.fallback) && lcxGas.fallback > 0n ? lcxGas.fallback : LCX_SWAP_GAS_FLOOR)
export const lcxEffectiveMaxTotal = (lcxGas) => {
    const fb = lcxEffectiveFallback(lcxGas)
    return isBig(lcxGas?.maxTotal) && lcxGas.maxTotal >= fb ? lcxGas.maxTotal : fb
}

// makerSwap: max(olculen, min(max(2 x olculen, yedek), maxTotal)); olculen = whole ya da est. Olculen figur ASLA kisilmaz.
export function lcxMakerBudget(measured, lcxGas) {
    return bigMax(measured, bigMin(bigMax(2n * measured, lcxEffectiveFallback(lcxGas)), lcxEffectiveMaxTotal(lcxGas)))
}

// Ipucu yalniz YUKSELTIR: max(swapGas, min(lcxHintToCallGas(hint), 2 x swapGas, maxTotal)). Uc yonlu min.
export function lcxHintRaise(swapGas, hint, lcxGas) {
    if (!isBig(hint) || hint <= 0n) return swapGas
    return bigMax(swapGas, bigMin(bigMin(lcxHintToCallGas(hint), 2n * swapGas), lcxEffectiveMaxTotal(lcxGas)))
}

// ---- ipucu (swap.gas) ----
// YALNIZ ondalik dize /^[1-9][0-9]{0,8}$/ ve LCX_HINT_MIN..LCX_HINT_MAX; sayi / kesir / ' 12' / '0x10' / '1e6' => null.
export function parseLcxGasHint(raw) {
    if (typeof raw !== 'string' || !/^[1-9][0-9]{0,8}$/.test(raw)) return null
    const v = BigInt(raw)
    return v >= LCX_HINT_MIN && v <= LCX_HINT_MAX ? v : null
}

// ceil(h x 100 / 125) - 6000: LCX'in %25 payini geri alir ve TX gazini cagri birimine cevirir (- 21.000 + 15.000).
export function lcxHintToCallGas(hint) {
    const d = 100n + LCX_HINT_MARGIN_PCT
    return (hint * 100n + d - 1n) / d - 6000n
}

// ---- duz EOA (spec 4.3.4); BIRIM: TX gazi ----
// local: wallet.estimateGas sonucu (zorunlu, hicbir zaman sikistirilmaz). hint > 2 x local atilir. maker ise yedegin iki
// katina cikarilir ama maxTotal + 21.000'i gecmez (EOA kullanilmayan gazi iade eder; blok tavanini asan limit islemi ele
// geciremez kilar). Gecersiz fallback / maxTotal, lcxEffectiveFallback / lcxEffectiveMaxTotal ile ele alinir (ayni kod, kopya yok).
export function lcxEoaGasLimit({ local, hint = null, maker = false, fallback = 0n, maxTotal = 0n }) {
    if (!isBig(local) || local <= 0n) throw new TypeError('lcxEoaGasLimit: local pozitif bigint olmali')
    let limit = isBig(hint) && hint > 0n && hint <= 2n * local ? bigMax(local, hint) : local
    if (maker) {
        const fb = lcxEffectiveFallback({ fallback })
        const mx = lcxEffectiveMaxTotal({ fallback, maxTotal })
        limit = bigMax(limit, bigMin(bigMax(2n * limit, fb + EOA_TX_OVERHEAD), mx + EOA_TX_OVERHEAD))
    }
    return limit
}

// ---- ogrenen taban (spec 4.3.6) ----
export const lcxLearnKey = (chainId, tokenIn, tokenOut) =>
    `${Number(chainId)}|${String(tokenIn).toLowerCase()}|${String(tokenOut).toLowerCase()}`

// callGasLimit: ucret tavani asimi hatasinin (atsPaymaster.atsFeeCeilingOf(err).callGasLimit) `callGasLimit` dizesi (BUTUN batch'in cagri gazi). bigint, ondalik dize ya da
// guvenli tam sayi kabul edilir; baska her sey ve <= 0 null (yazilmaz). Sonuc min(cgl x 105 / 125, lcxGasCap).
export function lcxLearnedTotal(callGasLimit, chainId) {
    let v
    if (isBig(callGasLimit)) v = callGasLimit
    else if (typeof callGasLimit === 'string' && /^[0-9]+$/.test(callGasLimit)) v = BigInt(callGasLimit)
    else if (Number.isSafeInteger(callGasLimit)) v = BigInt(callGasLimit)
    else return null
    if (v <= 0n) return null
    return bigMin((v * LCX_GAS_LEARN_MARGIN_PCT) / (100n + LCX_OP_MARGIN_PCT), lcxGasCap(chainId))
}

// Ayna anahtari: chainId|token|token (kucuk harf, 0x'li 20 bayt adresler). remember de yukleme de AYNI kurali uygular: serbest metin
// ve ucuncu bir adres aynaya giremez, yazilan her anahtar yukleme kuralindan gecer. Kalip yalniz SEKLI sabitler: iki token alanindan
// birine konan bir cuzdan adresini token adresinden AYIRAMAZ; o sorumluluk anahtari kuran cagiranindir (lcxLearnKey'e yalniz
// teklifin tokenIn / tokenOut alanlari verilir).
const LEARN_KEY_RE = /^[0-9]+\|0x[0-9a-f]{40}\|0x[0-9a-f]{40}$/

// storage: null | { get(key): Promise<{ [key]: any }>, set({ [key]: any }): Promise<void> } (chrome.storage.session alt kumesi).
// Ayna { [anahtar]: { total: dize, at: ms } } olarak LCX_GAS_LEARNED_STORAGE_KEY altindadir. Ayna okunamaz / yazilamazsa
// bellek-ici calisir ve ASLA firlatmaz; ayna OKUNAMADAN yazilmaz (okunmamis girdiler ezilmesin), sonraki cagri yeniden dener.
// Ayna okuma loadTimeoutMs icinde cevap vermezse cagri bellekten cevap verir (sonsuza dek beklemez); gec gelen cevap bellekle
// birlestirilir ve bellekteki girdiler aynaya yazilir. Ayna YAZIMI da writeTimeoutMs ile sinirlidir: bitmeyen bir storage.set
// remember'i asili birakmaz (toplam yine doner, bellek girdisi kalir); gec biten ya da gec reddedilen yazim hicbir seyi degistirmez.
export function createLcxLearnedFloor({
    now = Date.now,
    storage = null,
    ttlMs = LCX_GAS_LEARN_TTL_MS,
    max = LCX_GAS_LEARN_MAX,
    loadTimeoutMs = LCX_GAS_LEARN_LOAD_TIMEOUT_MS,
    writeTimeoutMs = LCX_GAS_LEARN_WRITE_TIMEOUT_MS,
} = {}) {
    const cap = Math.max(0, Math.floor(max)) // negatif max: en eskiyi atma dongusu bos Map'te takilmasin
    const map = new Map() // anahtar -> { total: bigint, at: number }; ekleme sirasi = yas sirasi (en eski ilk)
    let hydrated = false
    let hydrating = null // ucakta olan yukleme (Promise)
    let stalled = false // yukleme loadTimeoutMs icinde bitmedi: sonraki cagrilar zamanlayici beklemeden bellekten cevap verir

    // Omur [at, at + ttlMs): now < at (saat geri alindi ya da bozuk ayna) canli SAYILMAZ, girdi omrunu uzatamaz.
    const live = (e) => {
        const age = now() - e.at
        return age >= 0 && age < ttlMs
    }
    const evict = () => {
        while (map.size > cap) map.delete(map.keys().next().value)
    }

    // null: ayna okunamadi; dizi: aynadaki gecerli ve canli girdiler [anahtar, girdi] (aynadaki sirayla, en eskiden en yeniye).
    async function readMirror() {
        try {
            const got = await storage.get(LCX_GAS_LEARNED_STORAGE_KEY)
            const obj = got && got[LCX_GAS_LEARNED_STORAGE_KEY]
            const entries = []
            if (obj && typeof obj === 'object') {
                for (const [k, v] of Object.entries(obj)) {
                    if (!LEARN_KEY_RE.test(k)) continue
                    if (!v || typeof v.total !== 'string' || !/^[0-9]{1,12}$/.test(v.total) || !Number.isFinite(v.at)) continue
                    const e = { total: BigInt(v.total), at: v.at }
                    if (e.total > 0n && live(e)) entries.push([k, e])
                }
            }
            return entries
        } catch {
            return null // ayna okunamadi: bellek-ici
        }
    }

    // Aynadaki girdiler ONE, bellektekiler (daha yeni) SONA girer; ayni anahtarda bellek kazanir. Tavan asilinca atilan EN ESKI
    // ayna girdisidir, yeni ogrenilen degil. Bellekte girdi varsa true doner (okunamayan donemde ogrenilenler aynaya yazilmali).
    function mergeMirror(entries) {
        const inMemory = [...map]
        map.clear()
        for (const [k, e] of entries) map.set(k, e)
        for (const [k, e] of inMemory) {
            map.delete(k)
            map.set(k, e)
        }
        evict()
        return inMemory.length > 0
    }

    function startLoad() {
        hydrating = readMirror().then(async (entries) => {
            hydrating = null
            stalled = false
            if (entries === null) return // okunamadi: bellek-ici; sonraki cagri yeniden dener
            const hadMemory = mergeMirror(entries)
            hydrated = true
            if (hadMemory) await writeMirror() // okunamayan / geciken donemde ogrenilenler simdi aynaya
        })
    }

    async function ensureHydrated() {
        if (hydrated) return
        if (!storage) {
            hydrated = true
            return
        }
        if (!hydrating) startLoad()
        if (stalled) return // onceki cagri zaman asimina ugradi: yukleme hala ucakta, beklemeden bellekten cevap ver
        let timer
        const timedOut = new Promise((resolve) => {
            timer = setTimeout(resolve, loadTimeoutMs, true)
        })
        const lost = await Promise.race([hydrating.then(() => false), timedOut])
        clearTimeout(timer)
        if (lost) stalled = true
    }

    async function writeMirror() {
        if (!storage || !hydrated) return
        let timer
        try {
            const obj = {}
            for (const [k, e] of map) if (live(e)) obj[k] = { total: e.total.toString(), at: e.at }
            // race `write`'a dinleyici baglar: zaman asimindan sonra gelen ret yakalanmamis ret olmaz (ayri .catch GEREKMEZ).
            const write = Promise.resolve(storage.set({ [LCX_GAS_LEARNED_STORAGE_KEY]: obj }))
            const timedOut = new Promise((resolve) => {
                timer = setTimeout(resolve, writeTimeoutMs)
            })
            await Promise.race([write, timedOut])
        } catch {
            /* ayna yazilamadi: bellek-ici */
        } finally {
            clearTimeout(timer)
        }
    }

    return {
        // Yeni toplami dondurur; gecersiz anahtar (ayna kalibi disi) ya da gecersiz callGasLimit icin null ve hicbir sey yazilmaz.
        async remember(key, callGasLimit, chainId) {
            if (typeof key !== 'string' || !LEARN_KEY_RE.test(key)) return null
            const total = lcxLearnedTotal(callGasLimit, chainId)
            if (total === null) return null
            await ensureHydrated() // ONCE yukle: yoksa servis isci yeniden basladiktan sonra ayna ezilir (hydrate-once-yaz)
            map.delete(key)
            map.set(key, { total, at: now() })
            evict()
            await writeMirror()
            return total
        },
        // bigint | null; TTL dolmus (now - at >= ttlMs) ya da gelecekteki (now < at) girdi silinir; sonuc lcxGasCap(chainId) ile sinirlanir.
        async recall(key, chainId) {
            await ensureHydrated()
            const e = map.get(key)
            if (!e) return null
            if (!live(e)) {
                map.delete(key)
                return null
            }
            return bigMin(e.total, lcxGasCap(chainId))
        },
        size: () => map.size,
        // Servis iscisi yeniden baslamasini taklit eder: bellegi bosaltir, aynaya DOKUNMAZ.
        reset() {
            map.clear()
            hydrated = false
            hydrating = null
            stalled = false
        },
    }
}
