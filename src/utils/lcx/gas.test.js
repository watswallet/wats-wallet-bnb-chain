// LCX GAZ KURALLARI (gas.js) -- saf modul testleri. Ag yok, chrome yok, ethers yok.
//
// Zincire bagli SAYILAR iki yerde durur: client/src/test-utils/kapiSonucu.js (KAPI_SONUCU) ve asagidaki "KAPI SONUCU'NA BAGLI
// SAYILAR" blogu; yalniz ilk describe onlari koda sabitler. Tablo (LCX_GAS_CAP_BY_CHAIN) degisirse once orasi duser ve
// duzeltme tek yerdedir. Diger her blok sayiyi lcxGasCap() / lcxMaxTotalGas() / lcxSendFallback()'ten ya da KAPI_SONUCU'ndan
// turetir. Her lcxMakerPossible / lcxPreviewGas vakasi `chains` gecirir (liste T14'ten beri dolu: yedi ag); YALNIZ iki adlandirilmis `it`
// varsayilan listeyi sinar (yedi agda maker olasi / 7_700_000n, Optimism 10'da degil / 4_800_000n; T14 onlari bilerek degistirdi).
import { describe, it, expect, vi, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import {
    LCX_GAS_PER_HOP_SPLIT,
    LCX_GAS_PER_HOP_MAKER,
    LCX_SWAP_GAS_FLOOR,
    LCX_MAKER_EXTRA_GAS,
    LCX_MAKER_FACTOR,
    LCX_GAS_UNKNOWN_HOPS,
    LCX_GAS_MAX_HOPS,
    LCX_GAS_STANDIN_MAX,
    LCX_GAS_CAP_BY_CHAIN,
    LCX_OP_FIXED_GAS,
    LCX_OP_MARGIN_PCT,
    LCX_MAKER_PREVIEW_MIN_USD,
    LCX_HINT_MIN,
    LCX_HINT_MAX,
    LCX_HINT_MARGIN_PCT,
    LCX_GAS_LEARN_TTL_MS,
    LCX_GAS_LEARN_MAX,
    LCX_GAS_LEARN_MARGIN_PCT,
    LCX_GAS_LEARN_LOAD_TIMEOUT_MS,
    LCX_GAS_LEARN_WRITE_TIMEOUT_MS,
    LCX_GAS_LEARNED_STORAGE_KEY,
    LCX_MAKER_CHAIN_IDS,
    isLcxHops,
    lcxEnvelope,
    lcxGasCap,
    lcxMaxTotalGas,
    lcxMakerPossible,
    lcxPreviewGas,
    lcxSendFallback,
    lcxSendGas,
    lcxEffectiveFallback,
    lcxEffectiveMaxTotal,
    lcxMakerBudget,
    lcxHintRaise,
    parseLcxGasHint,
    lcxHintToCallGas,
    lcxEoaGasLimit,
    lcxLearnKey,
    lcxLearnedTotal,
    createLcxLearnedFloor,
} from './gas.js'
import { LCX_MAKER_CHAIN_IDS as MAKER_CHAIN_IDS_SOURCE } from './makerChains.js'
import { LCX_NATIVE } from './routerGuard.js'
import { LCX_ROUTERS } from './routers.js'
import { LCX_SWAP_GAS_FALLBACK } from '../atsPaymaster.js'
import { KAPI_SONUCU } from '../../test-utils/kapiSonucu.js'
import { fakeStorage } from '../../test-utils/fakeStorage.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import nativeBuilds from './fixtures/gas-native-builds.json'

// Arbitrum USDC: yalniz "native olmayan girdi"yi temsil eder (sifir olmayan her adres olurdu).
const ERC20_ADDR = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const BASE_WETH = '0x4200000000000000000000000000000000000006'

// Sekiz LCX agi (zincir kimlikleri).
const LCX_CHAINS = [1, 56, 10, 8453, 25, 100, 137, 42161]
// lcxGasCap'in her FARKLI degeri icin bir ag (ilk gorulen): bugun [1, 100, 137]. Tablo degisirse izgara kendiliginden uyar.
const GRID_CHAINS = (() => {
    const seen = new Set()
    const out = []
    for (const c of LCX_CHAINS) {
        const cap = lcxGasCap(c)
        if (!seen.has(cap)) {
            seen.add(cap)
            out.push(c)
        }
    }
    return out
})()

// ---- KAPI SONUCU'NA BAGLI SAYILAR (tek duzenleme noktasi; tablo degisirse BURASI ve kapiSonucu.js) ----
const PIN = {
    cap16m: 16_477_216n,
    capGnosis: 14_700_000n,
    cap24m: 24_000_000n,
    maxTotal16m: 12_381_772n,
    maxTotalGnosis: 10_960_000n,
    maxTotal24m: 18_400_000n,
    gridChains: [1, 100, 137],
    propertyAChecks: 271, // OZELLIK A: izgara kontrol sayisi (maxTotal'a sigan yedekler)
    propertyBChecks: 28_305, // OZELLIK B: 3.145 (zincir, P, F) x 9 whole degeri
}

describe('KAPI SONUCU: cap tablosu', () => {
    it('KAPI_SONUCU nesnesi gas.js ile ayni: lcxMaxTotalGas ve lcxGasCap sinif basina sabitlenir', () => {
        expect(lcxMaxTotalGas(KAPI_SONUCU.chain.c16m)).toBe(KAPI_SONUCU.maxTotal16m)
        expect(lcxMaxTotalGas(KAPI_SONUCU.chain.gnosis)).toBe(KAPI_SONUCU.maxTotalGnosis)
        expect(lcxMaxTotalGas(KAPI_SONUCU.chain.c24m)).toBe(KAPI_SONUCU.maxTotal24m)
        expect(lcxGasCap(KAPI_SONUCU.chain.c16m)).toBe(KAPI_SONUCU.cap16m)
        expect(lcxGasCap(KAPI_SONUCU.chain.gnosis)).toBe(KAPI_SONUCU.capGnosis)
        expect(lcxGasCap(KAPI_SONUCU.chain.c24m)).toBe(KAPI_SONUCU.cap24m)
    })

    it('KAPI_SONUCU nesnesinin kendisi bu dosyadaki sayilara sabitlenir (kapiSonucu.js yanlis duzenlenirse duser)', () => {
        expect(KAPI_SONUCU.cap16m).toBe(PIN.cap16m)
        expect(KAPI_SONUCU.capGnosis).toBe(PIN.capGnosis)
        expect(KAPI_SONUCU.cap24m).toBe(PIN.cap24m)
        expect(KAPI_SONUCU.maxTotal16m).toBe(PIN.maxTotal16m)
        expect(KAPI_SONUCU.maxTotalGnosis).toBe(PIN.maxTotalGnosis)
        expect(KAPI_SONUCU.maxTotal24m).toBe(PIN.maxTotal24m)
        expect(KAPI_SONUCU.swapSplitFirstRefused).toEqual({ c16m: 31, gnosis: 28, c24m: 47 })
        expect(KAPI_SONUCU.makerFirstRefused).toEqual({ c16m: 40, gnosis: 35, c24m: 60 })
        expect(KAPI_SONUCU.chain).toEqual({ c16m: 8453, gnosis: 100, c24m: 137 })
        expect(Object.isFrozen(KAPI_SONUCU)).toBe(true)
        expect(Object.isFrozen(KAPI_SONUCU.chain)).toBe(true)
    })

    it('lcxGasCap: sekiz agin degeri (sekiz tablo satiri); tabloda olmayan HER deger EN DAR sinifi verir (K34.3, K30.1)', () => {
        expect(lcxGasCap(1)).toBe(16_477_216n)
        expect(lcxGasCap(8453)).toBe(16_477_216n)
        for (const c of [1, 56, 10, 8453, 25]) expect(lcxGasCap(c)).toBe(PIN.cap16m)
        expect(lcxGasCap(100)).toBe(14_700_000n)
        expect(lcxGasCap(137)).toBe(24_000_000n)
        expect(lcxGasCap(42161)).toBe(24_000_000n)
        expect(lcxGasCap('toString')).toBe(14_700_000n)
        expect(lcxGasCap('__proto__')).toBe(14_700_000n)
        expect(lcxGasCap(undefined)).toBe(14_700_000n)
        expect(lcxGasCap(999999)).toBe(14_700_000n)
        expect(lcxGasCap(137)).toBe(LCX_GAS_STANDIN_MAX)
    })

    it('lcxGasCap hicbir agda LCX_GAS_STANDIN_MAX in ustune cikmaz ve tablo donmustur', () => {
        for (const c of LCX_CHAINS) expect(lcxGasCap(c) <= LCX_GAS_STANDIN_MAX).toBe(true)
        expect(Object.isFrozen(LCX_GAS_CAP_BY_CHAIN)).toBe(true)
    })

    it('tabloda olmayan her deger EN DAR sinifi alir (Gnosis, 14_700_000n): bozuk kimlik ya da dokuzuncu ag yalniz daha erken reddedilir', () => {
        const enDar = Object.values(LCX_GAS_CAP_BY_CHAIN).reduce((a, b) => (b < a ? b : a))
        expect(enDar).toBe(KAPI_SONUCU.capGnosis)
        for (const c of ['toString', '__proto__', 'constructor', 'hasOwnProperty', undefined, null, NaN, -1, 0, 999999, 1.5, 'abc', true, '0x2105', ' 8453', '8453.0', Symbol('x')]) {
            expect(lcxGasCap(c), String(c)).toBe(enDar)
            expect(lcxMaxTotalGas(c), String(c)).toBe(KAPI_SONUCU.maxTotalGnosis)
        }
        expect(lcxGasCap('56')).toBe(KAPI_SONUCU.cap16m) // dize kimlik hala tablo anahtari
        expect(lcxLearnedTotal('90000000000', 999999)).toBe(enDar)
        expect(lcxPreviewGas({ chainId: 999999, tokenIn: ERC20_ADDR, hops: 64, usdIn: 10, chains: [] })).toBe(enDar)
    })

    it('cap tablosu LCX_ROUTERS ile baglidir: her router agi tabloda bir satira sahiptir ve tersi (dokuzuncu ag satirsiz yayinlanamaz)', () => {
        const sirali = (o) => Object.keys(o).map(Number).sort((a, b) => a - b)
        expect(sirali(LCX_GAS_CAP_BY_CHAIN)).toEqual(sirali(LCX_ROUTERS))
        expect(sirali(LCX_ROUTERS)).toEqual([...LCX_CHAINS].sort((a, b) => a - b))
        for (const c of LCX_CHAINS) expect(Object.hasOwn(LCX_GAS_CAP_BY_CHAIN, c), String(c)).toBe(true)
    })

    it('tavan kurali tabloda olmayan agda en dar sinifta: ilk reddedilen swapSplit P 28 (27 gecer), makerSwap P+F 35 (34 gecer)', () => {
        const ilk = KAPI_SONUCU.swapSplitFirstRefused.gnosis
        const ilkMaker = KAPI_SONUCU.makerFirstRefused.gnosis
        const split = (n) => ({ poolHops: Math.ceil(n / 2), fallbackHops: Math.floor(n / 2) })
        for (const chainId of [999999, 'toString', undefined]) {
            expect(lcxSendGas({ fn: 'swapSplit', poolHops: ilk - 1, chainId }).tooLarge, String(chainId)).toBe(false)
            expect(lcxSendGas({ fn: 'swapSplit', poolHops: ilk, chainId }).tooLarge, String(chainId)).toBe(true)
            expect(lcxSendGas({ fn: 'makerSwap', ...split(ilkMaker - 1), chainId }).tooLarge, String(chainId)).toBe(false)
            expect(lcxSendGas({ fn: 'makerSwap', ...split(ilkMaker), chainId }).tooLarge, String(chainId)).toBe(true)
        }
        expect(lcxSendGas({ fn: 'swapSplit', poolHops: 40, chainId: '0x2105' }).tooLarge).toBe(true)
    })

    it('lcxMaxTotalGas: 12_381_772n / 10_960_000n / 18_400_000n ve formul (cap - sabit pay) x 100 / 125', () => {
        expect(lcxMaxTotalGas(8453)).toBe(12_381_772n)
        expect(lcxMaxTotalGas(100)).toBe(10_960_000n)
        expect(lcxMaxTotalGas(137)).toBe(18_400_000n)
        for (const c of LCX_CHAINS) {
            expect(lcxMaxTotalGas(c)).toBe(((lcxGasCap(c) - LCX_OP_FIXED_GAS) * 100n) / 125n)
        }
        // Sekiz ag uc sinifta toplanir.
        expect(new Set(LCX_CHAINS.map(lcxMaxTotalGas))).toEqual(new Set([12_381_772n, 10_960_000n, 18_400_000n]))
    })

    it('izgara zincirleri tablodan turetilir: her farkli lcxGasCap degeri icin bir ag', () => {
        expect(GRID_CHAINS).toEqual(PIN.gridChains)
        expect(new Set(GRID_CHAINS.map(lcxGasCap)).size).toBe(new Set(LCX_CHAINS.map(lcxGasCap)).size)
    })

    // swapSplit: yedek 400 bin x P; makerSwap: 300 bin x (P + F) + 500 bin. Her zincir sinifi icin son gecen / ilk reddedilen.
    const CLASSES = [
        { sinif: '24 M sinifi', key: 'c24m', chains: [KAPI_SONUCU.chain.c24m, 42161] },
        { sinif: '16,48 M sinifi', key: 'c16m', chains: [KAPI_SONUCU.chain.c16m, 1] },
        { sinif: 'Gnosis', key: 'gnosis', chains: [KAPI_SONUCU.chain.gnosis] },
    ]

    for (const { sinif, key, chains } of CLASSES) {
        it(`tavan kurali swapSplit (${sinif}): ilk reddedilen P ${KAPI_SONUCU.swapSplitFirstRefused[key]}, bir eksigi gecer`, () => {
            const first = KAPI_SONUCU.swapSplitFirstRefused[key]
            for (const chainId of chains) {
                expect(lcxSendGas({ fn: 'swapSplit', poolHops: first - 1, chainId }).tooLarge).toBe(false)
                expect(lcxSendGas({ fn: 'swapSplit', poolHops: first, chainId }).tooLarge).toBe(true)
            }
        })

        it(`tavan kurali makerSwap (${sinif}): ilk reddedilen P+F ${KAPI_SONUCU.makerFirstRefused[key]}, bir eksigi gecer`, () => {
            const first = KAPI_SONUCU.makerFirstRefused[key]
            const split = (n) => ({ poolHops: Math.ceil(n / 2), fallbackHops: Math.floor(n / 2) })
            for (const chainId of chains) {
                expect(lcxSendGas({ fn: 'makerSwap', ...split(first - 1), chainId }).tooLarge).toBe(false)
                expect(lcxSendGas({ fn: 'makerSwap', ...split(first), chainId }).tooLarge).toBe(true)
            }
        })
    }

    it('esikler formulden de cikar: floor(maxTotal / 400 bin) + 1 ve floor((maxTotal - 500 bin) / 300 bin) + 1', () => {
        for (const { key, chains } of CLASSES) {
            for (const chainId of chains) {
                const mx = lcxMaxTotalGas(chainId)
                expect(Number(mx / LCX_GAS_PER_HOP_SPLIT) + 1).toBe(KAPI_SONUCU.swapSplitFirstRefused[key])
                expect(Number((mx - LCX_MAKER_EXTRA_GAS) / LCX_GAS_PER_HOP_MAKER) + 1).toBe(KAPI_SONUCU.makerFirstRefused[key])
            }
        }
    })

    it('onizleme tavani: 64 sicrama zincir 137 / zincir 1 / zincir 100 kendi lcxGasCap degerinde durur', () => {
        const at = (chainId) => lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: 64, usdIn: 10, chains: [] })
        expect(at(KAPI_SONUCU.chain.c24m)).toBe(24_000_000n)
        expect(at(1)).toBe(16_477_216n)
        expect(at(KAPI_SONUCU.chain.gnosis)).toBe(14_700_000n)
        expect(at(KAPI_SONUCU.chain.c24m)).toBe(KAPI_SONUCU.cap24m)
        expect(at(KAPI_SONUCU.chain.c16m)).toBe(KAPI_SONUCU.cap16m)
        expect(at(KAPI_SONUCU.chain.gnosis)).toBe(KAPI_SONUCU.capGnosis)
    })
})

