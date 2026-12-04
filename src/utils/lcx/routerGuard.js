// LCX takas islemi DOGRULAYICISI -- eklentinin son savunma hatti. Saf modul: ag yok, chrome yok.
//
// Sunucumuz LCX'in build cevabini `{ tx: { to, data, value }, approval }` diye aktarir; arka plan
// imzalamadan ONCE her tx'i buradan gecirir ve herhangi bir uyumsuzlukta imzalamaz. Sebep: tx'in
// icerigi bizim degil LCX'in (ve sunucumuzun) elinden geliyor; kullanicinin gordugu/onayladigi
// teklifle (token, miktar, alici, alt sinir) calldata'nin bire bir ayni oldugunu cihazda biz
// kanitlamaliyiz.
//
// Kabul edilen router fonksiyonlari ENTRYPOINTS secici tablosundadir (anahtar: kucuk harfli 4 bayt
// secici; satir: { fn, enabled(chainId), read(d) }). Iki satir var: swapSplit (0xfc54261d; her LCX aginda acik) ve
// makerSwap (0xa565fdcc; yalniz makerChains.js'teki LCX_MAKER_CHAIN_IDS listesindeki aglarda acik: makerSwap'in TEK ag
// anahtari, kapatmak icin listeyi `[]` yap: makerSwap her agda 'selector' ile reddedilir). Satirin read(d)'si sicramasiz
// bacagi LcxTxMismatchError('data') ile reddeder.
// Tabloda olmayan her secici ve o agda `enabled` olmayan her satir 'selector' ile reddedilir:
// swapSplitWithFee (0x5e98574a), swapSplitAllowance (0xfd0f402c) ve permitBatchAndSwap (0x6ae1838b)
// dahil. Son ikisi Permit2 yoludur: onay hedefi router degil Permit2 olurdu. Yeni bir fonksiyon =
// bir ABI dizesi + bir tablo satiri + kendi kurali; testteki anahtar pini bilincli degisiklik ister.
//
// Imzalanacak calldata en fazla LCX_MAX_CALLDATA_BYTES (64 KiB) olabilir; asan govde 'data' ile
// reddedilir. Boyut siniri isi de sinirlar: cozum 1x okuma butcesiyle yapilir (decodeOnce), kanonik
// olmayan govde (ayni baytlara isaret eden ofsetler) ilk tekrar okumada 'data' ile duser.
// inspectLcxSwapTx dogrulanmis calldata'dan { minAmountOut, fn, poolHops, fallbackHops }
// doner (gaz kurallari sicrama sayisini popup'tan degil buradan alir); verifyLcxSwapTx eski dar
// donusunu ({ minAmountOut }) korur.
//
// Deadline kurali (F5): yalniz `now < deadline <= now + 3600`. LCX'in 300 sn kullandigi bir
// fikstur gozlemidir, sozlesme degil; 300'e ya da teklif zamanina cipalanmaz.

import { AbiCoder, Interface, getAddress, isHexString } from 'ethers'
import { LCX_ROUTERS } from './routers.js'
import { LCX_MAKER_CHAIN_IDS } from './makerChains.js'

// Router adresleri routers.js'te (tek kaynak; ATS komisyon manifestosu da oradan uretilir).
export { LCX_ROUTERS }

export const LCX_NATIVE = '0x0000000000000000000000000000000000000000'
export const SWAP_SPLIT_SELECTOR = '0xfc54261d'
export const MAKER_SWAP_SELECTOR = '0xa565fdcc'

// Imzalanacak calldata'nin ust siniri (bayt). Kayitli en buyuk build 17.924 bayt (makerSwap),
// swapSplit en cok 12.132 bayt.
export const LCX_MAX_CALLDATA_BYTES = 65_536

const SWAP_SPLIT_ABI =
    'function swapSplit(address tokenIn, address tokenOut, uint256 totalIn, uint256 minAmountOut, address recipient, uint256 deadline, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] legs) payable returns (uint256 amountOut)'

const MAKER_SWAP_ABI =
    'function makerSwap((address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline) a, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] poolLegs, (address target, address spender, uint256 amountIn, uint256 minOut, bytes data) m, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] fallbackLegs) payable returns (uint256 amountOut)'

const iface = new Interface([SWAP_SPLIT_ABI, MAKER_SWAP_ABI])

// ethers'in varsayilan okuma butcesi (veri boyunun 1024 kati).
const ETHERS_DEFAULT_MAX_INFLATION = 1024

