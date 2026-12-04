// unrefGuard.js -- referanssiz hisse para yolu cekirdegi (Gorev 14): imza kurali, sunucu blok dogrulamasi, tavan (BigInt),
// teklif kaydi ve yurutme anindaki esitlik / tavan / onay kontrolleri. Saf modul: ag, chrome, ethers yok.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { isNativeAsset } from '../nativeAsset.js'
import {
    normalizeRawAmount,
    isUnreferencedQuote,
    parseUnrefGuard,
    parseUnrefDisplay,
    unrefCapExceeded,
    buildUnrefRecord,
    buildUnrefDisplay,
    unrefAckValue,
    admitUnrefQuote,
    checkUnrefExec,
} from './unrefGuard.js'

const BUY_GUARD = {
    v: 1,
    side: 'buy',
    usd: 100,
    capUsd: 1000,
    maxSlippageBps: 200,
    market: { usd: 15.34, updatedAt: 1795361940 },
    devBps: 15,
    costBps: 15,
    warnings: [],
}
const SELL_GUARD = {
    v: 1,
    side: 'sell',
    usd: 500,
    capUsd: 0,
    maxSlippageBps: 200,
    market: null,
    devBps: null,
    costBps: 40,
    warnings: ['no_market'],
}
const LCXQ = { quoteId: 'q_49b1d75f30bb455265da1d8748fa2f20', amountIn: '2000000', amountOut: '513279', minOut: '510712', slippageBps: 50 }
const USDC_BASE = { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 }
const ETH_BASE = { symbol: 'ETH', address: '0x0', decimals: 18, native: true }
const STOCK = '0xb2000000000000000000001e800a7f5189430cD0'
const ACK = '8453:0xb2000000000000000000001e800a7f5189430cd0:buy'

const deepFreeze = (o) => {
    if (o && typeof o === 'object') {
        Object.values(o).forEach(deepFreeze)
        Object.freeze(o)
    }
    return o
}

describe('normalizeRawAmount', () => {
    it('dize, bigint ve guvenli tam sayi normallesir; bas sifirlar atilir', () => {
        expect(normalizeRawAmount('007')).toBe('7')
        expect(normalizeRawAmount(7n)).toBe('7')
        expect(normalizeRawAmount(7)).toBe('7')
        expect(normalizeRawAmount('0')).toBe('0')
        expect(normalizeRawAmount('000')).toBe('0')
        expect(normalizeRawAmount('0001000000000')).toBe('1000000000')
        expect(normalizeRawAmount('1000000000000000000001')).toBe('1000000000000000000001')
    })

    it('negatif, ondalikli, 0x, bos, bosluklu, nesne, null, NaN, guvenli olmayan sayi -> null', () => {
        for (const bad of ['-1', -1, -1n, '1.5', 1.5, '0x10', '', ' 7', '7 ', '+7', '1e3', {}, [], [7], null, undefined, NaN, Infinity, true, 2 ** 60]) {
            expect(normalizeRawAmount(bad), String(bad)).toBeNull()
        }
    })
})

describe('isUnreferencedQuote (ham data)', () => {
    it('sonlu sayisal refDeviationBps (negatif ve sifir dahil) -> referansli: false', () => {
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: -26.66 } })).toBe(false)
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: 0 } })).toBe(false)
    })

    it('null, anahtar yok, dize, NaN, Infinity -> referanssiz: true', () => {
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: null } })).toBe(true)
        expect(isUnreferencedQuote({ rwa: {} })).toBe(true)
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: '41.05' } })).toBe(true)
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: NaN } })).toBe(true)
        expect(isUnreferencedQuote({ rwa: { refDeviationBps: Infinity } })).toBe(true)
    })

    it('rwa yok / nesne olmayan data -> true (kapali-basarisiz)', () => {
        expect(isUnreferencedQuote({})).toBe(true)
        expect(isUnreferencedQuote({ rwa: 'x' })).toBe(true)
        for (const bad of [null, undefined, 'x', 5, true]) expect(isUnreferencedQuote(bad), String(bad)).toBe(true)
    })

    it('guard anahtari varsa (bos ya da null bile) sonlu refDeviationBps olsa da referanssiz', () => {
        expect(isUnreferencedQuote({ guard: {}, rwa: { refDeviationBps: -26.66 } })).toBe(true)
        expect(isUnreferencedQuote({ guard: null, rwa: { refDeviationBps: -26.66 } })).toBe(true)
        expect(isUnreferencedQuote({ guard: BUY_GUARD, rwa: { refDeviationBps: 0 } })).toBe(true)
    })
})