describe('sabitler', () => {
    it('LCX_SWAP_GAS_FLOOR atsPaymaster.LCX_SWAP_GAS_FALLBACK ile esittir', () => {
        expect(LCX_SWAP_GAS_FLOOR).toBe(LCX_SWAP_GAS_FALLBACK)
        expect(LCX_SWAP_GAS_FLOOR).toBe(1_000_000n)
    })

    it('yerel sifir adres LCX_NATIVE ile esittir (gas.js routerGuard import etmez; esitligi bu test sabitler)', () => {
        const zero = '0x0000000000000000000000000000000000000000'
        expect(zero).toBe(LCX_NATIVE)
        // Native girdi gercekten native sayilir: LCX_NATIVE ile maker dali her listede kapali.
        expect(lcxMakerPossible({ chainId: 137, tokenIn: LCX_NATIVE, usdIn: 1_000_000, chains: [137] })).toBe(false)
    })

    it('LCX_MAKER_CHAIN_IDS donmus ve dolu: yedi ag (T14 bu pini bilerek degistirdi); gas.js ayni nesneyi yeniden disa aktarir', () => {
        expect(Object.isFrozen(LCX_MAKER_CHAIN_IDS)).toBe(true)
        expect(LCX_MAKER_CHAIN_IDS).toEqual([1, 56, 137, 100, 25, 42161, 8453])
        expect(LCX_MAKER_CHAIN_IDS).toBe(MAKER_CHAIN_IDS_SOURCE)
    })

    it('LCX_GAS_STANDIN_MAX 24_000_000n; spec 2 tablosundaki sabitler ve iki ayna zaman asimi (okuma, yazma: tabloya T19 ekler) degerlerindedir', () => {
        expect(LCX_GAS_STANDIN_MAX).toBe(24_000_000n)
        expect(LCX_GAS_PER_HOP_SPLIT).toBe(400_000n)
        expect(LCX_GAS_PER_HOP_MAKER).toBe(300_000n)
        expect(LCX_MAKER_EXTRA_GAS).toBe(500_000n)
        expect(LCX_MAKER_FACTOR).toBe(2n)
        expect(LCX_GAS_UNKNOWN_HOPS).toBe(12)
        expect(LCX_GAS_MAX_HOPS).toBe(64)
        expect(LCX_OP_FIXED_GAS).toBe(1_000_000n)
        expect(LCX_OP_MARGIN_PCT).toBe(25n)
        expect(LCX_MAKER_PREVIEW_MIN_USD).toBe(250_000)
        expect(LCX_HINT_MIN).toBe(100_000n)
        expect(LCX_HINT_MAX).toBe(30_000_000n)
        expect(LCX_HINT_MARGIN_PCT).toBe(25n)
        expect(LCX_GAS_LEARN_TTL_MS).toBe(1_200_000)
        expect(LCX_GAS_LEARN_MAX).toBe(32)
        expect(LCX_GAS_LEARN_MARGIN_PCT).toBe(105n)
        expect(LCX_GAS_LEARN_LOAD_TIMEOUT_MS).toBe(500)
        expect(LCX_GAS_LEARN_WRITE_TIMEOUT_MS).toBe(500)
        expect(LCX_GAS_LEARNED_STORAGE_KEY).toBe('lcx_gas_learned')
    })
})

describe('isLcxHops', () => {
    it('1 ve 64 gecerli', () => {
        expect(isLcxHops(1)).toBe(true)
        expect(isLcxHops(64)).toBe(true)
        expect(isLcxHops(12)).toBe(true)
    })

    it('0, 65, kesir, NaN, dize, undefined, null, bigint gecersiz', () => {
        for (const h of [0, 65, 1.5, NaN, Infinity, -1, '5', undefined, null, 5n, [], {}]) expect(isLcxHops(h)).toBe(false)
    })
})

describe('lcxEnvelope', () => {
    it('1 ve 2 sicrama 1 M tabanindadir; 3 sicrama 1_200_000n; 11 sicrama 4_400_000n', () => {
        expect(lcxEnvelope(1, 400_000n)).toBe(1_000_000n)
        expect(lcxEnvelope(2, 400_000n)).toBe(1_000_000n)
        expect(lcxEnvelope(3, 400_000n)).toBe(1_200_000n)
        expect(lcxEnvelope(11, 400_000n)).toBe(4_400_000n)
    })

    it('bilinmeyen / gecersiz sicrama sayisi 12 sicrama sayilir (4_800_000n)', () => {
        expect(lcxEnvelope(undefined, 400_000n)).toBe(4_800_000n)
        expect(lcxEnvelope(65, 400_000n)).toBe(4_800_000n)
        expect(lcxEnvelope(null, 400_000n)).toBe(4_800_000n)
        expect(lcxEnvelope('5', 400_000n)).toBe(4_800_000n)
        expect(lcxEnvelope(0, 400_000n)).toBe(4_800_000n)
    })

    it('maker sabiti (300 bin) ile de 1 M tabanina oturur', () => {
        expect(lcxEnvelope(3, 300_000n)).toBe(1_000_000n)
        expect(lcxEnvelope(10, 300_000n)).toBe(3_000_000n)
        expect(lcxEnvelope(undefined, 300_000n)).toBe(3_600_000n)
    })
})

describe('lcxMakerPossible', () => {
    const base = { chainId: 137, tokenIn: ERC20_ADDR, usdIn: 1_000_000, chains: [137] }

    it('ERC-20, listedeki ag, buyuk tutar: olasi', () => {
        expect(lcxMakerPossible(base)).toBe(true)
    })

    it('native girdi hicbir zaman maker olmaz', () => {
        expect(lcxMakerPossible({ ...base, tokenIn: LCX_NATIVE })).toBe(false)
    })

    it('listede olmayan ag: false', () => {
        expect(lcxMakerPossible({ ...base, chainId: 10 })).toBe(false)
        expect(lcxMakerPossible({ ...base, chains: [] })).toBe(false)
    })

    it('249_999 $ false; 250_000 $ true', () => {
        expect(lcxMakerPossible({ ...base, usdIn: 249_999 })).toBe(false)
        expect(lcxMakerPossible({ ...base, usdIn: 250_000 })).toBe(true)
    })

    it('bilinmeyen tutar (null, undefined, NaN, sayi olmayan) "olasi" sayilir: yuksek tarafa hata', () => {
        for (const usdIn of [null, undefined, NaN, Infinity, '10', {}]) {
            expect(lcxMakerPossible({ ...base, usdIn })).toBe(true)
        }
    })

    it('zincir kimligi dize gelirse de listeyle sayi olarak karsilastirilir (dize kimlik maker dalini dusurmez: dusuk onizleme guvensiz yon)', () => {
        expect(lcxMakerPossible({ ...base, chainId: '137' })).toBe(true)
        expect(lcxMakerPossible({ ...base, chainId: '10' })).toBe(false)
        expect(lcxMakerPossible({ ...base, chainId: 'abc' })).toBe(false)
        expect(lcxMakerPossible({ ...base, chainId: undefined })).toBe(false)
        expect(lcxMakerPossible({ ...base, chainId: null })).toBe(false)
        // lcxPreviewGas ayni kimlikle ayni maker onizlemesini verir (yalniz lcxGasCap dize anahtari degil sayi arar)
        const preview = (chainId) => lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: 10, usdIn: 1_000_000, chains: [137] })
        expect(preview('137')).toBe(preview(137))
        expect(preview(137)).toBe(6_500_000n)
    })

    it('varsayilan liste: lcxMakerPossible yedi maker agda true, Optimism 10 da false', () => {
        const MAKER_AGLARI = [1, 56, 137, 100, 25, 42161, 8453]
        expect(LCX_CHAINS.filter((c) => !MAKER_AGLARI.includes(c))).toEqual([10])
        for (const chainId of LCX_CHAINS) {
            const beklenen = MAKER_AGLARI.includes(chainId)
            expect(lcxMakerPossible({ chainId, tokenIn: ERC20_ADDR, usdIn: 1_000_000 }), String(chainId)).toBe(beklenen)
            expect(lcxMakerPossible({ chainId, tokenIn: ERC20_ADDR }), String(chainId)).toBe(beklenen)
        }
    })
})