// Kanonik ABI verisi her baytini tam bir kez okur: okuma butcesi 1x yeter. ethers'in 1024x varsayilani
// ayni baytlara isaret eden ofsetlere izin verir ve her cozulen tuple icin kalan tamponu kopyalar:
// 64 KiB'lik tek bir govde cozum + yeniden kodlamada 73 sn ve ~3 GB harcatir (arka plan servis isci
// donar, bellek biterse ret bile uretilemez). 1x butcede kanonik olmayan govde ilk tekrar okumada
// duser (cagiran 'data' firlatir). Senkron: ayar cozumden hemen sonra (hata dahil) geri alinir, arada
// baska kod calisamaz. Ayar cagrisi yoksa ya da bozulursa TypeError cagirandaki try'dan 'data' olur.
function decodeOnce(fn, data) {
    AbiCoder._setDefaultMaxInflation(1)
    try {
        return iface.decodeFunctionData(fn, data)
    } finally {
        AbiCoder._setDefaultMaxInflation(ETHERS_DEFAULT_MAX_INFLATION)
    }
}

// Router tablosu aramasi yalniz LCX_ROUTERS'in KENDI anahtarlariyla: '__proto__', 'toString' vb. bir
// prototip uyesini router sanmasin (ret 'chainId' ile gelsin, sonraki bir kuralla degil).
function routerFor(chainId) {
    return Object.prototype.hasOwnProperty.call(LCX_ROUTERS, chainId) ? LCX_ROUTERS[chainId] : undefined
}

const sumAmounts = (legs) => legs.reduce((sum, leg) => sum + leg.amountIn, 0n)
const countHops = (legs) => legs.reduce((sum, leg) => sum + leg.hops.length, 0)

// Secici tablosu. Anahtar KUCUK harfli secici. Satir:
//   fn      : Interface fonksiyon adi
//   enabled : (chainId) => boolean, satir bu agda acik mi; kapali satir bilinmeyen secici gibi reddedilir
//   read(d) : cozulmus argumandan { first, sums, poolHops, fallbackHops }; donusun yani sira LcxTxMismatchError('data') da
//             firlatabilir (iki satir da sicramasiz bacagi boyle reddeder; toplam esitliklerinden ONCE kosar)
//             first = { tokenIn, tokenOut, amountIn, minAmountOut, recipient, deadline }
//             sums  = [{ field, left, right }] (esitlik tutmazsa LcxTxMismatchError(field))
export const ENTRYPOINTS = Object.freeze({
    [SWAP_SPLIT_SELECTOR]: Object.freeze({
        fn: 'swapSplit',
        // Her LCX aginda acik (agin router'i kural 1'de zaten dogrulanir).
        enabled: () => true,
        read: (d) => {
            // Sicramasiz bacak router'da kesin geri doner (_assertRouteChains: nh == 0 -> BadRoute; Base ve
            // Celo kaynaklari): imzalanmaz. Aksi halde bos bacakli govde poolHops 0 (en kucuk rota) sayilirdi.
            if (d.legs.some((leg) => leg.hops.length === 0)) throw new LcxTxMismatchError('data')
            return {
                first: {
                    tokenIn: d.tokenIn,
                    tokenOut: d.tokenOut,
                    amountIn: d.totalIn,
                    minAmountOut: d.minAmountOut,
                    recipient: d.recipient,
                    deadline: d.deadline,
                },
                sums: [{ field: 'data', left: sumAmounts(d.legs), right: d.totalIn }],
                poolHops: countHops(d.legs),
                fallbackHops: 0,
            }
        },
    }),
    [MAKER_SWAP_SELECTOR]: Object.freeze({
        fn: 'makerSwap',
        // Yalniz LCX'in maker modulunun kurulu oldugu aglarda acik (makerChains.js: makerSwap'in TEK ag anahtari; liste `[]` ise her agda
        // 'selector'). includes siki karsilastirir: dize kimlik ('42161') satiri acmaz (kapali-basarisiz yon).
        enabled: (chainId) => LCX_MAKER_CHAIN_IDS.includes(chainId),
        read: (d) => {
            // Sicramasiz bacak (havuz ya da yedek) router'da CALISTIRILDIGI anda geri doner: cekirdek swapSplit bacaklari kosmadan once her
            // bacakta _assertRouteChains calistirir (nh == 0 -> BadRoute; Base ve Cronos kaynaklari); maker modulu havuz bacaklarini havuz payi
            // varken, yedek bacaklari maker sicramasi basarisiz olunca ayni swapSplit'e verir. Maker dolarsa yedek bacak hic kosmaz ama LCX'in neyi
            // dolduracagi imzadan once bilinemez: imzadan once ret kapali-basarisiz okumadir (K39.1). Kuralsiz satir o bacagi sicrama sayisina
            // katmaz ve gonderim yedegini kucultur. Bos yedek LISTESI (m.amountIn = 0) sicramasiz bacak DEGILDIR ve gecerli kalir. m.target,
            // m.spender, m.data ve sicrama icerikleri INCELENMEZ (K7).
            if (d.poolLegs.some((leg) => leg.hops.length === 0) || d.fallbackLegs.some((leg) => leg.hops.length === 0)) {
                throw new LcxTxMismatchError('data')
            }
            return {
                first: d.a,
                sums: [
                    // Havuz bacaklari + maker sicramasi = toplam girdi; yedek bacaklari = maker sicramasi.
                    { field: 'poolLegs', left: sumAmounts(d.poolLegs) + d.m.amountIn, right: d.a.amountIn },
                    { field: 'fallbackLegs', left: sumAmounts(d.fallbackLegs), right: d.m.amountIn },
                ],
                poolHops: countHops(d.poolLegs),
                fallbackHops: countHops(d.fallbackLegs),
            }
        },
    }),
})