describe('parseUnrefGuard', () => {
    it('gecerli alim blogu: donmus, esit, ayri kopya (ham nesneye bagli degil)', () => {
        const raw = { ...BUY_GUARD, market: { ...BUY_GUARD.market }, warnings: [] }
        const out = parseUnrefGuard(raw, { side: 'buy' })
        expect(out).toEqual(BUY_GUARD)
        expect(Object.isFrozen(out)).toBe(true)
        expect(Object.isFrozen(out.market)).toBe(true)
        expect(Object.isFrozen(out.warnings)).toBe(true)
        expect(out).not.toBe(raw)
        expect(out.market).not.toBe(raw.market)
        raw.market.usd = 99
        expect(out.market.usd).toBe(15.34)
    })

    it('fazladan anahtarlar atilir', () => {
        const out = parseUnrefGuard({ ...BUY_GUARD, extra: 'x' }, { side: 'buy' })
        expect(out).toEqual(BUY_GUARD)
        expect(Object.hasOwn(out, 'extra')).toBe(false)
    })

    it('satim: market null + no_market uyarisi gecerli; sunucunun tum uyari kumesi gecerli', () => {
        expect(parseUnrefGuard(SELL_GUARD, { side: 'sell' })).toEqual(SELL_GUARD)
        const all = { ...SELL_GUARD, market: { usd: 15.34, updatedAt: null }, warnings: ['no_market', 'no_impact', 'cost', 'band'] }
        expect(parseUnrefGuard(all, { side: 'sell' })).toEqual(all)
        expect(parseUnrefGuard({ ...SELL_GUARD, capUsd: 500 }, { side: 'sell' }).capUsd).toBe(500)
    })

    it('her biri null: surum, yon, tavan, kayma, market, bps, uyari bozuklugu', () => {
        const bad = (over) => parseUnrefGuard({ ...BUY_GUARD, ...over }, { side: 'buy' })
        expect(bad({ v: 2 })).toBeNull()
        expect(bad({ v: '1' })).toBeNull()
        expect(bad({ side: 'sell' })).toBeNull()
        for (const capUsd of [-1, 1.5, '1000', NaN, null, undefined]) expect(bad({ capUsd }), String(capUsd)).toBeNull()
        for (const usd of [-1, NaN, Infinity, '100', null]) expect(bad({ usd }), String(usd)).toBeNull()
        for (const maxSlippageBps of [0, -5, 1.5, '200', null]) expect(bad({ maxSlippageBps }), String(maxSlippageBps)).toBeNull()
        expect(bad({ warnings: ['x'] })).toBeNull()
        expect(bad({ warnings: 'band' })).toBeNull()
        expect(bad({ market: { usd: 0, updatedAt: 1 } })).toBeNull()
        expect(bad({ market: { usd: -1, updatedAt: 1 } })).toBeNull()
        expect(bad({ market: { usd: 15, updatedAt: '1' } })).toBeNull()
        expect(bad({ market: 'x' })).toBeNull()
        expect(bad({ devBps: '15' })).toBeNull()
        expect(bad({ costBps: NaN })).toBeNull()
        expect(parseUnrefGuard({ ...SELL_GUARD, warnings: ['x'] }, { side: 'sell' })).toBeNull()
        for (const raw of [null, undefined, 'x', 5, [], true]) expect(parseUnrefGuard(raw, { side: 'buy' }), String(raw)).toBeNull()
    })

    // Kayma blok tavaninin ust siniri sunucu ayarininki (LCX_UNREF_MAX_SLIPPAGE_BPS 1..2000; F4 incelemesi, kucuk 6): 10000 ve ustu en az
    // cikti tabanini sifira indirirdi.
    it('maxSlippageBps ust siniri: 2000 kabul, 2001 / 10000 / 20000 -> null', () => {
        expect(parseUnrefGuard({ ...BUY_GUARD, maxSlippageBps: 2000 }, { side: 'buy' })).toEqual({ ...BUY_GUARD, maxSlippageBps: 2000 })
        expect(parseUnrefGuard({ ...SELL_GUARD, maxSlippageBps: 2000 }, { side: 'sell' }).maxSlippageBps).toBe(2000)
        for (const maxSlippageBps of [2001, 10000, 20000]) {
            expect(parseUnrefGuard({ ...BUY_GUARD, maxSlippageBps }, { side: 'buy' }), String(maxSlippageBps)).toBeNull()
            expect(parseUnrefGuard({ ...SELL_GUARD, maxSlippageBps }, { side: 'sell' }), String(maxSlippageBps)).toBeNull()
        }
    })

    it('alimda warnings dolu, market null, devBps null, costBps null -> null', () => {
        expect(parseUnrefGuard({ ...BUY_GUARD, warnings: ['band'] }, { side: 'buy' })).toBeNull()
        expect(parseUnrefGuard({ ...BUY_GUARD, market: null }, { side: 'buy' })).toBeNull()
        expect(parseUnrefGuard({ ...BUY_GUARD, devBps: null }, { side: 'buy' })).toBeNull()
        expect(parseUnrefGuard({ ...BUY_GUARD, costBps: null }, { side: 'buy' })).toBeNull()
    })

    it('gecersiz ya da eksik yon argumani -> null', () => {
        expect(parseUnrefGuard(BUY_GUARD, { side: 'x' })).toBeNull()
        expect(parseUnrefGuard(BUY_GUARD, {})).toBeNull()
        expect(parseUnrefGuard(BUY_GUARD)).toBeNull()
    })
})

describe('unrefCapExceeded', () => {
    const buy = (amountIn, over = {}) => unrefCapExceeded({ side: 'buy', capUsd: 1000, amountIn, amountOut: '1', stableDecimals: 6, ...over })

    it('alim USDC (6 ondalik): tam tavan gecer, bir ham birim fazlasi asar', () => {
        expect(buy('1000000000')).toBe(false)
        expect(buy('1000000001')).toBe(true)
        expect(buy('999999999')).toBe(false)
    })

    it('18 ondalikta tavan 10^21: 10^21 gecer, 10^21 + 1 asar', () => {
        expect(buy('1000000000000000000000', { stableDecimals: 18 })).toBe(false)
        expect(buy('1000000000000000000001', { stableDecimals: 18 })).toBe(true)
    })

    it('tutar bicimi sonucu degistirmez: bas sifirli dize ve bigint esit', () => {
        expect(buy('0001000000000')).toBe(false)
        expect(buy(1000000000n)).toBe(false)
        expect(buy('0001000000001')).toBe(true)
        expect(buy(1000000001n)).toBe(true)
    })

    it('alimda amountOut, satimda amountIn dikkate alinmaz', () => {
        expect(buy('1', { amountOut: '99999999999999999999' })).toBe(false)
        const sell = (amountOut, over = {}) => unrefCapExceeded({ side: 'sell', capUsd: 500, amountIn: '99999999999999999999', amountOut, stableDecimals: 6, ...over })
        expect(sell('500000000')).toBe(false)
        expect(sell('500000001')).toBe(true)
    })

    it('satim capUsd 0 = tavan yok: her tutarda false, tutara hic bakilmaz (bozuk tutar bile)', () => {
        const sell = (amountOut, over = {}) => unrefCapExceeded({ side: 'sell', capUsd: 0, amountIn: '1', amountOut, stableDecimals: 6, ...over })
        expect(sell('1')).toBe(false)
        expect(sell('99999999999999999999999999')).toBe(false)
        expect(sell('abc')).toBe(false)
        expect(sell(null, { stableDecimals: 'x' })).toBe(false)
    })

    it('alimda capUsd 0 tavan yok DEGIL: sifirdan buyuk her tutar asar', () => {
        expect(buy('1', { capUsd: 0 })).toBe(true)
        expect(buy('0', { capUsd: 0 })).toBe(false)
    })

    it('kapali-basarisiz: bozuk tutar, bozuk ondalik, gecersiz yon, gecersiz tavan -> true', () => {
        expect(buy('abc')).toBe(true)
        expect(buy(null)).toBe(true)
        expect(buy('-1')).toBe(true)
        expect(buy('1.5')).toBe(true)
        expect(buy('1', { stableDecimals: 'x' })).toBe(true)
        expect(buy('1', { stableDecimals: -1 })).toBe(true)
        expect(buy('1', { stableDecimals: 6.5 })).toBe(true)
        expect(buy('1', { stableDecimals: 1e9 })).toBe(true)
        expect(buy('1', { side: 'hold' })).toBe(true)
        expect(buy('1', { side: undefined })).toBe(true)
        for (const capUsd of [-1, 1.5, '1000', NaN, null, undefined]) expect(buy('1', { capUsd }), String(capUsd)).toBe(true)
        // Satimda da bozuk tavan tavansiz sayilmaz.
        expect(unrefCapExceeded({ side: 'sell', capUsd: '0', amountIn: '1', amountOut: '1', stableDecimals: 6 })).toBe(true)
        expect(unrefCapExceeded({ side: 'sell', capUsd: -1, amountIn: '1', amountOut: '1', stableDecimals: 6 })).toBe(true)
        expect(unrefCapExceeded({ side: 'sell', capUsd: 500, amountIn: '1', amountOut: 'abc', stableDecimals: 6 })).toBe(true)
        expect(unrefCapExceeded()).toBe(true)
    })
})