describe('lcxPreviewGas', () => {
    it('bilinmeyen sicrama, ERC-20, maker yok: 4_800_000n', () => {
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: undefined, usdIn: 10, chains: [] })).toBe(4_800_000n)
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: 'x', usdIn: 10, chains: [] })).toBe(4_800_000n)
    })

    it('bilinmeyen sicrama, maker olasi: 7_700_000n', () => {
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: undefined, usdIn: undefined, chains: [137] })).toBe(7_700_000n)
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: null, usdIn: 1_000_000, chains: [137] })).toBe(7_700_000n)
    })

    it('native girdi 1 sicrama: 1_000_000n (maker listede olsa da)', () => {
        expect(lcxPreviewGas({ chainId: 137, tokenIn: LCX_NATIVE, hops: 1, usdIn: 10, chains: [] })).toBe(1_000_000n)
        expect(lcxPreviewGas({ chainId: 137, tokenIn: LCX_NATIVE, hops: 1, usdIn: 1_000_000, chains: [137] })).toBe(1_000_000n)
    })

    it('64 sicrama zincir basina kendi lcxGasCap degerinde kisilir', () => {
        const at = (chainId) => lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: 64, usdIn: 10, chains: [] })
        expect(at(137)).toBe(lcxGasCap(137))
        expect(at(1)).toBe(lcxGasCap(1))
        expect(at(100)).toBe(lcxGasCap(100))
        // maker dali da ayni tavanda
        const maker = (chainId) => lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: 64, usdIn: 1_000_000, chains: [chainId] })
        for (const chainId of GRID_CHAINS) expect(maker(chainId)).toBe(lcxGasCap(chainId))
    })

    it('usdIn 249_999, 10 sicrama: maker degil, 4_000_000n; usdIn 250_000: maker, 6_500_000n', () => {
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: 10, usdIn: 249_999, chains: [137] })).toBe(4_000_000n)
        expect(lcxPreviewGas({ chainId: 137, tokenIn: ERC20_ADDR, hops: 10, usdIn: 250_000, chains: [137] })).toBe(6_500_000n)
    })

    it('maker listesinde olmayan agda buyuk tutar da swapSplit zarfidir', () => {
        expect(lcxPreviewGas({ chainId: 10, tokenIn: ERC20_ADDR, hops: 10, usdIn: 5_000_000, chains: [137] })).toBe(4_000_000n)
    })

    it('varsayilan liste: lcxPreviewGas ERC-20 bilinmeyen sicrama yedi agda 7_700_000n, Optimism 10 da 4_800_000n', () => {
        // Maker dali: 2n x (12 sicrama x 300_000n) + 500_000n = 7_700_000n (her agin tavaninin altinda); Optimism listede degil: swapSplit zarfi.
        for (const chainId of LCX_CHAINS) {
            const beklenen = chainId === 10 ? 4_800_000n : 7_700_000n
            expect(lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: undefined, usdIn: 1_000_000 }), String(chainId)).toBe(beklenen)
        }
    })
})

describe('kapatma anahtari: liste [] iken gas.js varsayilanlari maker dalini kapatir', () => {
    afterAll(() => {
        vi.doUnmock('./makerChains.js')
        vi.resetModules()
    })

    it('chains verilmeden: lcxMakerPossible her agda false, lcxPreviewGas 4_800_000n sinifi; ayni ag acik listeyle maker olur', async () => {
        vi.resetModules()
        vi.doMock('./makerChains.js', () => ({ LCX_MAKER_CHAIN_IDS: Object.freeze([]) }))
        const g = await import('./gas.js')
        for (const chainId of LCX_CHAINS) {
            expect(g.lcxMakerPossible({ chainId, tokenIn: ERC20_ADDR, usdIn: 1_000_000 }), String(chainId)).toBe(false)
            expect(g.lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: undefined, usdIn: 1_000_000 }), String(chainId)).toBe(4_800_000n)
        }
        // Fark yalniz listeden gelir: ayni cagri acik `chains` ile maker olasidir.
        expect(g.lcxMakerPossible({ chainId: 42161, tokenIn: ERC20_ADDR, usdIn: 1_000_000, chains: [42161] })).toBe(true)
    })
})

describe('lcxSendFallback', () => {
    it('swapSplit: max(1 M, 400 bin x P)', () => {
        expect(lcxSendFallback('swapSplit', 1)).toBe(1_000_000n)
        expect(lcxSendFallback('swapSplit', 2)).toBe(1_000_000n)
        expect(lcxSendFallback('swapSplit', 3)).toBe(1_200_000n)
        expect(lcxSendFallback('swapSplit', 5)).toBe(2_000_000n)
        expect(lcxSendFallback('swapSplit', 34)).toBe(13_600_000n)
        expect(lcxSendFallback('swapSplit', 55)).toBe(22_000_000n)
        expect(lcxSendFallback('swapSplit', 407)).toBe(162_800_000n)
    })

    it('swapSplit yedek sicrama sayisini yok sayar', () => {
        expect(lcxSendFallback('swapSplit', 5, 99)).toBe(2_000_000n)
    })

    it('makerSwap: max(1 M, 300 bin x (P + F) + 500 bin)', () => {
        expect(lcxSendFallback('makerSwap', 27, 27)).toBe(16_700_000n)
        expect(lcxSendFallback('makerSwap', 30, 28)).toBe(17_900_000n)
        expect(lcxSendFallback('makerSwap', 21, 21)).toBe(13_100_000n)
        expect(lcxSendFallback('makerSwap', 24, 24)).toBe(14_900_000n)
        expect(lcxSendFallback('makerSwap', 0, 0)).toBe(1_000_000n)
        expect(lcxSendFallback('makerSwap', 5)).toBe(2_000_000n)
    })

    it('gecersiz sicrama sayisi ya da fn: TypeError', () => {
        for (const bad of [1.5, -1, NaN, Infinity, '3', null, 3n]) {
            expect(() => lcxSendFallback('swapSplit', bad)).toThrow(TypeError)
            expect(() => lcxSendFallback('makerSwap', 3, bad)).toThrow(TypeError)
        }
        expect(() => lcxSendFallback('swapSplit', undefined)).toThrow(TypeError)
        expect(() => lcxSendFallback('makerSwap', null, 3)).toThrow(TypeError)
        for (const fn of ['swapSplitWithFee', 'swap', '', undefined, null, 'toString']) {
            expect(() => lcxSendFallback(fn, 3, 3)).toThrow(TypeError)
        }
    })
})

describe('lcxSendGas', () => {
    const MAX24 = KAPI_SONUCU.maxTotal24m
    const P137 = (poolHops, extra = {}) => lcxSendGas({ fn: 'swapSplit', poolHops, chainId: 137, ...extra })

    it('swapSplit 1 sicrama, ipucu yok: tanimlayici YOK (lcxGas null), tavana sigar', () => {
        expect(P137(1)).toStrictEqual({ fallback: 1_000_000n, maxTotal: MAX24, tooLarge: false, lcxGas: null })
    })

    it('swapSplit 2 sicrama + ipucu 627_841n: yalniz ipucu anahtari', () => {
        expect(P137(2, { hint: 627_841n }).lcxGas).toStrictEqual({ fallback: 1_000_000n, maxTotal: 18_400_000n, hint: 627_841n })
        expect(P137(2, { hint: 627_841n }).lcxGas).toStrictEqual({ fallback: 1_000_000n, maxTotal: MAX24, hint: 627_841n })
    })

    it('swapSplit 5 sicrama: yedek 1 M tabanini asiyor, ipucu yok: ne hint ne maker anahtari', () => {
        expect(P137(5)).toStrictEqual({
            fallback: 2_000_000n,
            maxTotal: 18_400_000n,
            tooLarge: false,
            lcxGas: { fallback: 2_000_000n, maxTotal: 18_400_000n },
        })
    })

    it('makerSwap her zaman tanimlayici tasir; (30, 28) Arbitrum', () => {
        expect(lcxSendGas({ fn: 'makerSwap', poolHops: 30, fallbackHops: 28, chainId: 42161 })).toStrictEqual({
            fallback: 17_900_000n,
            maxTotal: 18_400_000n,
            tooLarge: false,
            lcxGas: { fallback: 17_900_000n, maxTotal: 18_400_000n, maker: true },
        })
        // en kucuk maker: yedek 1 M tabaninda ama tanimlayici yine var
        expect(lcxSendGas({ fn: 'makerSwap', poolHops: 0, fallbackHops: 0, chainId: 42161 }).lcxGas).toStrictEqual({
            fallback: 1_000_000n,
            maxTotal: 18_400_000n,
            maker: true,
        })
    })

    it('maker ve ipucu birlikte: ikisi de yazilir', () => {
        expect(lcxSendGas({ fn: 'makerSwap', poolHops: 3, fallbackHops: 3, hint: 500_000n, chainId: 137 }).lcxGas).toStrictEqual({
            fallback: 2_300_000n,
            maxTotal: 18_400_000n,
            hint: 500_000n,
            maker: true,
        })
    })

    it('swapSplit 1 sicrama + ipucu: tanimlayici yalniz ipucunu tasir', () => {
        expect(P137(1, { hint: 409_407n }).lcxGas).toStrictEqual({ fallback: 1_000_000n, maxTotal: MAX24, hint: 409_407n })
    })

    it('tooLarge, fallback > maxTotal ile ayni; ayri `maxTotal` alani lcxMaxTotalGas ile ayni', () => {
        for (const chainId of LCX_CHAINS) {
            for (const poolHops of [1, 20, 30, 31, 46, 47, 64]) {
                const r = lcxSendGas({ fn: 'swapSplit', poolHops, chainId })
                expect(r.maxTotal).toBe(lcxMaxTotalGas(chainId))
                expect(r.fallback).toBe(lcxSendFallback('swapSplit', poolHops))
                expect(r.tooLarge).toBe(r.fallback > r.maxTotal)
            }
        }
    })

    it('dusman 407 sicramali swapSplit: her agda tooLarge, yedek 162_800_000n', () => {
        for (const chainId of LCX_CHAINS) {
            const r = lcxSendGas({ fn: 'swapSplit', poolHops: 407, chainId })
            expect(r.tooLarge).toBe(true)
            expect(r.fallback).toBe(162_800_000n)
        }
    })

    it('bilinmeyen fn ya da gecersiz sicrama: TypeError', () => {
        expect(() => lcxSendGas({ fn: 'swapSplitWithFee', poolHops: 3, chainId: 137 })).toThrow(TypeError)
        expect(() => lcxSendGas({ fn: 'swapSplit', poolHops: 1.5, chainId: 137 })).toThrow(TypeError)
    })
})

