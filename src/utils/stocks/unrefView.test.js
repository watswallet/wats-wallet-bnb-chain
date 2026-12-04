// unrefView (Gorev 17): referanssiz hisse ekran modeli. Saf: rozet, uyari anahtarlari ve kart metinleri.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unrefBadgeOf, unrefWarnKeys, unrefGapText, unrefMarketText, unrefCapText, unrefCardOf } from './unrefView'
import { yorumsuz } from '../../test-utils/kaynakTarama'

const USD_DISPLAY = { code: 'usd', rate: 1, fellBack: false }
const EUR_DISPLAY = { code: 'eur', rate: 0.92, fellBack: false }

describe('unrefBadgeOf', () => {
    it('sell_only satir once: yalniz satis rozeti', () => {
        expect(unrefBadgeOf({ referenced: false, mode: 'sell_only' })).toEqual({ kind: 'sellOnly', key: 'stockUnref.sellOnly' })
    })

    it('referanssiz full satir: referans yok rozeti', () => {
        expect(unrefBadgeOf({ referenced: false, mode: 'full' })).toEqual({ kind: 'badge', key: 'stockUnref.badge' })
    })

    it('sell_only referanssizdan once gelir (referenced bayragi ne olursa olsun)', () => {
        expect(unrefBadgeOf({ mode: 'sell_only' })).toEqual({ kind: 'sellOnly', key: 'stockUnref.sellOnly' })
        expect(unrefBadgeOf({ referenced: true, mode: 'sell_only' })).toEqual({ kind: 'sellOnly', key: 'stockUnref.sellOnly' })
    })

    it('referansli LCX satiri, statik katalog satiri ve bozuk girdi: null', () => {
        expect(unrefBadgeOf({ source: 'lcx', referenced: true })).toBeNull()
        expect(unrefBadgeOf({ source: 'lcx' })).toBeNull()
        expect(unrefBadgeOf({ issuer: 'bstocks', symbol: 'TSLAb' })).toBeNull()
        expect(unrefBadgeOf({ referenced: 'false' })).toBeNull()
        expect(unrefBadgeOf(null)).toBeNull()
        expect(unrefBadgeOf(undefined)).toBeNull()
    })
})

describe('unrefWarnKeys', () => {
    it('band, cost ve no_impact tek fiyat uyarisi; no_market ayri; sira [price, noMarket]', () => {
        expect(unrefWarnKeys(['band', 'cost', 'no_market'])).toEqual(['stockUnref.warn.price', 'stockUnref.warn.noMarket'])
        expect(unrefWarnKeys(['no_market', 'band'])).toEqual(['stockUnref.warn.price', 'stockUnref.warn.noMarket'])
        expect(unrefWarnKeys(['no_impact'])).toEqual(['stockUnref.warn.price'])
        expect(unrefWarnKeys(['no_market'])).toEqual(['stockUnref.warn.noMarket'])
    })

    it('tekrarsiz', () => {
        expect(unrefWarnKeys(['band', 'band', 'cost', 'no_impact', 'no_market', 'no_market'])).toEqual([
            'stockUnref.warn.price',
            'stockUnref.warn.noMarket',
        ])
    })

    it('bos, dizi olmayan ve bilinmeyen kodlar: uyari yok', () => {
        expect(unrefWarnKeys([])).toEqual([])
        expect(unrefWarnKeys(undefined)).toEqual([])
        expect(unrefWarnKeys(null)).toEqual([])
        expect(unrefWarnKeys('band')).toEqual([])
        expect(unrefWarnKeys({ 0: 'band' })).toEqual([])
        expect(unrefWarnKeys(['bilinmeyen', 7, null])).toEqual([])
    })
})

describe('unrefGapText', () => {
    it('+0.15% bicimi (alim: pozitif fark isaretli)', () => {
        expect(unrefGapText(15)).toBe('+0.15%')
        expect(unrefGapText(200)).toBe('+2.00%')
    })

    it('negatif fark eksi isaretli, sifir isaretsiz', () => {
        expect(unrefGapText(-15)).toBe('-0.15%')
        expect(unrefGapText(0)).toBe('0.00%')
        expect(unrefGapText(-0.1)).toBe('0.00%')
    })

    it('sonlu sayi degilse cizgi', () => {
        expect(unrefGapText(NaN)).toBe('-')
        expect(unrefGapText(Infinity)).toBe('-')
        expect(unrefGapText(null)).toBe('-')
        expect(unrefGapText(undefined)).toBe('-')
        expect(unrefGapText('15')).toBe('-')
    })
})