describe('buildUnrefRecord', () => {
    it('tam 7 alan; tutarlar normallesmis dize; guard ve teklifin fazladan alanlari tasinmaz', () => {
        const rec = buildUnrefRecord({
            guard: parseUnrefGuard(BUY_GUARD, { side: 'buy' }),
            lcxQuote: { ...LCXQ, amountIn: '02000000', amountOut: 513279n, expiresAt: 1, kind: 'rwa' },
        })
        expect(rec).toEqual({
            capUsd: 1000,
            side: 'buy',
            quoteId: LCXQ.quoteId,
            amountIn: '2000000',
            amountOut: '513279',
            minOut: '510712',
            slippageBps: 50,
        })
        expect(Object.keys(rec).sort()).toEqual(['amountIn', 'amountOut', 'capUsd', 'minOut', 'quoteId', 'side', 'slippageBps'])
    })
})

describe('buildUnrefDisplay', () => {
    it('gosterim: 6 alan, taze kopya (guard donmus olsa da gosterim degistirilebilir, birbirine bagli degil)', () => {
        const guard = parseUnrefGuard(SELL_GUARD, { side: 'sell' })
        const a = buildUnrefDisplay(guard)
        expect(a).toEqual({ side: 'sell', capUsd: 0, market: null, devBps: null, costBps: 40, warnings: ['no_market'] })
        a.warnings.push('band')
        expect(guard.warnings).toEqual(['no_market'])
        const b = buildUnrefDisplay(guard)
        expect(b.warnings).toEqual(['no_market'])
        expect(b).not.toBe(a)

        const buyDisplay = buildUnrefDisplay(parseUnrefGuard(BUY_GUARD, { side: 'buy' }))
        expect(buyDisplay.market).toEqual({ usd: 15.34, updatedAt: 1795361940 })
        buyDisplay.market.usd = 1
        expect(buildUnrefDisplay(parseUnrefGuard(BUY_GUARD, { side: 'buy' })).market.usd).toBe(15.34)
    })

})

// Pencerenin aldigi GOSTERIM guvenilmez veridir (guard degil): alti alan, ayni kurallar (parseUnrefGuard ile ortak ic fonksiyon).
describe('parseUnrefDisplay', () => {
    const SELL_MARKET_GUARD = { ...SELL_GUARD, market: { usd: 15.34, updatedAt: null }, warnings: ['band', 'cost'] }
    const KEYS = ['side', 'capUsd', 'market', 'devBps', 'costBps', 'warnings']
    const displayOf = (g, side) => buildUnrefDisplay(parseUnrefGuard(g, { side }))

    it.each([
        ['alim', BUY_GUARD, 'buy'],
        ['satim (market null, no_market)', SELL_GUARD, 'sell'],
        ['satim (market var, band + cost)', SELL_MARKET_GUARD, 'sell'],
    ])('gosterim-sozlesmesi: %s (buildUnrefDisplay ciktisi kabul edilir, taze ve donmamis kopya)', (_ad, G, side) => {
        const d = displayOf(G, side)
        const out = parseUnrefDisplay(d, { side })

        expect(out).toEqual(d)
        expect(out).not.toBe(d)
        expect(out.warnings).not.toBe(d.warnings)
        if (d.market !== null) expect(out.market).not.toBe(d.market)
        expect(Object.isFrozen(out)).toBe(false)
        expect(Object.isFrozen(out.warnings)).toBe(false)
        if (out.market !== null) expect(Object.isFrozen(out.market)).toBe(false)
        expect(Object.keys(out)).toEqual(KEYS)

        // Tam guard verilse de guard'a ozgu uc anahtar (v, usd, maxSlippageBps) atilir.
        const fromGuard = parseUnrefDisplay(G, { side })
        expect(fromGuard).toEqual(d)
        expect(Object.keys(fromGuard)).toEqual(KEYS)

        // Bilinmeyen anahtar kopyalanmaz.
        const extra = parseUnrefDisplay({ ...d, foo: 1 }, { side })
        expect(extra).toEqual(d)
        expect(Object.hasOwn(extra, 'foo')).toBe(false)
        expect(Object.keys(extra)).toEqual(KEYS)
    })

    it('gosterim-sozlesmesi: cikti ham nesneden bagimsiz (gonderen sonradan degistirse de etkilenmez)', () => {
        const raw = { ...displayOf(BUY_GUARD, 'buy') }
        const out = parseUnrefDisplay(raw, { side: 'buy' })
        raw.market.usd = 1
        raw.warnings.push('band')
        expect(out.market.usd).toBe(15.34)
        expect(out.warnings).toEqual([])
    })

    describe('gosterim-kurallari (her biri null)', () => {
        const BUY_D = displayOf(BUY_GUARD, 'buy')
        const SELL_D = displayOf(SELL_GUARD, 'sell')
        const bad = (over, opts = { side: 'buy' }) => parseUnrefDisplay({ ...BUY_D, ...over }, opts)
        const without = (key) => {
            const o = { ...BUY_D }
            delete o[key]
            return parseUnrefDisplay(o, { side: 'buy' })
        }

        it('ham deger nesne degil', () => {
            for (const raw of [undefined, null, 'x', [], 42, true]) expect(parseUnrefDisplay(raw, { side: 'buy' }), String(raw)).toBeNull()
        })

        it('yon: istegin yonuyle esit olmali; yon argumani gecerli olmali', () => {
            expect(parseUnrefDisplay(BUY_D, { side: 'sell' })).toBeNull()
            expect(parseUnrefDisplay(SELL_D, { side: 'buy' })).toBeNull()
            expect(parseUnrefDisplay(BUY_D, {})).toBeNull()
            expect(parseUnrefDisplay(BUY_D)).toBeNull()
            expect(parseUnrefDisplay(BUY_D, null)).toBeNull()
            expect(parseUnrefDisplay(BUY_D, { side: 'x' })).toBeNull()
            expect(bad({ side: 'x' }, { side: 'x' })).toBeNull()
            expect(bad({ side: undefined }, { side: undefined })).toBeNull()
        })

        it('capUsd', () => {
            for (const capUsd of [-1, 1.5, '1000', NaN, null]) expect(bad({ capUsd }), String(capUsd)).toBeNull()
            expect(without('capUsd')).toBeNull()
        })

        it('market', () => {
            for (const market of [{}, [], { usd: 0 }, { usd: NaN }, { usd: '15' }, { usd: 15, updatedAt: 'x' }, { usd: -1, updatedAt: 1 }, 'x']) {
                expect(bad({ market }), JSON.stringify(market)).toBeNull()
            }
            expect(bad({ market: undefined })).toBeNull()
            expect(without('market')).toBeNull()
        })

        it('devBps ve costBps', () => {
            for (const bps of ['27', NaN, Infinity, -Infinity, {}, []]) {
                expect(bad({ devBps: bps }), `devBps ${String(bps)}`).toBeNull()
                expect(bad({ costBps: bps }), `costBps ${String(bps)}`).toBeNull()
            }
            expect(without('devBps')).toBeNull()
            expect(without('costBps')).toBeNull()
        })

        it('warnings', () => {
            for (const warnings of ['band', ['x'], ['band', 'x'], {}, null]) expect(bad({ warnings }), JSON.stringify(warnings)).toBeNull()
            expect(without('warnings')).toBeNull()
        })

        it('alimda market, devBps, costBps null olamaz ve uyari bos olmali', () => {
            expect(bad({ market: null })).toBeNull()
            expect(bad({ devBps: null })).toBeNull()
            expect(bad({ costBps: null })).toBeNull()
            expect(bad({ warnings: ['band'] })).toBeNull()
        })

        it('satimda ayni alanlar null ve uyarili olabilir (alima ozgu kurallar satima uygulanmaz)', () => {
            expect(parseUnrefDisplay(SELL_D, { side: 'sell' })).toEqual(SELL_D)
            expect(parseUnrefDisplay({ ...SELL_D, warnings: ['band', 'cost', 'no_impact', 'no_market'] }, { side: 'sell' })).not.toBeNull()
            expect(parseUnrefDisplay({ ...SELL_D, warnings: ['x'] }, { side: 'sell' })).toBeNull()
        })
    })
})