describe('parseLcxGasHint', () => {
    it('ondalik dize ve 100_000 .. 30_000_000 penceresi', () => {
        expect(parseLcxGasHint('99999')).toBeNull()
        expect(parseLcxGasHint('100000')).toBe(100_000n)
        expect(parseLcxGasHint('409407')).toBe(409_407n)
        expect(parseLcxGasHint('30000000')).toBe(30_000_000n)
        expect(parseLcxGasHint('30000001')).toBeNull()
        expect(parseLcxGasHint('999999999')).toBeNull()
    })

    it('sifir, harf, 11 hane, 10 hane ustu, sayi, kesir, bosluk, onaltilik, ussel, bos, null, undefined, bas sifir: null', () => {
        for (const raw of [
            '0', 'abc', '12345678901', '1000000000', 409407, 409407n, '409407.5', ' 12', '12 ', '0x10', '1e6', '', null, undefined,
            '0100000', '-100000', '+100000', '\uFF11\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10', {}, [], true,
        ]) {
            expect(parseLcxGasHint(raw)).toBeNull()
        }
    })

    it('PENCERENIN ICINDE kalan ama kanonik olmayan dizeler null: bicim kurali pencereden bagimsiz sabitlenir (bosluk, onaltilik, ikili, sekizlik, alt cizgi)', () => {
        // BigInt() bu dizelerin on ikisini de 409407n (pencere icinde) yapar: onlari reddeden yalniz bicim kuralidir, 100_000 siniri degil.
        const asNumber = [' 409407', '409407 ', '409407\n', '\t409407', '0x63F3F', '0X63F3F', '0b1100011111100111111', '0o1437477', '409407\r\n', '\n409407', '+409407', '409407\r']
        for (const raw of asNumber) {
            expect(BigInt(raw)).toBe(409_407n)
            expect(parseLcxGasHint(raw)).toBeNull()
        }
        // Kalanlar BigInt'te hata verir (SyntaxError): yine hepsi null.
        for (const raw of ['409_407', '409407n', '409407.0', '4.09407e5', '409,407']) {
            expect(parseLcxGasHint(raw)).toBeNull()
        }
        // Karsit kontrol: kanonik bicim kabul edilir.
        expect(parseLcxGasHint('409407')).toBe(409_407n)
    })

    it('13 kayitli native build ipucunun hepsi pencerenin icindedir', () => {
        for (const r of nativeBuilds.rows) expect(parseLcxGasHint(r.hint)).not.toBeNull()
    })
})

describe('lcxHintToCallGas', () => {
    it('ceil(h x 100 / 125) - 6000', () => {
        expect(lcxHintToCallGas(409_407n)).toBe(321_526n)
        expect(lcxHintToCallGas(402_488n)).toBe(315_991n)
        expect(lcxHintToCallGas(100_000n)).toBe(74_000n)
        expect(lcxHintToCallGas(627_841n)).toBe(496_273n)
        expect(lcxHintToCallGas(1_800_000n)).toBe(1_434_000n)
    })

    it('yukari yuvarlar (kesirli kati ceil)', () => {
        // 125'in tam kati: yuvarlama yok; bir fazlasi bir yukari
        expect(lcxHintToCallGas(125_000n)).toBe(94_000n)
        expect(lcxHintToCallGas(125_001n)).toBe(94_001n)
    })
})

describe('lcxEffectiveFallback / lcxEffectiveMaxTotal', () => {
    it('gecerli degerler oldugu gibi; gecersiz yedek 1 M tabani', () => {
        expect(lcxEffectiveFallback({ fallback: 17_900_000n })).toBe(17_900_000n)
        for (const lcxGas of [undefined, null, {}, { fallback: 0n }, { fallback: -1n }, { fallback: 17_900_000 }, { fallback: '17900000' }]) {
            expect(lcxEffectiveFallback(lcxGas)).toBe(1_000_000n)
        }
    })

    it('gecersiz maxTotal -> fallback; gecersiz fallback -> 1 M tabani', () => {
        expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal: 18_400_000n })).toBe(18_400_000n)
        for (const maxTotal of [undefined, null, 0n, -1n, 18_400_000, '18400000']) {
            expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal })).toBe(17_900_000n)
        }
        expect(lcxEffectiveMaxTotal({ maxTotal: 0n })).toBe(1_000_000n)
        expect(lcxEffectiveMaxTotal(undefined)).toBe(1_000_000n)
        expect(lcxEffectiveMaxTotal({ maxTotal: 18_400_000n })).toBe(18_400_000n)
    })

    it('tutarsiz tanimlayici: maxTotal etkin yedegin ALTINDAYSA yedege iner (K30.3); esit ve ustu degismez', () => {
        expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal: 12_381_772n })).toBe(17_900_000n)
        expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal: 17_899_999n })).toBe(17_900_000n)
        expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal: 17_900_000n })).toBe(17_900_000n)
        expect(lcxEffectiveMaxTotal({ fallback: 17_900_000n, maxTotal: 17_900_001n })).toBe(17_900_001n)
        expect(lcxEffectiveMaxTotal({ fallback: 0n, maxTotal: 500_000n })).toBe(1_000_000n) // etkin yedek 1 M tabani
        expect(lcxEffectiveMaxTotal({ maxTotal: 999_999n })).toBe(1_000_000n)
        expect(lcxEffectiveMaxTotal({ maxTotal: 1_000_000n })).toBe(1_000_000n)
    })

    it('tutarsiz maker tanimlayici (yedek > maxTotal): butce ve EOA limiti yedegin altina inmez; tutarli tanimlayicilar ve olculen figur degismez', () => {
        // Raporun iki degeri: yedek 17_900_000n, maxTotal 12_381_772n (16,48 M sinifi tavanindan turetilmis maxTotal).
        expect(lcxMakerBudget(0n, { fallback: 17_900_000n, maxTotal: 12_381_772n })).toBe(17_900_000n)
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true, fallback: 17_900_000n, maxTotal: 12_381_772n })).toBe(17_921_000n)
        // Degismeyenler.
        expect(lcxMakerBudget(20_000_000n, { fallback: 17_900_000n, maxTotal: 12_381_772n })).toBe(20_000_000n)
        expect(lcxMakerBudget(15_200_000n, { fallback: 17_900_000n, maxTotal: 18_400_000n })).toBe(18_400_000n)
        expect(lcxMakerBudget(0n, { fallback: 17_900_000n, maxTotal: 18_400_000n })).toBe(17_900_000n)
    })
})

describe('lcxHintRaise / lcxMakerBudget', () => {
    it('ipucu yukseltir ama 2 x yerel ile sinirlidir: 594_000n + ipucu 1_800_000n + maxTotal 18_400_000n -> 1_188_000n', () => {
        expect(lcxHintRaise(594_000n, 1_800_000n, { maxTotal: 18_400_000n })).toBe(1_188_000n)
        expect(lcxHintRaise(594_000n, 1_800_000n, { maxTotal: 18_400_000n, fallback: 1_000_000n })).toBe(1_188_000n)
    })

    it('ipucu yerelin altindaysa degismez (100_000n, null, gecersiz tur)', () => {
        const g = { maxTotal: 18_400_000n }
        expect(lcxHintRaise(594_000n, 100_000n, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, null, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, undefined, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, 0n, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, -5n, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, 1_800_000, g)).toBe(594_000n)
        expect(lcxHintRaise(594_000n, '1800000', g)).toBe(594_000n)
    })

    it('ipucu 2 x yerelin altinda ise ipucunun cagri gazina yukselir', () => {
        // hintToCallGas(700_000n) = 560_000 - 6000 = 554_000 -> yerel 500_000n yukselir (2 x yerel = 1 M daha buyuk)
        expect(lcxHintRaise(500_000n, 700_000n, { maxTotal: 18_400_000n })).toBe(554_000n)
    })

    it('ipucu maxTotal da durur: uc yonlu min (ipucu cagri gazi ve 2 x yerel ikisi de maxTotal den buyuk)', () => {
        expect(lcxHintToCallGas(30_000_000n)).toBe(23_994_000n)
        expect(2n * 7_994_000n).toBe(15_988_000n)
        expect(lcxHintRaise(7_994_000n, 30_000_000n, { maxTotal: 12_381_772n })).toBe(12_381_772n)
        // maxTotal gecersizse fallback'e iner: hicbir buyutme yok
        expect(lcxHintRaise(594_000n, 1_800_000n, { fallback: 700_000n, maxTotal: 0n })).toBe(700_000n)
    })

    it('lcxMakerBudget: bagli hesap, olculen 15_200_000n, (30, 28) Arbitrum -> 18_400_000n (eski kural 30_400_000n)', () => {
        const g = { fallback: 17_900_000n, maxTotal: 18_400_000n }
        expect(lcxMakerBudget(15_200_000n, g)).toBe(18_400_000n)
        expect(2n * 15_200_000n).toBe(30_400_000n)
    })

    it('lcxMakerBudget: olcum yoksa (0n) yedek; olculen figur sikistirilmaz', () => {
        const g = { fallback: 17_900_000n, maxTotal: 18_400_000n }
        expect(lcxMakerBudget(0n, g)).toBe(17_900_000n)
        expect(lcxMakerBudget(20_000_000n, g)).toBe(20_000_000n)
        expect(lcxMakerBudget(18_400_000n, g)).toBe(18_400_000n)
        expect(lcxMakerBudget(18_400_001n, g)).toBe(18_400_001n)
    })

    it('lcxMakerBudget: gecersiz maxTotal fallback sayilir, hicbir kat buyutmesi yok', () => {
        expect(lcxMakerBudget(15_200_000n, { fallback: 17_900_000n, maxTotal: 0n })).toBe(17_900_000n)
        expect(lcxMakerBudget(15_200_000n, { fallback: 17_900_000n })).toBe(17_900_000n)
        expect(lcxMakerBudget(15_200_000n, { fallback: 17_900_000n, maxTotal: 18_400_000 })).toBe(17_900_000n)
    })

    it('lcxMakerBudget: gecersiz fallback 1 M tabanidir', () => {
        expect(lcxMakerBudget(300_000n, { maxTotal: 18_400_000n })).toBe(1_000_000n)
        expect(lcxMakerBudget(300_000n, { fallback: 0n, maxTotal: 18_400_000n })).toBe(1_000_000n)
        expect(lcxMakerBudget(300_000n, undefined)).toBe(1_000_000n)
    })

    it('lcxMakerBudget: kucuk olculen figur 2 katina cikar ama yedegin altina inmez', () => {
        expect(lcxMakerBudget(2_000_000n, { fallback: 1_000_000n, maxTotal: 18_400_000n })).toBe(4_000_000n)
        expect(lcxMakerBudget(2_000_000n, { fallback: 6_000_000n, maxTotal: 18_400_000n })).toBe(6_000_000n)
    })
})