// Tablo aramasi + satirin o agda acik olma kurali. Tabloda olmayan ya da bu agda kapali satir icin
// null doner (cagiran 'selector' firlatir). hasOwnProperty korumasi: '__proto__', 'toString' vb.
// secici gibi gelirse prototip zincirinden satir bulunmaz. Satir yalniz enabled(chainId) === true
// iken acilir (kapali-basarisiz: truthy bir deger, ornegin indexOf'un -1'i, satiri acmaz).
export function lcxEntrypointFor(selector, chainId, table = ENTRYPOINTS) {
    const row = Object.prototype.hasOwnProperty.call(table, selector) ? table[selector] : undefined
    return row && row.enabled(chainId) === true ? row : null
}

// Bir teklifin gecerlilik ust siniri: imzalanan tx en fazla bu kadar sure sonra bile gecerli
// kalabilir (saniye).
const MAX_DEADLINE_AHEAD_SEC = 3600n

export class LcxTxMismatchError extends Error {
    constructor(field, detail) {
        super(`LCX islemi dogrulanamadi: ${field}${detail ? ` (${detail})` : ''}`)
        this.name = 'LcxTxMismatchError'
        this.code = 'LCX_TX_MISMATCH'
        this.field = field
    }
}

// Gecersiz adres (undefined, bozuk dizge, kotu checksum) false doner: kapali basarisizlik.
function sameAddress(a, b) {
    try {
        return getAddress(a) === getAddress(b)
    } catch {
        return false
    }
}

// tx.value: ondalik dizge ("1000") ya da 0x onekli hex; yoksa 0. Baska her sey gecersiz.
function parseValue(raw) {
    if (raw === undefined || raw === null) return 0n
    if (typeof raw === 'bigint') return raw >= 0n ? raw : null
    if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 0 ? BigInt(raw) : null
    if (typeof raw === 'string' && /^(0x[0-9a-fA-F]+|[0-9]+)$/.test(raw)) return BigInt(raw)
    return null
}

/**
 * Kurallar sirayla (her ret LcxTxMismatchError(field)): chainId, tx, expect, to, data (hex ve
 * uzunluk), data (64 KiB siniri), selector (tabloda var ve bu agda acik), data (coz + kanonik
 * yeniden kodla), satirin kendi kurallari (swapSplit ve makerSwap: sicramasiz bacak -> data; makerSwap'ta havuz VE yedek
 * bacaklarina bakilir, bos yedek LISTESI gecerlidir: K39.1) ve toplam
 * esitlikleri (`field` satirdan), recipient, tokenIn, tokenOut, amountIn, minOut, deadline, value.
 * @param {{ chainId: number, tx: { to: string, data: string, value?: string },
 *   expect: { tokenIn: string, tokenOut: string, amountIn: bigint, minOut: bigint, recipient: string },
 *   now?: number }} p  `now` milisaniye (Date.now() biciminde).
 * @returns {{ minAmountOut: bigint, fn: string, poolHops: number, fallbackHops: number }}
 *   minAmountOut calldata'daki gercek alt sinir (>= expect.minOut); fn eslesen tablo satirinin
 *   fonksiyonu; poolHops/fallbackHops bacaklarin sicrama toplamlari (dogrulanmis calldata'dan).
 * @throws {LcxTxMismatchError} herhangi bir alan uymazsa; `field` hangisi oldugunu soyler.
 */