describe('unrefAckValue', () => {
    it('<chainId>:<hisse kucuk harf>:<yon>', () => {
        expect(unrefAckValue({ chainId: 8453, stockAddress: STOCK, side: 'buy' })).toBe(ACK)
        expect(unrefAckValue({ chainId: 1, stockAddress: STOCK, side: 'sell' })).toBe('1:0xb2000000000000000000001e800a7f5189430cd0:sell')
    })

    it('bozuk girdi -> null', () => {
        expect(unrefAckValue({ chainId: 0, stockAddress: STOCK, side: 'buy' })).toBeNull()
        expect(unrefAckValue({ chainId: 8453.5, stockAddress: STOCK, side: 'buy' })).toBeNull()
        expect(unrefAckValue({ chainId: '8453', stockAddress: STOCK, side: 'buy' })).toBeNull()
        expect(unrefAckValue({ chainId: 8453, stockAddress: '', side: 'buy' })).toBeNull()
        expect(unrefAckValue({ chainId: 8453, stockAddress: undefined, side: 'buy' })).toBeNull()
        expect(unrefAckValue({ chainId: 8453, stockAddress: STOCK, side: 'hold' })).toBeNull()
        expect(unrefAckValue()).toBeNull()
    })
})

describe('admitUnrefQuote', () => {
    const data = () => ({ guard: { ...BUY_GUARD, market: { ...BUY_GUARD.market }, warnings: [] }, rwa: { refDeviationBps: null } })
    const admit = (over = {}) => admitUnrefQuote({ data: data(), side: 'buy', pay: USDC_BASE, amountIn: '2000000', lcxQuote: LCXQ, ...over })

    it('referansli teklif -> null (bu kural yok)', () => {
        expect(admit({ data: { rwa: { refDeviationBps: -26.66 } } })).toBeNull()
        expect(admit({ data: { rwa: { refDeviationBps: 0 } } })).toBeNull()
    })

    it('alim basarisi: 7 alanli kayit + gosterim', () => {
        expect(admit()).toEqual({
            ok: true,
            record: {
                capUsd: 1000,
                side: 'buy',
                quoteId: LCXQ.quoteId,
                amountIn: '2000000',
                amountOut: '513279',
                minOut: '510712',
                slippageBps: 50,
            },
            display: { side: 'buy', capUsd: 1000, market: { usd: 15.34, updatedAt: 1795361940 }, devBps: 15, costBps: 15, warnings: [] },
        })
    })

    it('satim basarisi (tavan yok): kayit capUsd 0, gosterim uyarilari tasir', () => {
        const sellQuote = { quoteId: 'q_sell', amountIn: '3000000000000000000', amountOut: '500000001', minOut: '490000000', slippageBps: 100 }
        const out = admitUnrefQuote({ data: { guard: SELL_GUARD }, side: 'sell', pay: USDC_BASE, amountIn: '3000000000000000000', lcxQuote: sellQuote })
        expect(out.ok).toBe(true)
        expect(out.record).toEqual({ capUsd: 0, side: 'sell', quoteId: 'q_sell', amountIn: '3000000000000000000', amountOut: '500000001', minOut: '490000000', slippageBps: 100 })
        expect(out.display).toEqual({ side: 'sell', capUsd: 0, market: null, devBps: null, costBps: 40, warnings: ['no_market'] })
    })

    it('ham guard (imza var) ama gecersiz blok -> LCX_UNAVAILABLE', () => {
        expect(admit({ data: { guard: { ...BUY_GUARD, v: 2 } } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ data: { guard: null } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ data: { guard: {} } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ data: { rwa: { refDeviationBps: null } } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ data: null })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        // Blok baska yon icin: yon uyusmazligi.
        expect(admit({ side: 'sell' })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
    })

    it('odeme yok, native ya da ondalik tam sayi degil -> LCX_UNAVAILABLE', () => {
        for (const pay of [undefined, null, ETH_BASE, { ...USDC_BASE, native: true }, { ...USDC_BASE, address: '0x0' },
            { ...USDC_BASE, address: '0x0000000000000000000000000000000000000000' },
            { ...USDC_BASE, address: '0x' + 'Ee'.repeat(20) },
            { ...USDC_BASE, decimals: 6.5 }, { ...USDC_BASE, decimals: '6' }, { ...USDC_BASE, decimals: undefined }]) {
            expect(admit({ pay }), JSON.stringify(pay)).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        }
    })

    it('alim tavani: 1000000001 -> LCX_UNREF_CAP; tam tavan gecer', () => {
        expect(admit({ amountIn: '1000000001', lcxQuote: { ...LCXQ, amountIn: '1000000001' } })).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
        // Tavan, cagiranin verdigi amountIn uzerinden olculur.
        expect(admit({ amountIn: '1000000001' })).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
        expect(admit({ amountIn: '1000000000', lcxQuote: { ...LCXQ, amountIn: '1000000000' } }).ok).toBe(true)
    })

    it('alim-tavani-teklif-tutari: alimda tavan teklifin kendi tutarina (kayda giren deger) da bakar; satim yalniz amountOut ile', () => {
        // Cagiranin tutari tavan altinda, kayda girecek teklif tutari ustunde: tavan asilmis sayilir.
        expect(admit({ amountIn: '2000000', lcxQuote: { ...LCXQ, amountIn: '1000000001' } })).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
        // Tam tavan gecer (kayit teklifin tutarini saklar).
        const exact = admit({ amountIn: '2000000', lcxQuote: { ...LCXQ, amountIn: '1000000000' } })
        expect(exact.ok).toBe(true)
        expect(exact.record.amountIn).toBe('1000000000')
        // Bas sifirli ya da bigint teklif tutari da normallesip olculur.
        expect(admit({ amountIn: '2000000', lcxQuote: { ...LCXQ, amountIn: '01000000001' } })).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
        expect(admit({ amountIn: '2000000', lcxQuote: { ...LCXQ, amountIn: 1000000001n } })).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
        // Normallesmeyen teklif tutari bugunku sonucu korur: kayit kontrolu LCX_UNAVAILABLE der (tavan degil).
        expect(admit({ amountIn: '2000000', lcxQuote: { ...LCXQ, amountIn: 'x' } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })

        // Satim: teklifin amountIn'i dev bir hisse tutari olsa da yalniz amountOut satim tavanina karsi olculur.
        const sell = (amountOut) => admitUnrefQuote({
            data: { guard: { ...SELL_GUARD, capUsd: 500 } },
            side: 'sell',
            pay: USDC_BASE,
            amountIn: '99999999999999999999999',
            lcxQuote: { ...LCXQ, amountIn: '99999999999999999999999', amountOut },
        })
        expect(sell('500000000').ok).toBe(true)
        expect(sell('500000001')).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
    })

    it('satim tavani (sunucu sell cap 500): 500000001 -> LCX_UNREF_CAP', () => {
        const out = admitUnrefQuote({
            data: { guard: { ...SELL_GUARD, capUsd: 500 } },
            side: 'sell',
            pay: USDC_BASE,
            amountIn: '9',
            lcxQuote: { ...LCXQ, amountIn: '9', amountOut: '500000001' },
        })
        expect(out).toEqual({ ok: false, code: 'LCX_UNREF_CAP' })
    })

    it('kayma: slippageBps blok tavanini (200) asarsa ya da tam sayi degilse -> LCX_UNAVAILABLE; tam tavan gecer', () => {
        expect(admit({ lcxQuote: { ...LCXQ, slippageBps: 201 } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ lcxQuote: { ...LCXQ, slippageBps: '50' } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ lcxQuote: { ...LCXQ, slippageBps: 0.5 } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ lcxQuote: { ...LCXQ, slippageBps: undefined } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(admit({ lcxQuote: { ...LCXQ, slippageBps: 200 } }).ok).toBe(true)
    })

    it('blok kayma tavani 2000 (sunucu ust siniri) gecer; 2001 -> LCX_UNAVAILABLE (gecersiz blok)', () => {
        const withMax = (maxSlippageBps) => admit({ data: { ...data(), guard: { ...data().guard, maxSlippageBps } } })
        expect(withMax(2000).ok).toBe(true)
        expect(withMax(2001)).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(withMax(10000)).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
    })

    it('kayma kontrolu tavandan once gelir (ikisi de ihlalse LCX_UNAVAILABLE)', () => {
        expect(admit({ amountIn: '1000000001', lcxQuote: { ...LCXQ, amountIn: '1000000001', slippageBps: 201 } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
    })

    // Final inceleme srv-core-10 (istemci yarisi): ALIMDA LCX'in minOut'u blok kayma tavaninin izin verdigi tabandan asagi olamaz:
    // floor(amountOut * (10000 - maxSlippageBps) / 10000) = floor(513279 * 9800 / 10000) = 503013. Satista bakilmaz.
    describe('alimda en az cikti (blok kayma tavani)', () => {
        it('fikstur gecer; tam taban (503013) gecer; bir birim asagisi (503012) -> LCX_UNAVAILABLE', () => {
            expect(admit().ok).toBe(true)
            expect((513279n * 9800n) / 10000n).toBe(503013n)
            expect(admit({ lcxQuote: { ...LCXQ, minOut: '503013' } }).ok).toBe(true)
            expect(admit({ lcxQuote: { ...LCXQ, minOut: '503012' } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
            expect(admit({ lcxQuote: { ...LCXQ, minOut: 503012n } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        })

        it('taban blok tavanindan hesaplanir (teklifin kaymasindan degil): maxSlippageBps 100 iken 508146 gecer, 508145 reddedilir', () => {
            const tight = (minOut) => admit({ data: { ...data(), guard: { ...data().guard, maxSlippageBps: 100 } }, lcxQuote: { ...LCXQ, minOut } })
            expect((513279n * 9900n) / 10000n).toBe(508146n)
            expect(tight('508146').ok).toBe(true)
            expect(tight('508145')).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        })

        it('en az cikti kontrolu kaymadan sonra, tavandan once: taban ihlali + tavan asimi -> LCX_UNAVAILABLE', () => {
            expect(admit({ amountIn: '1000000001', lcxQuote: { ...LCXQ, amountIn: '1000000001', minOut: '1' } })).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        })

        it('satim olculmez: cok dusuk minOut ile satim yine kabul (kayit minOut u aynen tasir)', () => {
            const sellQuote = { quoteId: 'q_sell', amountIn: '3000000000000000000', amountOut: '500000001', minOut: '1', slippageBps: 100 }
            const out = admitUnrefQuote({ data: { guard: SELL_GUARD }, side: 'sell', pay: USDC_BASE, amountIn: '3000000000000000000', lcxQuote: sellQuote })
            expect(out.ok).toBe(true)
            expect(out.record.minOut).toBe('1')
        })
    })

    it('kayit alanlari normallesemiyorsa kapali-basarisiz: LCX_UNAVAILABLE', () => {
        for (const over of [{ quoteId: '' }, { quoteId: undefined }, { amountOut: 'x' }, { minOut: null }, { amountIn: '1.5' }]) {
            expect(admit({ lcxQuote: { ...LCXQ, ...over } }), JSON.stringify(over)).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        }
    })

    it('derin dondurulmus data degismez ve hata atilmaz', () => {
        const frozen = deepFreeze(data())
        const snapshot = JSON.stringify(frozen)
        expect(admit({ data: frozen }).ok).toBe(true)
        expect(JSON.stringify(frozen)).toBe(snapshot)
        // Donmus blok donen gosterim degistirilebilir ve veriye dokunmaz.
        const out = admit({ data: frozen })
        out.display.warnings.push('x')
        out.display.market.usd = 1
        expect(JSON.stringify(frozen)).toBe(snapshot)
    })
})

describe('checkUnrefExec', () => {
    const REC = { capUsd: 1000, side: 'buy', quoteId: LCXQ.quoteId, amountIn: '2000000', amountOut: '513279', minOut: '510712', slippageBps: 50 }
    const REQ = { side: 'buy', stockAddress: STOCK, pay: USDC_BASE, amountIn: '2000000' }
    const SELL_REC = { capUsd: 0, side: 'sell', quoteId: 'q_sell', amountIn: '3000000000000000000', amountOut: '500000001', minOut: '490000000', slippageBps: 100 }
    const SELL_Q = { quoteId: 'q_sell', amountIn: '3000000000000000000', amountOut: '500000001', minOut: '490000000', slippageBps: 100 }
    const SELL_REQ = { side: 'sell', stockAddress: STOCK, pay: USDC_BASE, amountIn: '3000000000000000000' }
    const SELL_ACK = '8453:0xb2000000000000000000001e800a7f5189430cd0:sell'
    const run = (over = {}) => checkUnrefExec({ record: REC, chainId: 8453, lcxQuote: LCXQ, req: REQ, unrefAck: ACK, signing: true, ...over })
    const runSell = (over = {}) => checkUnrefExec({ record: SELL_REC, chainId: 8453, lcxQuote: SELL_Q, req: SELL_REQ, unrefAck: SELL_ACK, signing: true, ...over })
    const mismatch = (field) => ({ code: 'LCX_QUOTE_MISMATCH', field })

    it('her sey eslesir -> null', () => {
        expect(run()).toBeNull()
        expect(runSell()).toBeNull()
    })

    it('gecersiz kayit -> LCX_QUOTE_MISMATCH field lcxQuote', () => {
        for (const record of [null, undefined, 'x', [], {}, { ...REC, capUsd: -1 }, { ...REC, capUsd: 1.5 }, { ...REC, capUsd: '1000' }, { ...REC, side: 'hold' },
            { ...REC, quoteId: '' }, { ...REC, amountIn: 'x' }, { ...REC, amountOut: -1 }, { ...REC, minOut: null }, { ...REC, slippageBps: 0 }, { ...REC, slippageBps: '50' }]) {
            expect(run({ record }), JSON.stringify(record)).toEqual(mismatch('lcxQuote'))
        }
        expect(run({ lcxQuote: null })).toEqual(mismatch('lcxQuote'))
        expect(run({ lcxQuote: 'x' })).toEqual(mismatch('lcxQuote'))
    })

    it('yon farkli -> side', () => {
        expect(run({ req: { ...REQ, side: 'sell' } })).toEqual(mismatch('side'))
        expect(run({ req: { ...REQ, side: undefined } })).toEqual(mismatch('side'))
        expect(run({ req: undefined })).toEqual(mismatch('side'))
    })

    it('quoteId farkli -> quoteId', () => {
        expect(run({ lcxQuote: { ...LCXQ, quoteId: 'q_baska' } })).toEqual(mismatch('quoteId'))
        expect(run({ lcxQuote: { ...LCXQ, quoteId: undefined } })).toEqual(mismatch('quoteId'))
    })

    it('amountIn: bicim farki (bas sifir, bigint) sahte ret uretmez; gercek fark ret', () => {
        expect(run({ lcxQuote: { ...LCXQ, amountIn: '02000000' } })).toBeNull()
        expect(run({ lcxQuote: { ...LCXQ, amountIn: 2000000n } })).toBeNull()
        expect(run({ req: { ...REQ, amountIn: '02000000' } })).toBeNull()
        expect(run({ req: { ...REQ, amountIn: 2000000n } })).toBeNull()
        expect(run({ record: { ...REC, amountIn: '02000000' } })).toBeNull()
        expect(run({ lcxQuote: { ...LCXQ, amountIn: '2000001' } })).toEqual(mismatch('amountIn'))
        expect(run({ req: { ...REQ, amountIn: '2000001' } })).toEqual(mismatch('amountIn'))
        expect(run({ req: { ...REQ, amountIn: undefined } })).toEqual(mismatch('amountIn'))
        expect(run({ lcxQuote: { ...LCXQ, amountIn: 'abc' } })).toEqual(mismatch('amountIn'))
    })

    it('amountOut, minOut (gevsek taban dahil), slippageBps: ilgili alan', () => {
        expect(run({ lcxQuote: { ...LCXQ, amountOut: '513280' } })).toEqual(mismatch('amountOut'))
        expect(run({ lcxQuote: { ...LCXQ, amountOut: undefined } })).toEqual(mismatch('amountOut'))
        expect(run({ lcxQuote: { ...LCXQ, minOut: '510711' } })).toEqual(mismatch('minOut'))
        expect(run({ lcxQuote: { ...LCXQ, minOut: '510713' } })).toEqual(mismatch('minOut'))
        expect(run({ lcxQuote: { ...LCXQ, slippageBps: '50' } })).toEqual(mismatch('slippageBps'))
        expect(run({ lcxQuote: { ...LCXQ, slippageBps: 51 } })).toEqual(mismatch('slippageBps'))
        expect(run({ lcxQuote: { ...LCXQ, amountOut: 513279n, minOut: '0510712' } })).toBeNull()
    })

    it('ilk hata kazanir: sira side, quoteId, amountIn, amountOut, minOut, slippageBps, payToken, tavan, onay', () => {
        const all = { quoteId: 'q_x', amountIn: '1', amountOut: '1', minOut: '1', slippageBps: 1 }
        expect(run({ lcxQuote: all, req: { ...REQ, side: 'sell', pay: ETH_BASE }, unrefAck: undefined })).toEqual(mismatch('side'))
        expect(run({ lcxQuote: all, req: { ...REQ, pay: ETH_BASE }, unrefAck: undefined })).toEqual(mismatch('quoteId'))
        expect(run({ lcxQuote: { ...all, quoteId: LCXQ.quoteId } })).toEqual(mismatch('amountIn'))
        expect(run({ lcxQuote: { ...all, quoteId: LCXQ.quoteId, amountIn: '2000000' } })).toEqual(mismatch('amountOut'))
        expect(run({ lcxQuote: { ...all, quoteId: LCXQ.quoteId, amountIn: '2000000', amountOut: '513279' } })).toEqual(mismatch('minOut'))
        expect(run({ lcxQuote: { ...LCXQ, slippageBps: 1 }, req: { ...REQ, pay: ETH_BASE }, unrefAck: undefined })).toEqual(mismatch('slippageBps'))
        expect(run({ record: { ...REC, capUsd: 1 }, req: { ...REQ, pay: ETH_BASE }, unrefAck: undefined })).toEqual(mismatch('payToken'))
        expect(run({ record: { ...REC, capUsd: 1 }, unrefAck: undefined })).toEqual({ code: 'LCX_UNREF_CAP' })
    })

    it('native ya da eksik odeme -> payToken', () => {
        expect(run({ req: { ...REQ, pay: ETH_BASE } })).toEqual(mismatch('payToken'))
        expect(run({ req: { ...REQ, pay: { ...USDC_BASE, native: true } } })).toEqual(mismatch('payToken'))
        expect(run({ req: { ...REQ, pay: { ...USDC_BASE, address: '0x0' } } })).toEqual(mismatch('payToken'))
        expect(run({ req: { ...REQ, pay: undefined } })).toEqual(mismatch('payToken'))
        expect(run({ req: { ...REQ, pay: null } })).toEqual(mismatch('payToken'))
        expect(run({ req: { ...REQ, pay: { ...USDC_BASE, decimals: '6' } } })).toEqual(mismatch('payToken'))
    })

    it('alim tavani: kayitli tavan (capUsd 1) asildi -> LCX_UNREF_CAP; signing false olsa da gecerli', () => {
        expect(run({ record: { ...REC, capUsd: 1 } })).toEqual({ code: 'LCX_UNREF_CAP' })
        expect(run({ record: { ...REC, capUsd: 1 }, signing: false, unrefAck: undefined })).toEqual({ code: 'LCX_UNREF_CAP' })
        // 2 USDC = tavan 2 $ -> gecer; 1.999999 USDC tavani asmaz zaten.
        expect(run({ record: { ...REC, capUsd: 2 } })).toBeNull()
    })

    it('satim: capUsd 0 tavan yok -> null; capUsd 500 ve kayitli amountOut 500000001 -> LCX_UNREF_CAP', () => {
        expect(runSell({ record: { ...SELL_REC, capUsd: 0, amountOut: '99999999999999999999' }, lcxQuote: { ...SELL_Q, amountOut: '99999999999999999999' } })).toBeNull()
        expect(runSell({ record: { ...SELL_REC, capUsd: 500 } })).toEqual({ code: 'LCX_UNREF_CAP' })
        expect(runSell({ record: { ...SELL_REC, capUsd: 500, amountOut: '500000000' }, lcxQuote: { ...SELL_Q, amountOut: '500000000' } })).toBeNull()
    })

    it('onay: yok, baska zincir, baska hisse, baska yon, buyuk harfli hisse, bos -> LCX_UNREF_ACK', () => {
        for (const unrefAck of [undefined, null, '', '1:0xb2000000000000000000001e800a7f5189430cd0:buy', '8453:0x0000000000000000000000000000000000000001:buy',
            '8453:0xb2000000000000000000001e800a7f5189430cd0:sell', '8453:0xb2000000000000000000001E800A7F5189430CD0:buy', STOCK, true, 8453]) {
            expect(run({ unrefAck }), String(unrefAck)).toEqual({ code: 'LCX_UNREF_ACK' })
        }
        expect(run({ chainId: 1 })).toEqual({ code: 'LCX_UNREF_ACK' })
        expect(run({ req: { ...REQ, stockAddress: '0x0000000000000000000000000000000000000001' } })).toEqual({ code: 'LCX_UNREF_ACK' })
        expect(runSell({ unrefAck: ACK })).toEqual({ code: 'LCX_UNREF_ACK' })
    })

    it('onay beklenen deger kurulamazsa (bozuk chainId / hisse adresi) ve onay null ise gecmez', () => {
        expect(run({ chainId: undefined, unrefAck: null })).toEqual({ code: 'LCX_UNREF_ACK' })
        expect(run({ req: { ...REQ, stockAddress: undefined }, unrefAck: null })).toEqual({ code: 'LCX_UNREF_ACK' })
    })

    it('signing yalniz literal false iken onayi atlar; undefined, "false", 0, null onay ister', () => {
        expect(run({ signing: false, unrefAck: undefined })).toBeNull()
        expect(run({ signing: false, unrefAck: 'sacma' })).toBeNull()
        for (const signing of [undefined, 'false', 0, null, '', 'true']) {
            expect(run({ signing, unrefAck: undefined }), String(signing)).toEqual({ code: 'LCX_UNREF_ACK' })
        }
        expect(run({ signing: undefined })).toBeNull() // dogru onay ile gecer
        expect(checkUnrefExec({ record: REC, chainId: 8453, lcxQuote: LCXQ, req: REQ })).toEqual({ code: 'LCX_UNREF_ACK' })
    })

    it('signing false olsa da kayit esitligi (side/quoteId/tutar/minOut) zorunlu', () => {
        expect(run({ signing: false, lcxQuote: { ...LCXQ, minOut: '1' } })).toEqual(mismatch('minOut'))
        expect(run({ signing: false, req: { ...REQ, pay: ETH_BASE } })).toEqual(mismatch('payToken'))
    })

    it('bozuk cagri (arguman yok) kapali-basarisiz, firlatmaz', () => {
        expect(checkUnrefExec()).toEqual(mismatch('lcxQuote'))
        expect(checkUnrefExec({})).toEqual(mismatch('lcxQuote'))
    })
})

// unrefGuard.js ice aktarma yapmaz: native gosterimleri utils/nativeAsset.js'ten ayri bir kume olarak tasir. Bu test iki kumenin
// ayrismasini yakalar (nativeAsset.js'e yeni bir yer tutucu eklenirse, unrefGuard.js ogrenene kadar burasi kirmizi kalir).
describe('native-kumesi-esitligi', () => {
    const NATIVE_FORMS = ['0x0', '0x0000000000000000000000000000000000000000', '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE']
    const withVariants = (a) => [a, a.toLowerCase(), `  ${a}  `, `  ${a.toLowerCase()}  `]
    const GUARDED = () => ({ guard: { ...BUY_GUARD, market: { ...BUY_GUARD.market }, warnings: [] }, rwa: { refDeviationBps: null } })
    const BUY_REC = { capUsd: 1000, side: 'buy', quoteId: LCXQ.quoteId, amountIn: '2000000', amountOut: '513279', minOut: '510712', slippageBps: 50 }
    const BUY_REQ = { side: 'buy', stockAddress: STOCK, amountIn: '2000000' }
    const admitWith = (pay) => admitUnrefQuote({ data: GUARDED(), side: 'buy', pay, amountIn: '2000000', lcxQuote: LCXQ })
    const execWith = (pay) => checkUnrefExec({ record: BUY_REC, chainId: 8453, lcxQuote: LCXQ, req: { ...BUY_REQ, pay }, unrefAck: ACK, signing: true })

    const expectRefused = (address) => {
        // `native` bayragi YOK: karar yalniz adresten verilir.
        const pay = { address, decimals: 18 }
        expect(isNativeAsset(address), `isNativeAsset ${JSON.stringify(address)}`).toBe(true)
        expect(admitWith(pay), `admit ${JSON.stringify(address)}`).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
        expect(execWith(pay), `exec ${JSON.stringify(address)}`).toEqual({ code: 'LCX_QUOTE_MISMATCH', field: 'payToken' })
    }

    it('kontrol: stable odeme ayni girdilerle kabul edilir (ret odeme satirindan gelir)', () => {
        expect(admitWith(USDC_BASE).ok).toBe(true)
        expect(execWith(USDC_BASE)).toBeNull()
    })

    it.each(NATIVE_FORMS)('%s (kucuk harf ve bosluklu halleriyle) native sayilir ve reddedilir', (form) => {
        for (const address of withVariants(form)) expectRefused(address)
    })

    it('nativeAsset.js NATIVE_PLACEHOLDERS kumesindeki her adres unrefGuard.js tarafindan da reddedilir', () => {
        const src = readFileSync(fileURLToPath(new URL('../nativeAsset.js', import.meta.url)), 'utf8')
        const block = src.match(/NATIVE_PLACEHOLDERS\s*=\s*new Set\(\[([\s\S]*?)\]\)/)
        expect(block, 'NATIVE_PLACEHOLDERS kumesi kaynakta bulunamadi').not.toBeNull()
        const literals = [...block[1].matchAll(/'(0x[0-9a-fA-F]*)'/g)].map((m) => m[1])
        expect(literals.length).toBeGreaterThanOrEqual(NATIVE_FORMS.length)
        for (const literal of literals) {
            for (const address of withVariants(literal)) expectRefused(address)
        }
    })
})

// Tek nesne argumanli fonksiyonlar null ya da nesne olmayan argumanla firlatmaz: bos sayilir, kapali-basarisiz sonuc doner.
describe('bozuk-cagri-firlatmaz', () => {
    const BAD_ARGS = [null, 'x', 42]
    const SHOWN = buildUnrefDisplay(parseUnrefGuard(BUY_GUARD, { side: 'buy' }))

    it.each(BAD_ARGS)('admitUnrefQuote(%j) -> LCX_UNAVAILABLE', (bad) => {
        expect(() => admitUnrefQuote(bad)).not.toThrow()
        expect(admitUnrefQuote(bad)).toEqual({ ok: false, code: 'LCX_UNAVAILABLE' })
    })

    it.each(BAD_ARGS)('checkUnrefExec(%j) -> LCX_QUOTE_MISMATCH lcxQuote', (bad) => {
        expect(() => checkUnrefExec(bad)).not.toThrow()
        expect(checkUnrefExec(bad)).toEqual({ code: 'LCX_QUOTE_MISMATCH', field: 'lcxQuote' })
    })

    it.each(BAD_ARGS)('unrefCapExceeded(%j) -> true', (bad) => {
        expect(() => unrefCapExceeded(bad)).not.toThrow()
        expect(unrefCapExceeded(bad)).toBe(true)
    })

    it.each(BAD_ARGS)('unrefAckValue(%j) -> null', (bad) => {
        expect(() => unrefAckValue(bad)).not.toThrow()
        expect(unrefAckValue(bad)).toBeNull()
    })

    it.each(BAD_ARGS)('parseUnrefGuard ve parseUnrefDisplay, secenek argumani %j -> null', (bad) => {
        expect(() => parseUnrefGuard(BUY_GUARD, bad)).not.toThrow()
        expect(parseUnrefGuard(BUY_GUARD, bad)).toBeNull()
        expect(() => parseUnrefDisplay({}, bad)).not.toThrow()
        expect(parseUnrefDisplay({}, bad)).toBeNull()
        // Gecerli gosterim bile yon argumani bozuksa kabul edilmez.
        expect(parseUnrefDisplay(SHOWN, bad)).toBeNull()
    })
})