describe('lcxEoaGasLimit (birim: TX gazi)', () => {
    it('ipucu yok: yerel aynen', () => {
        expect(lcxEoaGasLimit({ local: 300_000n })).toBe(300_000n)
    })

    it('ipucu <= 2 x yerel: max(yerel, ipucu); ipucu > 2 x yerel atilir', () => {
        expect(lcxEoaGasLimit({ local: 300_000n, hint: 450_000n })).toBe(450_000n)
        expect(lcxEoaGasLimit({ local: 300_000n, hint: 600_000n })).toBe(600_000n)
        expect(lcxEoaGasLimit({ local: 300_000n, hint: 600_001n })).toBe(300_000n)
    })

    it('ipucu yerelden kucukse yerel hic sikistirilmaz', () => {
        expect(lcxEoaGasLimit({ local: 300_000n, hint: 100_000n })).toBe(300_000n)
    })

    it('gecersiz ipucu (bigint olmayan, <= 0) yok sayilir', () => {
        for (const hint of [null, undefined, 0n, -1n, 450_000, '450000']) {
            expect(lcxEoaGasLimit({ local: 300_000n, hint })).toBe(300_000n)
        }
    })

    it('maker: max(limit, min(max(2 x limit, yedek + 21_000n), maxTotal + 21_000n))', () => {
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true, fallback: 17_900_000n, maxTotal: 18_400_000n })).toBe(17_921_000n)
    })

    it('maker: ikiye katlama teriminin kendisi sabitlenir (yedek + 21_000n < 2 x limit < maxTotal + 21_000n araligi)', () => {
        // 2 x 5_000_000n = 10_000_000n; yedek + 21_000n = 2_021_000n ve maxTotal + 21_000n = 18_421_000n bu degeri baglamaz.
        expect(lcxEoaGasLimit({ local: 5_000_000n, maker: true, fallback: 2_000_000n, maxTotal: 18_400_000n })).toBe(10_000_000n)
        // Katlanan taban IPUCU SONRASI limit: yerel 700_000n degil, 1_200_000n (2 x 1_200_000n = 2_400_000n).
        expect(lcxEoaGasLimit({ local: 700_000n, hint: 1_200_000n, maker: true, fallback: 1_000_000n, maxTotal: 18_400_000n })).toBe(2_400_000n)
        // Ipucu atilirsa (> 2 x yerel) katlanan yerel olur.
        expect(lcxEoaGasLimit({ local: 700_000n, hint: 1_500_000n, maker: true, fallback: 1_000_000n, maxTotal: 18_400_000n })).toBe(1_400_000n)
    })

    it('maker, gecersiz maxTotal: yedege iner; yedek de gecersizse 1 M tabani', () => {
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true, fallback: 17_900_000n, maxTotal: 0n })).toBe(17_921_000n)
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true })).toBe(1_021_000n)
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true, fallback: 0n, maxTotal: 0n })).toBe(1_021_000n)
        expect(lcxEoaGasLimit({ local: 700_000n, maker: true, fallback: 17_900_000, maxTotal: 18_400_000 })).toBe(1_021_000n)
    })

    it('maker: 2 x limit maxTotal + 21_000n de kisilir; yerel hic sikistirilmaz', () => {
        expect(lcxEoaGasLimit({ local: 12_000_000n, maker: true, fallback: 10_000_000n, maxTotal: 18_400_000n })).toBe(18_421_000n)
        expect(lcxEoaGasLimit({ local: 20_000_000n, maker: true, fallback: 10_000_000n, maxTotal: 18_400_000n })).toBe(20_000_000n)
    })

    it('maker degilken fallback ve maxTotal yok sayilir', () => {
        expect(lcxEoaGasLimit({ local: 700_000n, fallback: 17_900_000n, maxTotal: 18_400_000n })).toBe(700_000n)
    })

    it('maker + ipucu: once ipucu, sonra maker kurali', () => {
        expect(lcxEoaGasLimit({ local: 700_000n, hint: 900_000n, maker: true, fallback: 1_000_000n, maxTotal: 1_000_000n })).toBe(1_021_000n)
        expect(lcxEoaGasLimit({ local: 700_000n, hint: 1_400_000n, maker: true, fallback: 1_000_000n, maxTotal: 1_000_000n })).toBe(1_400_000n)
    })

    it('yerel pozitif bigint degilse TypeError', () => {
        for (const local of [0n, -1n, 300_000, '300000', null, undefined]) {
            expect(() => lcxEoaGasLimit({ local })).toThrow(TypeError)
        }
    })
})

describe('13 native build (kayitli veri)', () => {
    const rows = nativeBuilds.rows
    const preview = (r) => lcxPreviewGas({ chainId: r.chainId, tokenIn: LCX_NATIVE, hops: r.hops, usdIn: 10, chains: [] })
    const real = (r) => Math.max(r.simulatedGas, r.estimatedGas) - 6000

    it('fikstur: 13 satir, anahtarlar ve simulatedGas = ceil(ipucu x 100 / 125)', () => {
        expect(rows).toHaveLength(13)
        for (const r of rows) {
            expect(Object.keys(r).sort()).toEqual(['chainId', 'estimatedGas', 'hint', 'hops', 'simulatedGas', 'size'])
            expect(typeof r.hint).toBe('string')
            expect(BigInt(r.simulatedGas)).toBe((BigInt(r.hint) * 100n + 124n) / 125n)
            expect(LCX_CHAINS).toContain(r.chainId)
        }
        // h in {1, 2, 3, 11} dogrulanmis nokta kumesi
        expect([...new Set(rows.map((r) => r.hops))].sort((a, b) => a - b)).toEqual([1, 2, 3, 11])
    })

    it('eksik tahmin 0/13', () => {
        const under = rows.filter((r) => preview(r) < BigInt(real(r)))
        expect(under).toEqual([])
    })

    it('onizleme / gercek orani: en kucuk >= 1,17 (olculen 1,1737) ve en buyuk <= 4,6 (olculen 4,5246)', () => {
        const ratios = rows.map((r) => Number(preview(r)) / real(r))
        expect(Math.min(...ratios)).toBeGreaterThanOrEqual(1.17)
        expect(Math.min(...ratios)).toBeCloseTo(1.1737, 3)
        expect(Math.max(...ratios)).toBeLessThanOrEqual(4.6)
        expect(Math.max(...ratios)).toBeCloseTo(4.5246, 3)
    })

    it('her satirda %25 payli swapSplit zarfi LCX simulasyonunu karsilar (13/13)', () => {
        for (const r of rows) {
            expect((lcxEnvelope(r.hops, 400_000n) * 125n) / 100n >= BigInt(r.simulatedGas)).toBe(true)
        }
    })

    it('ipucu yukseltmesi hicbirinde tetiklenmez (0/13)', () => {
        for (const r of rows) {
            const local = BigInt(r.estimatedGas - 6000)
            const hint = parseLcxGasHint(r.hint)
            expect(lcxHintRaise(local, hint, { maxTotal: lcxMaxTotalGas(r.chainId) })).toBe(local)
        }
    })

    it('fikstur temiz: _origin var; anahtar, Bearer ve prob adresi (0x li ve 0x siz) yok', () => {
        const text = readFileSync(new URL('./fixtures/gas-native-builds.json', import.meta.url), 'utf8')
        expect(typeof JSON.parse(text)._origin).toBe('string')
        expect(JSON.parse(text)._origin.length).toBeGreaterThan(0)
        const low = text.toLowerCase()
        const probe = '0d0707963952f2fba59dd06f2b425ace40b492fe'
        expect(low).not.toContain('lbk_')
        expect(low).not.toContain('bearer')
        expect(low).not.toContain('0x' + probe)
        expect(low).not.toContain(probe)
    })
})

// ---- ozellik testleri (tablodan turetilen izgara) ----
describe('OZELLIK A: onizleme >= reddedilmeyen gonderim yedegi', () => {
    function gridA() {
        const violations = []
        let checked = 0
        const check = (name, chainId, h, got, want) => {
            checked++
            if (got < want) violations.push({ name, chainId, h, got, want })
        }
        for (const chainId of GRID_CHAINS) {
            const maxTotal = lcxMaxTotalGas(chainId)
            for (let h = 1; h <= 64; h++) {
                const split = lcxSendFallback('swapSplit', h)
                if (split <= maxTotal) {
                    check('swapSplit, maker yok', chainId, h,
                        lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: h, usdIn: 1, chains: [] }), split)
                    check('swapSplit, maker olasi', chainId, h,
                        lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: h, usdIn: 2_000_000, chains: [chainId] }), split)
                }
                const maker = lcxSendFallback('makerSwap', h, h)
                if (maker <= maxTotal) {
                    check('makerSwap', chainId, h,
                        lcxPreviewGas({ chainId, tokenIn: ERC20_ADDR, hops: h, usdIn: 2_000_000, chains: [chainId] }), maker)
                }
            }
        }
        return { checked, violations }
    }

    it('271 kontrol, 0 ihlal (her h 1..64, her zincir sinifi, swapSplit ve maker olasi onizleme)', () => {
        const { checked, violations } = gridA()
        expect(violations).toEqual([])
        expect(checked).toBe(PIN.propertyAChecks)
    })
})

describe('OZELLIK B: lcxMakerBudget sikistirma izgarasi', () => {
    it('28_305 kontrol, 0 ihlal: sonuc >= yedek, >= whole, whole <= maxTotal iken <= maxTotal', () => {
        const violations = []
        let checked = 0
        for (const chainId of GRID_CHAINS) {
            const maxTotal = lcxMaxTotalGas(chainId)
            const wholes = [0n, 100_000n, 1_000_000n, 5_000_000n, 8_000_000n, 12_000_000n, 15_200_000n, maxTotal, maxTotal + 1_000_000n]
            for (let P = 1; P <= 64; P++) {
                for (let F = 0; F <= 64; F++) {
                    const fallback = lcxSendFallback('makerSwap', P, F)
                    if (fallback > maxTotal) continue
                    for (const whole of wholes) {
                        checked++
                        const t = lcxMakerBudget(whole, { fallback, maxTotal })
                        if (t < fallback || t < whole || (whole <= maxTotal && t > maxTotal)) {
                            violations.push({ chainId, P, F, whole, t })
                        }
                    }
                }
            }
        }
        expect(violations).toEqual([])
        expect(checked).toBe(PIN.propertyBChecks)
    })

    it('calisilmis ornek: (30, 28) Arbitrum, whole 15_200_000n -> 18_400_000n (eski kural 30_400_000n)', () => {
        const maxTotal = lcxMaxTotalGas(42161)
        const fallback = lcxSendFallback('makerSwap', 30, 28)
        expect(fallback).toBe(17_900_000n)
        expect(lcxMakerBudget(15_200_000n, { fallback, maxTotal })).toBe(18_400_000n)
        expect(maxTotal).toBe(KAPI_SONUCU.maxTotal24m)
    })
})

describe('makerSwap satirlari: 3 kayitli build + 2 yeniden build (Arbitrum)', () => {
    // Kayitli fikstur ./fixtures/maker-builds-arbitrum.json'dadir ve ayni (P, F) degerlerini routerGuard.test.js gercek govdelerden okur; bu satirlar
    // sayilarla yazili kalir. Girdiler: teklif sicrama sayisi `hops`, havuz / yedek
    // sicramalari (P, F) ve beklenen onizleme / gonderim yedegi.
    const MAKER_ROWS = [
        { ad: 'usdc-weth', hops: 34, P: 27, F: 27, preview: 20_900_000n, fallback: 16_700_000n },
        { ad: 'usdc-wbtc', hops: 37, P: 30, F: 28, preview: 22_700_000n, fallback: 17_900_000n },
        { ad: 'usdt-weth', hops: 39, P: 21, F: 21, preview: 23_900_000n, fallback: 13_100_000n },
        { ad: 'yeniden build #0', hops: 35, P: 21, F: 21, preview: 21_500_000n, fallback: 13_100_000n },
        { ad: 'yeniden build #2', hops: 35, P: 24, F: 24, preview: 21_500_000n, fallback: 14_900_000n },
    ]

    for (const r of MAKER_ROWS) {
        it(`${r.ad}: onizleme ${r.preview} >= gonderim yedegi ${r.fallback}, tooLarge false`, () => {
            const preview = lcxPreviewGas({ chainId: 42161, tokenIn: ERC20_ADDR, hops: r.hops, usdIn: 1_000_000, chains: [42161] })
            const send = lcxSendGas({ fn: 'makerSwap', poolHops: r.P, fallbackHops: r.F, chainId: 42161 })
            expect(preview).toBe(r.preview)
            expect(send.fallback).toBe(r.fallback)
            expect(send.tooLarge).toBe(false)
            expect(send.fallback <= send.maxTotal).toBe(true)
            expect(preview >= send.fallback).toBe(true)
            expect(send.lcxGas).toStrictEqual({ fallback: r.fallback, maxTotal: send.maxTotal, maker: true })
        })
    }

    it('swapSplit kardesi (yeniden build #1, P = 35): yedek 14_000_000n, sade onizleme 14_000_000n; maker olasi onizleme de karsilar', () => {
        const send = lcxSendGas({ fn: 'swapSplit', poolHops: 35, chainId: 42161 })
        expect(send.fallback).toBe(14_000_000n)
        expect(send.tooLarge).toBe(false)
        expect(lcxPreviewGas({ chainId: 42161, tokenIn: ERC20_ADDR, hops: 35, usdIn: 1_000_000, chains: [] })).toBe(14_000_000n)
        expect(lcxPreviewGas({ chainId: 42161, tokenIn: ERC20_ADDR, hops: 35, usdIn: 1_000_000, chains: [42161] }) >= send.fallback).toBe(true)
    })

    it('ayni bes govde 16,48 M sinifinda ve Gnosis te reddedilirdi (en kucuk yedek 13_100_000n > maxTotal)', () => {
        for (const chainId of [KAPI_SONUCU.chain.c16m, 1, KAPI_SONUCU.chain.gnosis]) {
            for (const r of MAKER_ROWS) {
                expect(lcxSendGas({ fn: 'makerSwap', poolHops: r.P, fallbackHops: r.F, chainId }).tooLarge).toBe(true)
            }
        }
        // 24 M sinifinda (Polygon) hicbiri reddedilmez
        for (const r of MAKER_ROWS) {
            expect(lcxSendGas({ fn: 'makerSwap', poolHops: r.P, fallbackHops: r.F, chainId: KAPI_SONUCU.chain.c24m }).tooLarge).toBe(false)
        }
    })
})

