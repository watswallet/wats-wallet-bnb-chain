// StockOrderConfirm.vue -- REFERANSSIZ LCX hissesi (ozellik A, Gorev 18; spec 5.4): tek gri satir `stockUnref.badge`, imza onaya baglidir
// (`canSign`) ve `place` argumanina yalniz referanssiz teklifte `unrefAck: true` (LITERAL) girer; dizgeyi motor kurar (Gorev 16).
// Donanim StockOrderConfirm.ssr.test.js'in bStocks bolumuyle ayni (sahte `place`'li motor). Ana dosya DEGISMEDEN yesil kalir.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

// Yoklama: sabit reaktif nesne (zamanlayici/ag yok).
vi.mock('../../composables/useCowOrderWatch', async () => {
    const { reactive, toRef } = await import('vue')
    const __watch = reactive({ phase: 'submitting', apiStatus: null, txHash: null, executedBuy: null, executedSell: null, stillPending: false })
    return {
        useCowOrderWatch: () => Object.fromEntries(Object.keys(__watch).map((k) => [k, toRef(__watch, k)])),
        __watch,
    }
})

import { createApp, render, installChromeStub, createTestPinia, createTestI18n, captureInstance } from '../../test-utils/ssrRender.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import { setLcxStockRows, stockEntry, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import { lcxEngine } from '../../utils/stocks/engines/lcxEngine'
import en from '../../i18n/locales/en.json'
import tr from '../../i18n/locales/tr.json'
import StockOrderConfirm from './StockOrderConfirm.vue'

const HERE = dirname(fileURLToPath(import.meta.url))
const NOW_MS = 1_795_362_000_000
const HIMSC = {
    chainId: 8453, address: `0x${'c3'.repeat(20)}`, symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940,
}
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const HASH = `0x${'12'.repeat(32)}`