describe('unrefMarketText', () => {
    it('piyasa fiyati ekranin para birimiyle yazilir', () => {
        expect(unrefMarketText({ usd: 15.34, updatedAt: 1795361940 }, USD_DISPLAY, 'en')).toBe('$15.34')
    })

    it('piyasa yoksa ya da fiyat sonlu degilse cizgi', () => {
        expect(unrefMarketText(null, USD_DISPLAY, 'en')).toBe('-')
        expect(unrefMarketText(undefined, USD_DISPLAY, 'en')).toBe('-')
        expect(unrefMarketText({ usd: NaN, updatedAt: null }, USD_DISPLAY, 'en')).toBe('-')
        expect(unrefMarketText({ updatedAt: null }, USD_DISPLAY, 'en')).toBe('-')
    })
})

describe('unrefCapText', () => {
    it('tavan ekranin dolar bicimiyle (dil ve para birimi izlenir)', () => {
        expect(unrefCapText(1000, USD_DISPLAY, 'en')).toBe('$1,000.00')
        expect(unrefCapText(1000, USD_DISPLAY, 'tr')).toBe('$1.000,00')
        expect(unrefCapText(1000, EUR_DISPLAY, 'en')).toBe('€920.00')
    })

    it('sifir, eksi ve sonlu olmayan tavan: bos metin (cagiran satiri gizler)', () => {
        expect(unrefCapText(0, USD_DISPLAY, 'en')).toBe('')
        expect(unrefCapText(-5, USD_DISPLAY, 'en')).toBe('')
        expect(unrefCapText(NaN, USD_DISPLAY, 'en')).toBe('')
        expect(unrefCapText(undefined, USD_DISPLAY, 'en')).toBe('')
        expect(unrefCapText('1000', USD_DISPLAY, 'en')).toBe('')
    })
})

describe('unrefCardOf', () => {
    const UNREF = Object.freeze({
        side: 'buy',
        capUsd: 1000,
        market: { usd: 15.34, updatedAt: 1795361940 },
        devBps: 15,
        costBps: 15,
        warnings: [],
    })

    it('alim karti: piyasa fiyati, fark ve uyari yok', () => {
        expect(unrefCardOf({ unref: UNREF, display: USD_DISPLAY, locale: 'en' })).toEqual({ marketText: '$15.34', gapText: '+0.15%', warnKeys: [] })
    })

    it('satim karti: uyari anahtarlari warnings dizisinden', () => {
        const unref = { ...UNREF, side: 'sell', warnings: ['band', 'no_market'] }
        expect(unrefCardOf({ unref, display: USD_DISPLAY, locale: 'en' }).warnKeys).toEqual(['stockUnref.warn.price', 'stockUnref.warn.noMarket'])
    })

    it('market null: piyasa ve fark ikisi de cizgi', () => {
        const unref = { ...UNREF, side: 'sell', market: null, devBps: null, costBps: null, warnings: ['no_market'] }
        expect(unrefCardOf({ unref, display: USD_DISPLAY, locale: 'en' })).toEqual({ marketText: '-', gapText: '-', warnKeys: ['stockUnref.warn.noMarket'] })
        // market yokken sizan bir devBps de yazilmaz
        expect(unrefCardOf({ unref: { ...unref, devBps: 15 }, display: USD_DISPLAY, locale: 'en' }).gapText).toBe('-')
    })

    it('market bicimlenemiyorsa (bos nesne, sonlu olmayan usd) piyasa metni cizgidir ve fark da cizgidir (devBps sayi olsa da)', () => {
        for (const market of [{}, { usd: NaN }]) {
            const card = unrefCardOf({ unref: { market, devBps: 15, warnings: [] }, display: USD_DISPLAY, locale: 'en' })
            expect(card.marketText, JSON.stringify(market)).toBe('-')
            expect(card.gapText, JSON.stringify(market)).toBe('-')
        }
    })

    it('unref yoksa (null / undefined): cizgiler ve uyari yok, firlatmaz', () => {
        expect(unrefCardOf({ unref: null, display: USD_DISPLAY, locale: 'en' })).toEqual({ marketText: '-', gapText: '-', warnKeys: [] })
        expect(unrefCardOf({})).toEqual({ marketText: '-', gapText: '-', warnKeys: [] })
        expect(unrefCardOf()).toEqual({ marketText: '-', gapText: '-', warnKeys: [] })
    })
})

describe('unrefView -- kaynak taramasi', () => {
    it('saf modul: vue ice aktarilmaz, ice aktarma yalniz para bicimleyici ve satir yuklemleri', () => {
        const kaynak = yorumsuz(readFileSync(fileURLToPath(new URL('./unrefView.js', import.meta.url)), 'utf8'))
        expect(kaynak).not.toMatch(/from\s+['"]vue['"]/)
        const ice = [...kaynak.matchAll(/^import\s.*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
        expect(ice.sort()).toEqual(['../money', '../tokenizedStocks'])
    })
})