describe('ogrenen taban', () => {
    const KEY_A = lcxLearnKey(8453, BASE_USDC, BASE_WETH)
    const KEY_B = lcxLearnKey(8453, BASE_WETH, BASE_USDC)
    const T0 = 1_800_000_000_000
    const TTL = LCX_GAS_LEARN_TTL_MS

    function clock(t = T0) {
        const c = { t, now: () => c.t }
        return c
    }
    const keyN = (n) => lcxLearnKey(8453, '0x' + n.toString(16).padStart(40, '0'), BASE_WETH)
    const mirrorOf = (storage) => storage.data[LCX_GAS_LEARNED_STORAGE_KEY]

    it('lcxLearnKey: kucuk harf, Number(chainId)', () => {
        expect(lcxLearnKey(8453, BASE_USDC, BASE_WETH)).toBe(
            '8453|0x833589fcd6edb6e08f4c7c32d4f71b54bda02913|0x4200000000000000000000000000000000000006')
        expect(lcxLearnKey('8453', BASE_USDC, BASE_WETH)).toBe(lcxLearnKey(8453, BASE_USDC, BASE_WETH))
        expect(lcxLearnKey(8453, BASE_USDC.toUpperCase().replace('0X', '0x'), BASE_WETH)).toBe(lcxLearnKey(8453, BASE_USDC, BASE_WETH))
    })

    it('lcxLearnedTotal: min(cgl x 105 / 125, lcxGasCap); gecersiz ya da <= 0 -> null', () => {
        expect(lcxLearnedTotal('2550000', 8453)).toBe(2_142_000n)
        expect(lcxLearnedTotal(2_550_000n, 8453)).toBe(2_142_000n)
        expect(lcxLearnedTotal('90000000000', 8453)).toBe(lcxGasCap(8453))
        expect(lcxLearnedTotal('90000000000', 137)).toBe(24_000_000n)
        expect(lcxLearnedTotal('90000000000', 100)).toBe(lcxGasCap(100))
        for (const bad of ['abc', '0', '', '-5', '1.5', '0x10', ' 5', null, undefined, 0n, -1n, NaN, {}]) {
            expect(lcxLearnedTotal(bad, 8453)).toBeNull()
        }
    })

    it('remember: toplami dondurur, aynayi { [anahtar]: { total: dize, at } } yapar; recall ayni degeri verir', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await floor.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
        expect(mirrorOf(storage)).toEqual({ [KEY_A]: { total: '2142000', at: T0 } })
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(floor.size()).toBe(1)
    })

    it('recall: kayit yok -> null; sonuc lcxGasCap(chainId) ile sinirlanir', async () => {
        const floor = createLcxLearnedFloor({ now: clock().now })
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
        await floor.remember(KEY_A, '90000000000', 8453)
        expect(await floor.recall(KEY_A, 8453)).toBe(lcxGasCap(8453))
        // ayni deger Gnosis tavaninda kisilir (kisa tavan)
        expect(await floor.recall(KEY_A, 100)).toBe(lcxGasCap(100))
    })

    it('remember gecersiz callGasLimit: null, bellek de ayna da degismez', async () => {
        const storage = fakeStorage({})
        const floor = createLcxLearnedFloor({ now: clock().now, storage })
        for (const bad of ['abc', '0', null, undefined, -1n]) expect(await floor.remember(KEY_A, bad, 8453)).toBeNull()
        expect(floor.size()).toBe(0)
        expect(storage.get).not.toHaveBeenCalled()
        expect(storage.set).not.toHaveBeenCalled()
    })

    it('servis isci yeniden baslamasi: yeni ornek ayni degeri aynadan geri cagirir', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        await createLcxLearnedFloor({ now: clk.now, storage }).remember(KEY_A, '2550000', 8453)
        const restarted = createLcxLearnedFloor({ now: clk.now, storage })
        expect(restarted.size()).toBe(0)
        expect(await restarted.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(restarted.size()).toBe(1)
    })

    it('hydrate-once-yaz: yeni ornek BASKA bir anahtar yazarsa aynada IKI anahtar da kalir', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        await createLcxLearnedFloor({ now: clk.now, storage }).remember(KEY_A, '2550000', 8453)
        const restarted = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await restarted.remember(KEY_B, '1250000', 8453)).toBe(1_050_000n)
        expect(mirrorOf(storage)).toEqual({
            [KEY_A]: { total: '2142000', at: T0 },
            [KEY_B]: { total: '1050000', at: T0 },
        })
        // ucuncu ornek ikisini de geri cagirir
        const third = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await third.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(await third.recall(KEY_B, 8453)).toBe(1_050_000n)
    })

    it('ayni anda iki remember (henuz yuklenmemis): ayna bir kez okunur, iki giris de kalir', async () => {
        const clk = clock()
        const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: { [keyN(7)]: { total: '1050000', at: T0 } } })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        await Promise.all([floor.remember(KEY_A, '2550000', 8453), floor.remember(KEY_B, '1250000', 8453)])
        expect(storage.get).toHaveBeenCalledTimes(1)
        expect(Object.keys(mirrorOf(storage)).sort()).toEqual([keyN(7), KEY_A, KEY_B].sort())
    })

    it('TTL: ttl - 1 canli, tam ttl null (now - at >= ttlMs olur); olen girdi bellekten silinir', async () => {
        const clk = clock()
        const floor = createLcxLearnedFloor({ now: clk.now, storage: fakeStorage({}) })
        await floor.remember(KEY_A, '2550000', 8453)
        clk.t = T0 + TTL - 1
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        clk.t = T0 + TTL
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
        expect(floor.size()).toBe(0)
    })

    it('TTL ayna yuklemede de uygulanir: suresi dolmus ayna girdisi geri gelmez', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        await createLcxLearnedFloor({ now: clk.now, storage }).remember(KEY_A, '2550000', 8453)
        clk.t = T0 + TTL
        const restarted = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await restarted.recall(KEY_A, 8453)).toBeNull()
        expect(restarted.size()).toBe(0)
        // baska bir anahtar sorgulansa da olu girdi yuklenmemis olmali (recall onu zaten silmis olamaz)
        const again = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await again.recall(KEY_B, 8453)).toBeNull()
        expect(again.size()).toBe(0)
    })

    it('suresi dolmus ayna girdileri canli girdinin yerini almaz (en eski atilirken canli olan kalir)', async () => {
        const clk = clock()
        const mirror = { [KEY_A]: { total: '1050000', at: T0 } }
        for (let n = 1; n <= LCX_GAS_LEARN_MAX; n++) mirror[keyN(n)] = { total: '1050000', at: T0 - TTL - n }
        const floor = createLcxLearnedFloor({ now: clk.now, storage: fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: mirror }) })
        expect(await floor.recall(KEY_A, 8453)).toBe(1_050_000n)
        expect(floor.size()).toBe(1)
    })

    it('ozel ttlMs verilebilir', async () => {
        const clk = clock()
        const floor = createLcxLearnedFloor({ now: clk.now, ttlMs: 1000 })
        await floor.remember(KEY_A, '2550000', 8453)
        clk.t = T0 + 999
        expect(await floor.recall(KEY_A, 8453)).not.toBeNull()
        clk.t = T0 + 1000
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
    })

    it('33. farkli anahtar en eskiyi atar (size 32); en eski null, en yeni 1_050_000n', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        for (let n = 1; n <= 33; n++) {
            await floor.remember(keyN(n), '1250000', 8453)
            clk.t += 1000
        }
        expect(floor.size()).toBe(32)
        expect(await floor.recall(keyN(1), 8453)).toBeNull()
        expect(await floor.recall(keyN(2), 8453)).toBe(1_050_000n)
        expect(await floor.recall(keyN(33), 8453)).toBe(1_050_000n)
        expect(Object.keys(mirrorOf(storage))).toHaveLength(32)
        expect(mirrorOf(storage)[keyN(1)]).toBeUndefined()
    })

    it('ayni anahtari yeniden yazmak yasini tazeler (en eski o degil)', async () => {
        const clk = clock()
        const floor = createLcxLearnedFloor({ now: clk.now, max: 2 })
        await floor.remember(keyN(1), '1250000', 8453)
        clk.t += 1000
        await floor.remember(keyN(2), '1250000', 8453)
        clk.t += 1000
        await floor.remember(keyN(1), '2550000', 8453) // 1 yeniden yazildi: en eski artik 2
        clk.t += 1000
        await floor.remember(keyN(3), '1250000', 8453)
        expect(await floor.recall(keyN(2), 8453)).toBeNull()
        expect(await floor.recall(keyN(1), 8453)).toBe(2_142_000n)
        expect(await floor.recall(keyN(3), 8453)).toBe(1_050_000n)
    })

    it('storage: null bellek-icidir', async () => {
        const floor = createLcxLearnedFloor({ now: clock().now, storage: null })
        expect(await floor.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        const defaults = createLcxLearnedFloor()
        expect(await defaults.recall(KEY_A, 8453)).toBeNull()
    })

    it('get ve set firlatan storage: bellek-ici calisir, asla firlatmaz', async () => {
        const storage = { get: vi.fn(async () => { throw new Error('storage kapali') }), set: vi.fn(async () => { throw new Error('storage kapali') }) }
        const floor = createLcxLearnedFloor({ now: clock().now, storage })
        await expect(floor.remember(KEY_A, '2550000', 8453)).resolves.toBe(2_142_000n)
        await expect(floor.recall(KEY_A, 8453)).resolves.toBe(2_142_000n)
        await expect(floor.recall(KEY_B, 8453)).resolves.toBeNull()
    })

    it('yalniz set firlatan storage: bellek-ici calisir, asla firlatmaz', async () => {
        const base = fakeStorage({})
        const storage = { get: base.get, set: vi.fn(async () => { throw new Error('kota') }) }
        const floor = createLcxLearnedFloor({ now: clock().now, storage })
        await expect(floor.remember(KEY_A, '2550000', 8453)).resolves.toBe(2_142_000n)
        await expect(floor.recall(KEY_A, 8453)).resolves.toBe(2_142_000n)
    })

    it('get gecici olarak firlatirsa ayna OKUNAMADAN yazilmaz (okunmamis girdiler ezilmez); sonraki cagri yeniden dener', async () => {
        const clk = clock()
        const oldMirror = {
            [KEY_B]: { total: '1050000', at: T0 },
            [KEY_A]: { total: '1050000', at: T0 - 1000 }, // ayni anahtarin ESKI, daha dusuk degeri
        }
        const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: oldMirror })
        storage.get.mockImplementationOnce(async () => { throw new Error('gecici') })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        await floor.remember(KEY_A, '2550000', 8453)
        expect(storage.get).toHaveBeenCalledTimes(1)
        expect(storage.set).not.toHaveBeenCalled()
        expect(mirrorOf(storage)).toEqual(oldMirror)
        // yeniden dene: bu sefer okunur; bellekteki (yeni) A, aynadaki eski A'yi ezer; uc girdi de yazilir
        await floor.remember(keyN(5), '1250000', 8453)
        expect(storage.get).toHaveBeenCalledTimes(2)
        expect(Object.keys(mirrorOf(storage)).sort()).toEqual([KEY_A, KEY_B, keyN(5)].sort())
        expect(mirrorOf(storage)[KEY_A]).toEqual({ total: '2142000', at: T0 })
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
    })

    it('bozuk ayna girdileri atilir (kotu anahtar, total dize degil / rakam degil / 0, at sayi degil, nesne olmayan)', async () => {
        const clk = clock()
        const good = { total: '1050000', at: T0 }
        const storage = fakeStorage({
            // bozuk girdiler BASTA, gecerli olan SONDA: bozuk girdi yuklemeyi yarida kesmemeli
            [LCX_GAS_LEARNED_STORAGE_KEY]: {
                'kotu-anahtar': good,
                [keyN(2)]: { total: 'abc', at: T0 },
                [keyN(3)]: { total: 1050000, at: T0 },
                [keyN(4)]: { total: '0', at: T0 },
                [keyN(5)]: { total: '1050000', at: 'x' },
                [keyN(6)]: { total: '1050000' },
                [keyN(7)]: null,
                [keyN(8)]: 'metin',
                [keyN(9)]: { total: '1'.repeat(13), at: T0 },
                [lcxLearnKey(8453, '0xABC', BASE_WETH)]: good,
                [KEY_A]: good,
            },
        })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await floor.recall(KEY_A, 8453)).toBe(1_050_000n)
        expect(floor.size()).toBe(1)
        for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) expect(await floor.recall(keyN(n), 8453)).toBeNull()
        // yukleme tamam sayildi: sonraki yazim aynayi gecerli girdilere indirger (bozuklar temizlenir)
        await floor.remember(KEY_B, '1250000', 8453)
        expect(mirrorOf(storage)).toEqual({ [KEY_A]: good, [KEY_B]: { total: '1050000', at: T0 } })
    })

    it('ayna nesne degilse (dize, dizi, null) yok sayilir', async () => {
        for (const mirror of ['x', 5, null, undefined, [KEY_A]]) {
            const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: mirror })
            const floor = createLcxLearnedFloor({ now: clock().now, storage })
            expect(await floor.recall(KEY_A, 8453)).toBeNull()
            expect(floor.size()).toBe(0)
        }
    })

    it('ayna girdi sayisi sinirdan fazlaysa en eskiler atilir', async () => {
        const clk = clock()
        const mirror = {}
        for (let n = 1; n <= LCX_GAS_LEARN_MAX + 5; n++) mirror[keyN(n)] = { total: '1050000', at: T0 }
        const floor = createLcxLearnedFloor({ now: clk.now, storage: fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: mirror }) })
        await floor.recall(KEY_A, 8453)
        expect(floor.size()).toBe(LCX_GAS_LEARN_MAX)
    })

    it('reset(): bellegi bosaltir, aynaya DOKUNMAZ; sonraki recall aynadan yukler', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        await floor.remember(KEY_A, '2550000', 8453)
        const setCalls = storage.set.mock.calls.length
        floor.reset()
        expect(floor.size()).toBe(0)
        expect(storage.set.mock.calls.length).toBe(setCalls)
        expect(mirrorOf(storage)).toEqual({ [KEY_A]: { total: '2142000', at: T0 } })
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
    })

    it('reset() ucakta olan ayna yuklemesinin ortasinda: uctaki remember yine de aynaya yazilir (yukleme sayilir, iptal edilmez)', async () => {
        const clk = clock()
        const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: { [KEY_B]: { total: '1050000', at: T0 } } })
        const realGet = storage.get.getMockImplementation()
        let release
        const gate = new Promise((resolve) => { release = resolve })
        storage.get.mockImplementationOnce(async (k) => { await gate; return realGet(k) })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        const pending = floor.remember(KEY_A, '2550000', 8453) // storage.get cagrildi, kapida bekliyor
        expect(storage.get).toHaveBeenCalledTimes(1)
        floor.reset()
        release()
        expect(await pending).toBe(2_142_000n)
        expect(mirrorOf(storage)).toEqual({
            [KEY_B]: { total: '1050000', at: T0 },
            [KEY_A]: { total: '2142000', at: T0 },
        })
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(await floor.recall(KEY_B, 8453)).toBe(1_050_000n)
    })

    it('gecici okuma hatasindan sonra gec yukleme: bellekteki girdi EN YENI sayilir (en eski AYNA girdisi atilir) ve ayna bir kez yazilir', async () => {
        const clk = clock()
        const mirror = {}
        for (let n = 1; n <= LCX_GAS_LEARN_MAX; n++) mirror[keyN(n)] = { total: '1050000', at: T0 - 60_000 + n }
        const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: mirror })
        storage.get.mockImplementationOnce(async () => { throw new Error('gecici') })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await floor.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
        expect(storage.set).not.toHaveBeenCalled() // okunamadi: yazilmaz
        // Sonraki cagri aynayi okur: 32 canli ayna girdisi + bellekteki 1 = 33; atilan EN ESKI ayna girdisidir, yeni girdi degil.
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(floor.size()).toBe(LCX_GAS_LEARN_MAX)
        expect(await floor.recall(keyN(1), 8453)).toBeNull()
        expect(await floor.recall(keyN(2), 8453)).toBe(1_050_000n)
        expect(storage.set).toHaveBeenCalledTimes(1)
        expect(Object.keys(mirrorOf(storage))).toHaveLength(LCX_GAS_LEARN_MAX)
        expect(mirrorOf(storage)[KEY_A]).toEqual({ total: '2142000', at: T0 })
        expect(mirrorOf(storage)[keyN(1)]).toBeUndefined()
    })

    it('gecici okuma hatasindan sonra gec yukleme (bos ayna): bellekteki girdi aynaya yazilir; yeni ornek (servis isci yeniden baslamasi) geri cagirir', async () => {
        const clk = clock()
        const storage = fakeStorage({})
        storage.get.mockImplementationOnce(async () => { throw new Error('gecici') })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        await floor.remember(KEY_A, '2550000', 8453)
        expect(storage.set).not.toHaveBeenCalled()
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        expect(mirrorOf(storage)).toEqual({ [KEY_A]: { total: '2142000', at: T0 } })
        const restarted = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await restarted.recall(KEY_A, 8453)).toBe(2_142_000n)
    })

    it('remember kanonik olmayan anahtari reddeder (null; ne bellek ne ayna): ayna yalniz chainId|token|token anahtarlari tutar', async () => {
        const storage = fakeStorage({})
        const floor = createLcxLearnedFloor({ now: clock().now, storage })
        const noPrefix = lcxLearnKey(8453, BASE_USDC.slice(2), BASE_WETH) // 0x'siz token: yukleme kurali bunu atar
        const withOwner = `${KEY_A}|owner=0x0d0707963952f2fba59dd06f2b425ace40b492fe` // cuzdan adresi tasiyan anahtar
        const upper = KEY_A.toUpperCase()
        for (const bad of [noPrefix, withOwner, upper, 'herhangi bir metin', '', undefined, null, 5, [KEY_A], { toString: () => KEY_A }]) {
            expect(await floor.remember(bad, '2550000', 8453)).toBeNull()
        }
        expect(floor.size()).toBe(0)
        expect(storage.get).not.toHaveBeenCalled()
        expect(storage.set).not.toHaveBeenCalled()
        expect(await floor.recall(noPrefix, 8453)).toBeNull()
        // dogru anahtar yine calisir
        expect(await floor.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
        expect(Object.keys(mirrorOf(storage))).toEqual([KEY_A])
    })

    it('gelecekteki `at` (bozuk ayna): ayna yuklemede canli sayilmaz, suresi sonsuza uzamaz', async () => {
        const clk = clock()
        const tenYears = 10 * 365 * 24 * 3600 * 1000
        const storage = fakeStorage({
            [LCX_GAS_LEARNED_STORAGE_KEY]: {
                [KEY_A]: { total: '24000000', at: T0 + tenYears },
                [KEY_B]: { total: '1050000', at: T0 + 1 },
                [keyN(3)]: { total: '1050000', at: T0 },
            },
        })
        const floor = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
        expect(await floor.recall(KEY_B, 8453)).toBeNull()
        expect(await floor.recall(keyN(3), 8453)).toBe(1_050_000n) // tam simdi (now - at = 0): canli
        expect(floor.size()).toBe(1)
        // 10 saat sonra da gelecekteki girdi geri gelmez
        clk.t = T0 + 10 * 3600 * 1000
        const later = createLcxLearnedFloor({ now: clk.now, storage })
        expect(await later.recall(KEY_A, 8453)).toBeNull()
    })

    it('saat geri alinirsa (now < at) bellekteki girdi de olu sayilir ve silinir; tam at aninda canlidir', async () => {
        const clk = clock()
        const floor = createLcxLearnedFloor({ now: clk.now })
        await floor.remember(KEY_A, '2550000', 8453)
        expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n) // tam at aninda (now - at = 0) canli
        clk.t = T0 - 3600 * 1000 // saat bir saat geri alindi
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
        expect(floor.size()).toBe(0)
        // girdi silindi: saat yeniden at'i gecse de geri gelmez (omur bir saat 19 dakikaya uzamaz)
        clk.t = T0 + 19 * 60 * 1000
        expect(await floor.recall(KEY_A, 8453)).toBeNull()
    })

    it('negatif max sonsuz donguye girmez: en eskiyi atma dongusu bos Map te takilmaz (ayri surecte, zaman asimiyla)', () => {
        // Eski dongu `while (map.size > max) map.delete(map.keys().next().value)` -1 icin hic bitmezdi ve esgudumlu oldugundan
        // vitest zaman asimi onu kesemez: ayri bir node sureci ve spawnSync zaman asimi kullanilir.
        const gasUrl = new URL('./gas.js', import.meta.url).href
        const script = [
            `import { createLcxLearnedFloor } from ${JSON.stringify(gasUrl)}`,
            "const key = '8453|0x' + 'a'.repeat(40) + '|0x' + 'b'.repeat(40)",
            'const out = {}',
            'for (const max of [-1, -1000, 0, 0.5, -0.5]) {',
            '    const floor = createLcxLearnedFloor({ max })',
            "    await floor.remember(key, '2550000', 8453)",
            '    out[max] = [floor.size(), String(await floor.recall(key, 8453))]',
            '}',
            'console.log(JSON.stringify(out))',
        ].join('\n')
        const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { timeout: 10_000, encoding: 'utf8', killSignal: 'SIGKILL' })
        expect(r.error).toBeUndefined()
        expect(r.status).toBe(0)
        expect(JSON.parse(r.stdout)).toEqual({ '-1': [0, 'null'], '-1000': [0, 'null'], 0: [0, 'null'], 0.5: [0, 'null'], '-0.5': [0, 'null'] })
    })

    it('hic cevap vermeyen storage.get: ilk cagri kisa sure sonra bellekten cevap verir, sonrakiler beklemez, get bir kez cagrilir', async () => {
        vi.useFakeTimers()
        try {
            const get = vi.fn(() => new Promise(() => {}))
            const set = vi.fn(async () => {})
            const floor = createLcxLearnedFloor({ now: clock().now, storage: { get, set } })
            let settled = false
            const first = floor.remember(KEY_A, '2550000', 8453).then((v) => { settled = true; return v })
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_LOAD_TIMEOUT_MS - 1)
            expect(settled).toBe(false) // sure dolmadan cevap yok
            await vi.advanceTimersByTimeAsync(1)
            expect(await first).toBe(2_142_000n)
            // takildi: sonraki cagrilar zamanlayici BEKLEMEDEN bellekten cevap verir (sahte saat ilerlemiyor)
            expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
            expect(await floor.recall(KEY_B, 8453)).toBeNull()
            expect(await floor.remember(KEY_B, '1250000', 8453)).toBe(1_050_000n)
            expect(get).toHaveBeenCalledTimes(1)
            expect(set).not.toHaveBeenCalled() // okunamadi: yazilmaz
        } finally {
            vi.useRealTimers()
        }
    })

    it('ozel loadTimeoutMs verilebilir; yukleme zamaninda biterse zamanlayici beklenmez', async () => {
        vi.useFakeTimers()
        try {
            const storage = fakeStorage({})
            const floor = createLcxLearnedFloor({ now: clock().now, storage, loadTimeoutMs: 20 })
            // Yukleme hemen biter: sahte saat HIC ilerlemeden cevap gelir.
            expect(await floor.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
            expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
            expect(vi.getTimerCount()).toBe(0) // bekleyen zamanlayici birakilmaz
            const hung = createLcxLearnedFloor({ now: clock().now, storage: { get: () => new Promise(() => {}), set: async () => {} }, loadTimeoutMs: 20 })
            let settled = false
            const p = hung.recall(KEY_A, 8453).then((v) => { settled = true; return v })
            await vi.advanceTimersByTimeAsync(19)
            expect(settled).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(await p).toBeNull()
        } finally {
            vi.useRealTimers()
        }
    })

    it('gec cevap veren storage.get: yuklenince ayna ve bellek birlesir, bellekteki girdi aynaya yazilir', async () => {
        vi.useFakeTimers()
        try {
            const clk = clock()
            const storage = fakeStorage({ [LCX_GAS_LEARNED_STORAGE_KEY]: { [KEY_B]: { total: '1050000', at: T0 } } })
            const realGet = storage.get.getMockImplementation()
            let release
            const gate = new Promise((resolve) => { release = resolve })
            storage.get.mockImplementationOnce(async (k) => { await gate; return realGet(k) })
            const floor = createLcxLearnedFloor({ now: clk.now, storage })
            const first = floor.remember(KEY_A, '2550000', 8453)
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_LOAD_TIMEOUT_MS)
            expect(await first).toBe(2_142_000n) // bellekten
            expect(storage.set).not.toHaveBeenCalled()
            release() // gec cevap
            await vi.advanceTimersByTimeAsync(0)
            expect(mirrorOf(storage)).toEqual({
                [KEY_B]: { total: '1050000', at: T0 },
                [KEY_A]: { total: '2142000', at: T0 },
            })
            expect(await floor.recall(KEY_B, 8453)).toBe(1_050_000n)
            expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
            expect(storage.get).toHaveBeenCalledTimes(1)
        } finally {
            vi.useRealTimers()
        }
    })

    it('takildiktan sonra yukleme hata ile biterse: takildi isareti kalkar, sonraki cagri yeniden dener ve yine zamana kadar bekler', async () => {
        vi.useFakeTimers()
        try {
            let rejectFirst
            const get = vi.fn()
            get.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectFirst = reject }))
            get.mockImplementation(() => new Promise(() => {})) // ikinci ve sonraki okumalar hic bitmez
            const floor = createLcxLearnedFloor({ now: clock().now, storage: { get, set: async () => {} } })
            const first = floor.recall(KEY_A, 8453)
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_LOAD_TIMEOUT_MS)
            expect(await first).toBeNull() // zaman asimi: takildi
            rejectFirst(new Error('gec hata')) // ilk okuma ZAMANINDA DEGIL, hata ile biter
            await vi.advanceTimersByTimeAsync(0)
            let settled = false
            const second = floor.recall(KEY_A, 8453).then((v) => { settled = true; return v })
            expect(get).toHaveBeenCalledTimes(2) // yeniden denendi
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_LOAD_TIMEOUT_MS - 1)
            expect(settled).toBe(false) // takildi isareti kalkmisti: yeniden zamana kadar bekler
            await vi.advanceTimersByTimeAsync(1)
            expect(await second).toBeNull()
        } finally {
            vi.useRealTimers()
        }
    })

    it('bitmeyen storage.set: remember yazma zaman asiminda settle olur ve toplami dondurur; bellek girdisi kalir, gec biten yazim hicbir sey degistirmez', async () => {
        vi.useFakeTimers()
        try {
            let bitir
            const get = vi.fn(async () => ({}))
            const set = vi.fn(() => new Promise((resolve) => { bitir = resolve }))
            const floor = createLcxLearnedFloor({ now: clock().now, storage: { get, set } })
            let bitti = false
            const p = floor.remember(KEY_A, '2550000', 8453).then((v) => { bitti = true; return v })
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_WRITE_TIMEOUT_MS - 1)
            expect(bitti).toBe(false) // sure dolmadan cevap yok
            await vi.advanceTimersByTimeAsync(1)
            expect(await p).toBe(2_142_000n) // remember toplami doner (yazilamayan set ile ayni sonuc)
            expect(set).toHaveBeenCalledTimes(1)
            expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
            expect(floor.size()).toBe(1)
            expect(vi.getTimerCount()).toBe(0) // okuma zamanlayicisi temizlendi, yazma zamanlayicisi tetiklenip tukendi (clearTimeout'u asagidaki writeTimeoutMs testi sabitler)
            bitir() // gec biten yazim
            await vi.advanceTimersByTimeAsync(0)
            expect([floor.size(), await floor.recall(KEY_A, 8453), set.mock.calls.length]).toEqual([1, 2_142_000n, 1])
        } finally {
            vi.useRealTimers()
        }
    })

    it('writeTimeoutMs ozel verilebilir (varsayilan 500 ms e takilmaz); hizli yazimdan sonra yazma zamanlayicisi birakilmaz', async () => {
        vi.useFakeTimers()
        try {
            // (i) ozel sure: bitmeyen set, 20 ms
            const set = vi.fn(() => new Promise(() => {}))
            const floor = createLcxLearnedFloor({ now: clock().now, storage: { get: async () => ({}), set }, writeTimeoutMs: 20 })
            let bitti = false
            const p = floor.remember(KEY_A, '2550000', 8453).then((v) => { bitti = true; return v })
            await vi.advanceTimersByTimeAsync(19)
            expect(bitti).toBe(false) // sure dolmadan cevap yok
            await vi.advanceTimersByTimeAsync(1)
            expect(await p).toBe(2_142_000n) // 20 ms: varsayilan 500 olsaydi settle olmazdi
            expect(set).toHaveBeenCalledTimes(1)
            // (ii) hizli yazim: sahte saat hic ilerlemeden biter ve zamanlayici birakmaz
            const hizli = createLcxLearnedFloor({ now: clock().now, storage: fakeStorage({}) })
            expect(await hizli.remember(KEY_A, '2550000', 8453)).toBe(2_142_000n)
            expect(vi.getTimerCount()).toBe(0)
        } finally {
            vi.useRealTimers()
        }
    })

    it('gec REDDEDILEN yazim: remember yine settle olur, yakalanmamis ret olusmaz, durum degismez', async () => {
        vi.useFakeTimers()
        try {
            let gecRet
            const get = vi.fn(async () => ({}))
            const set = vi.fn(() => new Promise((_, reddet) => { gecRet = reddet }))
            const floor = createLcxLearnedFloor({ now: clock().now, storage: { get, set } })
            const p = floor.remember(KEY_A, '2550000', 8453)
            await vi.advanceTimersByTimeAsync(LCX_GAS_LEARN_WRITE_TIMEOUT_MS)
            expect(await p).toBe(2_142_000n)
            gecRet(new Error('gec ret')) // zaman asimindan sonra gelen ret: yakalanmamis ret olmamali (vitest bunu hata sayar)
            await vi.advanceTimersByTimeAsync(0)
            expect(floor.size()).toBe(1)
            expect(await floor.recall(KEY_A, 8453)).toBe(2_142_000n)
        } finally {
            vi.useRealTimers()
        }
    })

    it('ayna yalniz token adresleri ve sayilar tutar (cuzdan adresi yok): anahtar kalibi chainId|token|token', async () => {
        const storage = fakeStorage({})
        await createLcxLearnedFloor({ now: clock().now, storage }).remember(KEY_A, '2550000', 8453)
        const [key] = Object.keys(mirrorOf(storage))
        expect(key).toMatch(/^[0-9]+\|0x[0-9a-f]{40}\|0x[0-9a-f]{40}$/)
        expect(Object.keys(mirrorOf(storage)[key]).sort()).toEqual(['at', 'total'])
    })

    it('ayna anahtar kalibi yalniz SEKLI sabitler: iki token alanindan birindeki cuzdan adresi kabul edilir (ayirt edilemez), ucuncu adres ve serbest metin reddedilir', async () => {
        const CUZDAN = '0x' + '12'.repeat(20)
        const floor = createLcxLearnedFloor({ now: clock().now })
        expect(await floor.remember(lcxLearnKey(8453, CUZDAN, BASE_WETH), '2550000', 8453)).toBe(2_142_000n)
        expect(await floor.remember(KEY_A + '|' + CUZDAN, '2550000', 8453)).toBeNull()
        expect(await floor.remember('herhangi bir metin', '2550000', 8453)).toBeNull()
    })
})