const BUY_UNREF = { side: 'buy', capUsd: 1000, market: { usd: 15.34, updatedAt: 1_795_361_940 }, devBps: 15, costBps: 22, warnings: [] }

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
// Kancadan sonra `-` / harf gelmez: `data-confirm-unref` kendi onekli kardesini (`-warn`) yakalamaz.
const hook = (html, name) => (html.match(new RegExp(`<(p|div|span|button)\\b[^>]*${name}(?![-\\w])[^>]*>[\\s\\S]*?<\\/\\1>`)) ?? [''])[0]
const warnLines = (html) => [...html.matchAll(/<p\b[^>]*data-confirm-unref-warn(?![-\w])[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]))
const signTag = (html) => (html.match(/<button[^>]*data-confirm-sign[^>]*>/) ?? [''])[0]
const isDisabled = (tag) => / disabled(=|>| )/.test(tag.replace(/class="[^"]*"/, ''))

const REQUEST = { index: 3, chainId: 8453, side: 'buy', slippage: 0.5, inTokenAddress: BASE_USDC, outTokenAddress: HIMSC.address, amount: '10' }
const ready = () => ({
    success: true, locked: false, lockReason: null, quoteId: 'lc_7', expiresAt: NOW_MS + 30_000,
    request: REQUEST,
    display: {
        engine: 'lcx', sellAmount: '10000000000000000000', sellDecimals: 18, expectedBuy: '45000000000000000', buyDecimals: 18, minBuy: '44000000000000000',
        unitPrice: 15.3, referencePrice: null, gapPct: null, gapWarn: false, priceImpact: { pct: 0.31, high: false, unmeasured: false },
        fees: { kind: 'ats', transfer: '0.5', commission: '0.1', total: '0.6', lpFeePct: null },
        unref: BUY_UNREF,
    },
    approval: { mode: 'none' }, notice: null, warnings: [],
})
const makeQuote = () => ({ state: 'ready', result: ready(), quoteId: 'lc_7', expiresAt: null, errorCode: null, lockReason: null, refresh: vi.fn(), invalidate: vi.fn() })
const ATS_QUOTED = { transferFee: 0.5, commissionFee: 0.1 }
const TX_OK = { ok: true, kind: 'tx', id: 'lc_7', hash: HASH, hashKind: 'userOp', submitted: true }

async function mount({ place = vi.fn(), unref, unrefAck, locale = 'en', quote = makeQuote(), side = 'buy', setup } = {}) {
    installChromeStub()
    const handlers = { onClose: vi.fn(), onExpired: vi.fn(), onPlaced: vi.fn(), onNew: vi.fn() }
    const extra = { engine: { ...lcxEngine, place }, atsQuoted: ATS_QUOTED, atsBlocked: false, atsOpCount: 1, atsTotal: null }
    if (unref !== undefined) extra.unref = unref
    if (unrefAck !== undefined) extra.unrefAck = unrefAck
    const app = createApp(StockOrderConfirm, { props: { quote, side, stock: stockEntry(HIMSC.chainId, HIMSC.address), paySymbol: 'USDC', locale, ...handlers, ...extra } })
    app.use(createTestPinia())
    app.use(createTestI18n(locale))
    const holder = captureInstance(app, 'StockOrderConfirm', (inst) => setup?.(inst.setupState))
    const html = clean(await render(app))
    return { html, holder, handlers, place, quote, s: () => holder.instance.setupState }
}

beforeEach(() => {
    setLcxStockRows([HIMSC], { usEquitiesOpen: true, now: NOW_MS, unref: { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 } })
})
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockOrderConfirm.vue -- referanssiz hisse: gri satir ve imza kapisi', () => {
    it('pozitif bekci: satir katalogda referanssiz', () => {
        expect(stockEntry(HIMSC.chainId, HIMSC.address)).toMatchObject({ referenced: false, symbol: 'HIMSC' })
    })

    it('unref yok: gri satir YOK, imza etkin, place argumaninda unrefAck anahtari YOK', async () => {
        const place = vi.fn().mockResolvedValue(TX_OK)
        const { html, s } = await mount({ place })
        expect(html).toContain('data-confirm-sign')
        expect(html).not.toContain('data-confirm-unref')
        expect(isDisabled(signTag(html))).toBe(false)
        await s().sign()
        expect(place).toHaveBeenCalledTimes(1)
        expect(Object.keys(place.mock.calls[0][0])).not.toContain('unrefAck')
    })

    it('unref + unrefAck false: gri satir "No reference price", imza KAPALI, sign() place CAGIRMAZ', async () => {
        const place = vi.fn().mockResolvedValue(TX_OK)
        const { html, s } = await mount({ place, unref: BUY_UNREF, unrefAck: false })
        expect(text(hook(html, 'data-confirm-unref'))).toBe('No reference price')
        expect(hook(html, 'data-confirm-unref')).toMatch(/^<p[^>]*class="text-xs text-slate-500 dark:text-zinc-400"/)
        expect(isDisabled(signTag(html))).toBe(true)
        await s().sign()
        expect(place).not.toHaveBeenCalled()
        expect(s().placed).toBeNull()
    })

    it('unref verilip unrefAck hic verilmezse (varsayilan false) imza KAPALI', async () => {
        const place = vi.fn().mockResolvedValue(TX_OK)
        const { html, s } = await mount({ place, unref: BUY_UNREF })
        expect(isDisabled(signTag(html))).toBe(true)
        await s().sign()
        expect(place).not.toHaveBeenCalled()
    })

    it('unref + unrefAck true: imza etkin, place BIR kez ve a.unrefAck === true (literal)', async () => {
        const place = vi.fn().mockResolvedValue(TX_OK)
        const { html, s, handlers } = await mount({ place, unref: BUY_UNREF, unrefAck: true })
        expect(text(hook(html, 'data-confirm-unref'))).toBe('No reference price')
        expect(isDisabled(signTag(html))).toBe(false)
        await s().sign()
        expect(place).toHaveBeenCalledTimes(1)
        const a = place.mock.calls[0][0]
        expect(a.unrefAck).toBe(true)
        expect(a.quote.quoteId).toBe('lc_7')
        expect(a.request).toEqual(REQUEST)
        expect(a.atsQuoted).toEqual(ATS_QUOTED)
        expect(handlers.onPlaced).toHaveBeenCalledTimes(1)
    })

    it('Turkce gri satir', async () => {
        const { html } = await mount({ unref: BUY_UNREF, unrefAck: false, locale: 'tr' })
        expect(text(hook(html, 'data-confirm-unref'))).toBe('Referans fiyat yok')
    })

    it('metin yalniz "No reference price": Chainlink / "Reference price" gecmez', async () => {
        const { html } = await mount({ unref: BUY_UNREF, unrefAck: false })
        expect(text(html)).not.toContain('Chainlink')
        expect(text(html)).not.toContain('Reference price')
    })
})