export function inspectLcxSwapTx({ chainId, tx, expect, now = Date.now() }) {
    const router = routerFor(chainId)
    if (!router) throw new LcxTxMismatchError('chainId')
    if (!tx || typeof tx !== 'object') throw new LcxTxMismatchError('tx')
    if (!expect || typeof expect !== 'object') throw new LcxTxMismatchError('expect')

    if (!sameAddress(tx.to, router)) throw new LcxTxMismatchError('to')

    const data = tx.data
    if (typeof data !== 'string' || !isHexString(data) || data.length < 10) {
        throw new LcxTxMismatchError('data')
    }
    // 64 KiB siniri: (data.length - 2) / 2 <= LCX_MAX_CALLDATA_BYTES. Tam sayi karsilastirmasi:
    // tek haneli (yarim bayt) hex kesir uretmez.
    if (data.length - 2 > 2 * LCX_MAX_CALLDATA_BYTES) throw new LcxTxMismatchError('data')

    const row = lcxEntrypointFor(data.slice(0, 10).toLowerCase(), chainId)
    if (!row) throw new LcxTxMismatchError('selector')

    let d
    try {
        d = decodeOnce(row.fn, data)
        // KANONIK calldata: ethers fazladan bayti (sona eklenen, ofset boslugu) sessizce yutar; ayni
        // cozumu veren baska bir bayt dizisi imzalatilmasin diye yeniden kodlayip birebir esit mi bakilir.
        if (iface.encodeFunctionData(row.fn, d).toLowerCase() !== data.toLowerCase()) {
            throw new LcxTxMismatchError('data')
        }
    } catch {
        throw new LcxTxMismatchError('data')
    }

    // Bacak toplami(lari) satirin kuralina gore esit olmali (F5: uc fiksturde esit); eksik/fazla bolme
    // mesru degil. Sirayla bakilir, ilk tutmayan raporlanir.
    const r = row.read(d)
    for (const sum of r.sums) {
        if (sum.left !== sum.right) throw new LcxTxMismatchError(sum.field)
    }

    const f = r.first
    if (!sameAddress(f.recipient, expect.recipient)) throw new LcxTxMismatchError('recipient')
    if (!sameAddress(f.tokenIn, expect.tokenIn)) throw new LcxTxMismatchError('tokenIn')
    if (!sameAddress(f.tokenOut, expect.tokenOut)) throw new LcxTxMismatchError('tokenOut')
    // Beklenen degerler bigint olmali: undefined/null/dizge/negatif karsilastirmayi sessizce
    // gecirirdi (`x < undefined` false). Bozuk beklenti kapali basarisizlik sayilir.
    if (typeof expect.amountIn !== 'bigint' || expect.amountIn <= 0n || f.amountIn !== expect.amountIn) {
        throw new LcxTxMismatchError('amountIn')
    }
    if (typeof expect.minOut !== 'bigint' || expect.minOut < 0n || f.minAmountOut < expect.minOut) {
        throw new LcxTxMismatchError('minOut')
    }

    if (typeof now !== 'number' || !Number.isFinite(now)) throw new LcxTxMismatchError('deadline')
    // deadline tam sayi oldugundan `deadline > now/1000` ile `deadline > floor(now/1000)` ayni,
    // ust sinir icin de oyle: karsilastirma BigInt saniyede, kesirli ms yuzunden kaymaz.
    const nowSec = BigInt(Math.floor(now / 1000))
    if (f.deadline <= nowSec || f.deadline > nowSec + MAX_DEADLINE_AHEAD_SEC) {
        throw new LcxTxMismatchError('deadline')
    }

    // Native girdi: router msg.value ile ceker, tam amountIn gonderilmeli. ERC-20 girdi: hicbir
    // native deger gonderilmemeli (aksi halde fazlasi router'da kalir).
    const value = parseValue(tx.value)
    const nativeIn = sameAddress(f.tokenIn, LCX_NATIVE)
    if (value === null || value !== (nativeIn ? expect.amountIn : 0n)) {
        throw new LcxTxMismatchError('value')
    }

    return { minAmountOut: f.minAmountOut, fn: row.fn, poolHops: r.poolHops, fallbackHops: r.fallbackHops }
}

/**
 * Eski dar arayuz: inspectLcxSwapTx ile ayni kurallar, donus YALNIZ { minAmountOut } (degismez).
 * @returns {{ minAmountOut: bigint }} calldata'daki gercek alt sinir (>= expect.minOut).
 * @throws {LcxTxMismatchError}
 */
export function verifyLcxSwapTx({ chainId, tx, expect, now = Date.now() }) {
    const { minAmountOut } = inspectLcxSwapTx({ chainId, tx, expect, now })
    return { minAmountOut }
}

/**
 * ERC-20 onayinin hedefi: `build.approval?.target ?? quote.spender`. O agin router'i degilse
 * (Permit2 dahil) imzalanmaz.
 * @returns {string} checksum'li router adresi.
 */
export function approvalTargetFor({ chainId, build, quote }) {
    const router = routerFor(chainId)
    if (!router) throw new LcxTxMismatchError('chainId')
    const target = build?.approval?.target ?? quote?.spender
    if (!sameAddress(target, router)) throw new LcxTxMismatchError('approval')
    return router
}