describe('kaynak: gas.js saf modul', () => {
    const readSource = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')

    it("gas.js'te './makerChains.js' disinda import yok (ethers, routerGuard, chrome yok)", () => {
        const kod = yorumsuz(readSource('./gas.js'))
        expect([...kod.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1])).toEqual(['./makerChains.js'])
        expect([...kod.matchAll(/^\s*import\b/gm)]).toHaveLength(1)
        expect(kod).not.toMatch(/\bimport\s*\(/)
        expect(kod).not.toMatch(/\brequire\s*\(/)
        expect(kod).not.toMatch(/\bchrome\./)
    })

    it('makerChains.js hicbir sey import etmez', () => {
        const kod = yorumsuz(readSource('./makerChains.js'))
        expect(kod).not.toMatch(/\bimport\b/)
        expect(kod).not.toMatch(/\brequire\s*\(/)
        expect(kod).toMatch(/export const LCX_MAKER_CHAIN_IDS = Object\.freeze\(/)
    })

    it("LCX_MAKER_CHAIN_IDS atamasi yalniz makerChains.js'te: routerGuard.js ve gas.js onu yalniz import eder (yorumlar taranmaz)", () => {
        // Basliklar kapatma anahtarini `LCX_MAKER_CHAIN_IDS = []` diye anlatabilir: ham metin taranirsa dogru kodda kirmizi olurdu.
        const atama = /LCX_MAKER_CHAIN_IDS\s*=[^=]/
        for (const ad of ['./routerGuard.js', './gas.js']) {
            const kod = yorumsuz(readSource(ad))
            expect(kod, ad).not.toMatch(atama)
            expect(kod, ad).toMatch(/import\s*\{\s*LCX_MAKER_CHAIN_IDS\s*\}\s*from\s*['"]\.\/makerChains\.js['"]/)
        }
        expect(yorumsuz(readSource('./makerChains.js'))).toMatch(atama)
    })

    it('kapiSonucu.js hicbir sey import etmez (vitest dahil)', () => {
        const kod = yorumsuz(readFileSync(new URL('../../test-utils/kapiSonucu.js', import.meta.url), 'utf8'))
        expect(kod).not.toMatch(/\bimport\b/)
        expect(kod).not.toMatch(/\brequire\s*\(/)
    })
})