// F5: imza ekrani, kartin satim uyarilarini gri "No reference price" satirinin USTUNDE amber satir olarak gosterir (onay anahtari taraf bazlidir ve
// yenilemede kalir; imzadan once fiyatin piyasadan uzak oldugu son ekranda da gorunur). Anahtarlar kartla ayni: stockUnref.warn.price / noMarket.
describe('StockOrderConfirm.vue -- referanssiz hisse: satim uyarilari (amber satirlar)', () => {
    const sellQuote = () => {
        const quote = makeQuote()
        quote.result = { ...quote.result, request: { ...REQUEST, side: 'sell', inTokenAddress: HIMSC.address, outTokenAddress: BASE_USDC } }
        return quote
    }
    const withWarnings = (warnings) => ({ ...BUY_UNREF, side: 'sell', capUsd: 0, devBps: 1380, costBps: 1380, warnings })
    const mountSell = (opts) => mount({ side: 'sell', quote: sellQuote(), ...opts })

    it("uyarilar ['cost', 'band']: tek amber satir, fiyat uyarisi metni", async () => {
        const { html } = await mountSell({ unref: withWarnings(['cost', 'band']), unrefAck: true })
        expect(warnLines(html)).toEqual([en.stockUnref.warn.price])
        expect(html.match(/<p\b[^>]*data-confirm-unref-warn(?![-\w])[^>]*>/)[0]).toContain('class="text-xs text-amber-600 dark:text-amber-400"')
    })

    it("uyarilar ['no_market', 'band']: iki satir, sira fiyat sonra piyasa (kartla ayni)", async () => {
        const { html } = await mountSell({ unref: withWarnings(['no_market', 'band']), unrefAck: true })
        expect(warnLines(html)).toEqual([en.stockUnref.warn.price, en.stockUnref.warn.noMarket])
    })

    it("uyarilar ['no_market']: yalniz piyasa satiri; Turkce metinler", async () => {
        const only = await mountSell({ unref: withWarnings(['no_market']), unrefAck: true })
        expect(warnLines(only.html)).toEqual([en.stockUnref.warn.noMarket])
        const both = await mountSell({ unref: withWarnings(['band', 'no_market']), unrefAck: true, locale: 'tr' })
        expect(warnLines(both.html)).toEqual([tr.stockUnref.warn.price, tr.stockUnref.warn.noMarket])
    })

    it('amber satirlar gri "No reference price" satirinin USTUNDE; gri satir yerinde ve yalniz o', async () => {
        const { html } = await mountSell({ unref: withWarnings(['band', 'no_market']), unrefAck: true })
        const grey = html.search(/data-confirm-unref(?![-\w])/)
        const lastWarn = html.lastIndexOf('data-confirm-unref-warn')
        expect(grey).toBeGreaterThan(-1)
        expect(html.indexOf('data-confirm-unref-warn')).toBeGreaterThan(-1)
        expect(lastWarn).toBeLessThan(grey)
        expect(text(hook(html, 'data-confirm-unref'))).toBe('No reference price')
    })

    it('uyari yok ([] ya da dizi degil) ya da unref yok: amber satir YOK', async () => {
        for (const warnings of [[], undefined, null, 'band', ['bilinmeyen']]) {
            const { html } = await mountSell({ unref: withWarnings(warnings), unrefAck: true })
            expect(warnLines(html), JSON.stringify(warnings)).toEqual([])
            expect(html, JSON.stringify(warnings)).not.toContain('data-confirm-unref-warn')
            expect(html).toContain('data-confirm-unref')
        }
        const none = await mountSell({})
        expect(none.html).not.toContain('data-confirm-unref')
    })

    it('imza kurali DEGISMEZ: uyarilar varken de onay yoksa imza KAPALI ve sign() place CAGIRMAZ; onayla etkin ve unrefAck literal true', async () => {
        const place = vi.fn().mockResolvedValue(TX_OK)
        const off = await mountSell({ place, unref: withWarnings(['cost', 'band']), unrefAck: false })
        expect(warnLines(off.html)).toEqual([en.stockUnref.warn.price])
        expect(isDisabled(signTag(off.html))).toBe(true)
        await off.s().sign()
        expect(place).not.toHaveBeenCalled()
        const on = await mountSell({ place, unref: withWarnings(['cost', 'band']), unrefAck: true })
        expect(isDisabled(signTag(on.html))).toBe(false)
        await on.s().sign()
        expect(place).toHaveBeenCalledTimes(1)
        expect(place.mock.calls[0][0].unrefAck).toBe(true)
    })

    it('kaynak: amber satirlar unrefWarnKeys ile (kartla ayni anahtar eslemesi) kurulur; yeni metin anahtari yok', () => {
        const src = yorumsuz(readFileSync(resolve(HERE, 'StockOrderConfirm.vue'), 'utf8'))
        expect(src).toMatch(/unrefWarnKeys\(props\.unref\?\.warnings\)/)
        expect(src).toMatch(/data-confirm-unref-warn/)
        expect(src).not.toMatch(/stockUnref\.warn\./)
    })
})

describe('StockOrderConfirm.vue -- referanssiz hisse: UNREF_ACK katmani kapatmaz', () => {
    it('place UNREF_ACK donerse katman ACIK kalir: expired / close olayi yok, teklif yenilenmez, hata kodu gorunur', async () => {
        const place = vi.fn().mockResolvedValue({ ok: false, code: 'UNREF_ACK' })
        const { s, handlers, quote } = await mount({ place, unref: BUY_UNREF, unrefAck: true })
        await s().sign()
        expect(place).toHaveBeenCalledTimes(1)
        expect(s().errorCode).toBe('UNREF_ACK')
        expect(s().placed).toBeNull()
        expect(handlers.onExpired).not.toHaveBeenCalled()
        expect(handlers.onClose).not.toHaveBeenCalled()
        expect(quote.refresh).not.toHaveBeenCalled()
        expect(s().signing).toBe(false)
    })

    it('hata kodu okunur metinle: "Read and accept the notice first."', async () => {
        const { html } = await mount({ unref: BUY_UNREF, unrefAck: false, setup: (st) => { st.errorCode = 'UNREF_ACK' } })
        expect(text(hook(html, 'data-confirm-error')).replace(/&#39;/g, "'")).toContain('Read and accept the notice first.')
    })

    it('CLOSING_CODES DEGISMEZ: yedi kod, UNREF_* yok', () => {
        const src = yorumsuz(readFileSync(resolve(HERE, 'StockOrderConfirm.vue'), 'utf8'))
        expect(src).toContain("const CLOSING_CODES = new Set(['QUOTE_EXPIRED', 'QUOTE_NOT_FOUND', 'QUOTE_USED', 'ACCOUNT_CHANGED', 'PERMIT_DOMAIN_MISMATCH', 'APPROVAL_REQUIRED', 'STOCK_GATE'])")
        expect(src.match(/const CLOSING_CODES = new Set\([^)]*\)/)[0]).not.toContain('UNREF')
    })
})

describe('StockOrderConfirm.vue -- referanssiz hisse: kaynak taramasi', () => {
    const src = yorumsuz(readFileSync(resolve(HERE, 'StockOrderConfirm.vue'), 'utf8'))

    it('prop lar: unref { Object, null }, unrefAck { Boolean, false }; :ats-total tan sonra', () => {
        expect(src).toMatch(/unref:\s*\{\s*type:\s*Object,\s*default:\s*null\s*\}/)
        expect(src).toMatch(/unrefAck:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/)
        expect(src.indexOf('unref: {')).toBeGreaterThan(src.indexOf('atsTotal: {'))
    })

    it('canSign onay kosulunu tasir; place argumani yalniz props.unref iken unrefAck literal true', () => {
        expect(src).toMatch(/\(!props\.unref \|\| props\.unrefAck === true\) &&/)
        expect(src).toMatch(/\.\.\.\(props\.unref \? \{ unrefAck: props\.unrefAck === true \} : \{\}\)/)
    })

    it('gri satir kosullu ve kancali: <p v-if="props.unref" data-confirm-unref>', () => {
        expect(src).toMatch(/<p v-if="props\.unref" data-confirm-unref class="text-xs text-slate-500 dark:text-zinc-400">\{\{ t\('stockUnref\.badge'\) \}\}<\/p>/)
    })
})
