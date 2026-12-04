// StockTrade.vue -- REFERANSSIZ LCX hissesi (ozellik A, Gorev 18; spec 5.4): amber uyari + onay kutusu, teklif kartinda piyasa fiyati ve fark,
// baslik rozeti, tavan satiri ve onay katmani baglari. Donanim StockTrade.lcx.ssr.test.js ile ayni (gercek lcxEngine ciktisi + sahte kapilar);
// `__gates` sahtesi `unref` ve `unrefAck` ile genisler (kapi composable'i ayri testlenir: useStockEngineGates.unref.test.js).
// Mevcut dort SSR dosyasinin sahte kapilarinda `unref` YOKTUR: sablon `gates.unref` ile kosullu oldugu icin onlar DEGISMEDEN yesil kalir.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})
vi.mock('../../utils/featureFlags', async (importOriginal) => ({ ...(await importOriginal()), XSTOCKS_ENABLED: true, LCX_ENABLED: true }))
// Ilk alim kapisi aynasi: bu dosyanin konusu kapi degil. Ortak sahte kapiyi ACIK tutar.
vi.mock('../../composables/useStockGate', async (importOriginal) =>
    (await import('../../test-utils/useStockGateMock.js')).createUseStockGateMock(await importOriginal()))

// Teklif: durumu test doldurur (ag/zamanlayici yok).
vi.mock('../../composables/useCowQuote', async () => {
    const { reactive } = await import('vue')
    const __quote = reactive({
        state: 'idle', result: null, quoteId: null, expiresAt: null, errorCode: null, errorInfo: null, lockReason: null,
        refresh: vi.fn(), invalidate: vi.fn(),
    })
    const __quoteCalls = []
    return { useCowQuote: (opts) => { __quoteCalls.push(opts); return __quote }, __quote, __quoteCalls }
})

// Motor kapilari: composable AYRI testlenir; burada kontrollu govde (`unref` ve yazilabilir `unrefAck` dahil).
vi.mock('../../composables/useStockEngineGates', async () => {
    const { reactive } = await import('vue')
    const __gates = reactive({
        ats: { atsFee: null, atsSymbol: 'ATS', loading: false, feeRefundable: false, prepaid: null, decision: null, nextSteps: [], insufficient: false, totalAtsCost: null, opCount: 1, errorCode: null, lcxCode: null, requiredAtsFor: () => null },
        atsQuoted: null, atsBlocked: false, atsBlock: null, extraBlock: null,
        acknowledged: false, priceImpactHigh: false, priceImpactUnmeasured: false,
        unref: null, unrefAck: false,
        startOnboarding: vi.fn(),
    })
    return { useStockEngineGates: () => __gates, __gates }
})

vi.mock('../../composables/useTokenBalance', () => ({ useTokenBalance: async () => 1000 }))
vi.mock('../../utils/atsConfig', async (importOriginal) => {
    const actual = await importOriginal()
    const cfg = {
        paymaster: '0x1111111111111111111111111111111111111111',
        delegate: '0x2222222222222222222222222222222222222222',
        entryPoint: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
        token: { address: '0xAAA0000000000000000000000000000000000000', symbol: 'ATS', decimals: 18 },
    }
    return { ...actual, getAtsConfig: () => cfg }
})
vi.mock('../../composables/useAtsPurchase', () => ({ useAtsPurchase: () => ({ live: true, open: vi.fn(async () => true) }) }))
vi.mock('axios', () => ({ default: { post: async () => ({ status: 200, data: { tokens: [] } }) } }))
vi.mock('../../utils/applyNetworkChange', () => ({ applyNetworkChange: async () => true }))
vi.mock('../../utils/stocks/marketStatus', () => ({ fetchMarketStatus: async () => null }))

import { createApp, render, installChromeStub, createTestPinia, createTestI18n, captureInstance } from '../../test-utils/ssrRender.js'
import { yorumsuz, cagriGovdesi } from '../../test-utils/kaynakTarama.js'
import { __quote } from '../../composables/useCowQuote'
import { __gates } from '../../composables/useStockEngineGates'
import { resetGateMock } from '../../test-utils/useStockGateMock.js'
import { networkStore } from '../../store/network'
import { cryptoStore } from '../../store/crypto'
import { pageStore } from '../../store/pageStore'
import { ALL_CHAINS } from '../../data/chains'
import { setLcxStockRows, lcxStockRows, lcxUnrefConfig, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import { createLcxEngine } from '../../utils/stocks/engines/lcxEngine'
import en from '../../i18n/locales/en.json'
import tr from '../../i18n/locales/tr.json'
import StockTrade from './StockTrade.vue'

const HERE = dirname(fileURLToPath(import.meta.url))
const ADDR = '0xAbCdEf0000000000000000000000000000000001'
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

// Liste ayari (GET /lcx/stocks?v=2 `unreferenced`) ve yorumlayici bayraklari: tavan katalogdan 1000 $.
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
const NOW_MS = 1_795_362_000_000
const OPEN = { usEquitiesOpen: true, now: NOW_MS }
const unrefRaw = (over) => ({
    chainId: 8453, address: `0x${'c3'.repeat(20)}`, symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940, ...over,
})
// Referansli satir (Base TSLAC): referanssiz olmayan her sey bugunku gibi kalmali.
const TSLAC = {
    chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'TSLA', category: 'stocks', priceUsd: 388.61280861, priceSource: 'Chainlink Coinbase TSLA on Base',
    priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 252144.395038,
}
const HIMSC_ADDRESS = unrefRaw().address

// Arka planin pencereye verdigi `data.unref` gosterimi (alti alan). Alim: piyasa var, uyari yok. Satim: piyasa yok, uyari var.
const BUY_UNREF = { side: 'buy', capUsd: 1000, market: { usd: 15.34, updatedAt: 1_795_361_940 }, devBps: 15, costBps: 22, warnings: [] }
const SELL_UNREF = { side: 'sell', capUsd: 0, market: null, devBps: null, costBps: null, warnings: ['no_market'] }
// Satim: piyasa fiyati 16.00 $, fark 408 baz puan, fiyat ve maliyet uyarilari (sozlesme altininin sellWarn durumu).
const SELL_WARN_UNREF = { side: 'sell', capUsd: 0, market: { usd: 16, updatedAt: 1_795_361_940 }, devBps: 408, costBps: 408, warnings: ['band', 'cost'] }

const OK = Object.freeze({ decision: 'OK', reason: 'OK', ipCountry: null })
const ELIGIBLE = Object.freeze({ bstocks: OK, xstocks: OK, coinbase: OK, ondo: OK })

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
// SSR metni HTML-kacisli basar (apostrof &#39;); para bicimi ince bosluk uretebilir: iddialar kacissiz, normal bosluklu metinle yapilir.
const plain = (s) => text(s).replace(/&#39;/g, "'").replace(/[  ]/g, ' ')
const primaryTag = (html) => (html.match(/<button[^>]*data-trade-primary[^>]*>[\s\S]*?<\/button>/) ?? [''])[0]
const isDisabled = (tag) => / disabled(=|>| )/.test(tag.replace(/class="[^"]*"/, ''))
// Kanca tasiyan elemanin TAMAMI (kancadan sonra `-` / harf gelmez: `data-trade-unref` kendi onekli kardeslerini yakalamaz).
const hook = (html, name) => (html.match(new RegExp(`<(p|div|span)\\b[^>]*${name}(?![-\\w])[^>]*>[\\s\\S]*?<\\/\\1>`)) ?? [''])[0]
const hookText = (html, name) => plain(hook(html, name))
const payOrder = (html) => [...html.matchAll(/data-pay-token="([^"]+)"/g)].map((m) => m[1])
const posOf = (html, name) => html.search(new RegExp(`${name}(?![-\\w])`))
const count = (html, name) => (html.match(new RegExp(`${name}(?![-\\w])`, 'g')) ?? []).length

const refOf = (row) => ({ id: null, chainId: row.chainId, address: row.address, decimals: row.decimals, symbol: row.symbol })
const seed = (...raws) => {
    setLcxStockRows(raws, { ...OPEN, unref: UNREF_CFG })
    return lcxStockRows()
}

// Gercek lcxEngine.quote ile uretilen sonuc (ekran motorun ciktisini oldugu gibi tuketir). `unref` verilirse arka plan yanitina
// `data.unref` olarak girer ve sonuctaki `display.unref` motorun dogrulanmis kopyasidir; referanssiz teklifte LCX referansi yoktur (null).
async function lcxResult({ stock = HIMSC_ADDRESS, side = 'buy', payToken = BASE_USDC, amount = '2', unref, referenceUsd = null, symbol = 'HIMSC' } = {}) {
    const stub = installChromeStub({ active_account: { address: ADDR, type: 'imported', key: 'acc1' } })
    stub.setSendMessage(async ({ type }) => {
        if (type !== 'SWAP_QUOTE') return { error: 'beklenmeyen ' + type }
        return {
            success: true,
            data: {
                expectedOutput: '0.00513279', minimumReceived: '0.00510712', priceImpact: '0.02%', liquidityProviderFee: 'N/A', routerType: { name: 'lcx' },
                lcxQuote: {
                    kind: 'rwa', quoteId: 'q_abc123', chainId: 8453, expiresAt: Date.now() / 1000 + 120,
                    rwa: { issuer: 'coinbase', marketOpen: false, refDeviationBps: referenceUsd === null ? null : -26.66, referenceUsd, symbol, underlying: 'HIMS' },
                },
                ...(unref ? { unref } : {}),
            },
        }
    })
    const engine = createLcxEngine()
    const request = engine.buildQuoteMessage({ side, chainId: 8453, stockAddress: stock, payToken, amount })
    const result = await engine.quote(request)
    delete globalThis.chrome
    if (result.success !== true) throw new Error('lcx sonucu kurulamadi: ' + JSON.stringify(result))
    return result
}
const buyReady = async (over = {}) => ({ state: 'ready', result: await lcxResult({ unref: BUY_UNREF, ...over }), quoteId: 'lc_1' })

function build({ selected = HIMSC_ADDRESS, chainId = 8453, locale = 'en', amount = '', side = 'buy', state = {}, setup } = {}) {
    installChromeStub({ active_account: { address: ADDR, type: 'imported', key: 'acc1' } }, { eligibility: ELIGIBLE })
    const app = createApp(StockTrade)
    app.use(createTestPinia())
    app.use(createTestI18n(locale))
    networkStore().currentNetwork = ALL_CHAINS.find((c) => c.chainId === chainId)
    cryptoStore().selected_token_ref = refOf({ chainId, address: selected, decimals: 8, symbol: 'X' })
    pageStore().currentPage = 'stock_trade'
    Object.assign(__quote, state)
    const holder = captureInstance(app, 'StockTrade', (inst) => {
        if (side !== 'buy') inst.setupState.side = side
        if (amount) inst.setupState.amount = amount
        setup?.(inst.setupState)
    })
    return { app, holder }
}
async function mount(opts) {
    const { app, holder } = build(opts)
    const html = clean(await render(app))
    return { html, holder, st: () => holder.instance.setupState }
}

beforeEach(() => {
    seed(unrefRaw({}), unrefRaw({ address: `0x${'c4'.repeat(20)}`, symbol: 'ABCSO', underlying: 'ABC', mode: 'sell_only' }), TSLAC)
    resetGateMock()
    Object.assign(__quote, { state: 'idle', result: null, quoteId: null, expiresAt: null, errorCode: null, errorInfo: null, lockReason: null })
    Object.assign(__gates, { atsQuoted: null, atsBlocked: false, extraBlock: null, acknowledged: false, priceImpactHigh: false, priceImpactUnmeasured: false, unref: null, unrefAck: false })
    Object.assign(__gates.ats, { atsFee: null, loading: false, decision: null, insufficient: false, totalAtsCost: null, opCount: 1, errorCode: null, lcxCode: null })
    __quote.refresh.mockClear()
    __quote.invalidate.mockClear()
})
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockTrade.vue -- referanssiz hisse: amber uyari ve onay kutusu', () => {
    it('pozitif bekci: satir referanssiz, kaynak lcx, liste ayari tavani 1000', () => {
        expect(lcxStockRows().find((r) => r.address === HIMSC_ADDRESS)).toMatchObject({ referenced: false, mode: 'full', source: 'lcx' })
    })

    it('unref varken amber blok: baslik stockUnref.badge, govde stockUnref.body ({cap} = $1,000.00), onay etiketi stockUnref.ack', async () => {
        __gates.unref = BUY_UNREF
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(html).toContain('data-trade-unref')
        expect(hookText(html, 'data-trade-unref-title')).toBe('No reference price')
        expect(hookText(html, 'data-trade-unref-body')).toBe(en.stockUnref.body.replace('{cap}', '$1,000.00'))
        expect(hookText(html, 'data-trade-unref-body')).toContain('limits each purchase to $1,000.00.')
        expect(text(hook(html, 'data-trade-unref')).replace(/&#39;/g, "'")).toContain(en.stockUnref.ack)
        expect(html).toMatch(/<div[^>]*data-trade-unref[^>]*class="[^"]*border-amber-300\/50 bg-amber-50 dark:bg-amber-500\/10/)
    })

    it('Turkce: baslik, govde ({cap} = $1.000,00) ve etiket', async () => {
        __gates.unref = BUY_UNREF
        const { html } = await mount({ locale: 'tr', amount: '2', state: await buyReady() })
        expect(hookText(html, 'data-trade-unref-title')).toBe('Referans fiyat yok')
        expect(hookText(html, 'data-trade-unref-body')).toBe(tr.stockUnref.body.replace('{cap}', '$1.000,00'))
        expect(plain(hook(html, 'data-trade-unref'))).toContain(tr.stockUnref.ack)
    })

    // Satim govdesi (F5): satimda alim tavani cumlesi YOK (sell_only satirda Al sekmesi bile gizli); metin tek, sayi ve yer tutucu tasimaz.
    it('satim: govde stockUnref.bodySell, tavan cumlesi ve bicimli tavan ($1,000.00) YOK; katalogda tavan bilinse ve teklif capUsd tasisa da', async () => {
        expect(lcxUnrefConfig()?.capUsd).toBe(1000)
        for (const unref of [SELL_UNREF, { ...SELL_UNREF, capUsd: 1000 }]) {
            __gates.unref = unref
            const { html } = await mount({ side: 'sell', amount: '0.001', state: await buyReady({ side: 'sell', amount: '0.001', unref }) })
            const body = hookText(html, 'data-trade-unref-body')
            expect(body).toBe(en.stockUnref.bodySell)
            expect(body).not.toContain('$1,000.00')
            expect(body).not.toContain('purchase')
            expect(text(html)).not.toContain('$1,000.00')
        }
    })

    it('satim, Turkce: govde tr bodySell; onay etiketi ve baslik ayni', async () => {
        __gates.unref = SELL_UNREF
        const { html } = await mount({ locale: 'tr', side: 'sell', amount: '0.001', state: await buyReady({ side: 'sell', amount: '0.001', unref: SELL_UNREF }) })
        expect(hookText(html, 'data-trade-unref-body')).toBe(tr.stockUnref.bodySell)
        expect(hookText(html, 'data-trade-unref-body')).not.toContain('1.000,00')
        expect(hookText(html, 'data-trade-unref-title')).toBe('Referans fiyat yok')
        expect(plain(hook(html, 'data-trade-unref'))).toContain(tr.stockUnref.ack)
    })

    it('alim: govde tavanli metin (stockUnref.body, {cap} = $1,000.00) ve bodySell DEGIL', async () => {
        __gates.unref = BUY_UNREF
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(hookText(html, 'data-trade-unref-body')).toBe(en.stockUnref.body.replace('{cap}', '$1,000.00'))
        expect(hookText(html, 'data-trade-unref-body')).not.toBe(en.stockUnref.bodySell)
    })

    // U2: tavan sayisi bilinmiyorsa (katalogda liste ayari yok ve teklifin capUsd'si 0) tavan cumlesi bos sayiyla yazilmaz; satim metni gosterilir.
    it('alim, tavan bilinmiyor (liste ayari yok, teklif capUsd 0): govde bodySell; bos sayili tavan cumlesi YOK', async () => {
        setLcxStockRows([TSLAC], OPEN)
        expect(lcxUnrefConfig()).toBeNull()
        __gates.unref = { ...BUY_UNREF, capUsd: 0 }
        const { html } = await mount({ selected: TSLAC.address, amount: '2', state: await buyReady({ stock: TSLAC.address, referenceUsd: 388.61, symbol: 'TSLAC' }) })
        const body = hookText(html, 'data-trade-unref-body')
        expect(body).toBe(en.stockUnref.bodySell)
        expect(body).not.toContain('limits each purchase')
        expect(body).not.toMatch(/\bto \./)
    })

    it('onay kutusu: type="checkbox", unrefAck false iken isaretsiz, true iken isaretli; ikisinde de blok gorunur', async () => {
        __gates.unref = BUY_UNREF
        const state = await buyReady()
        const box = (html) => (html.match(/<input[^>]*data-trade-unref-ack[^>]*>/) ?? [''])[0]
        __gates.unrefAck = false
        const off = await mount({ amount: '2', state })
        expect(box(off.html)).toContain('type="checkbox"')
        expect(box(off.html)).not.toMatch(/ checked(=|>| )/)
        __gates.unrefAck = true
        const on = await mount({ amount: '2', state })
        expect(on.html).toContain('data-trade-unref')
        expect(box(on.html)).toMatch(/ checked(=|>| )/)
    })

    it('unref yok (referansli teklif ya da null): blok YOK', async () => {
        const { html } = await mount({ amount: '2', state: await buyReady({ stock: TSLAC.address, unref: undefined, referenceUsd: 388.61, symbol: 'TSLAC' }), selected: TSLAC.address })
        expect(html).not.toContain('data-trade-unref')
        expect(text(html)).not.toContain('No reference price')
    })

    it('{cap} kaynagi: katalog ayari (1000) teklifin capUsd degerinden ONCE; ayar yoksa teklifin capUsd > 0 degeri', async () => {
        __gates.unref = { ...BUY_UNREF, capUsd: 500 }
        const catalog = await mount({ amount: '2', state: await buyReady() })
        expect(hookText(catalog.html, 'data-trade-unref-body')).toContain('limits each purchase to $1,000.00.')
        // Liste ayari olmayan katalog (yalniz referansli satir): gosterim tavani teklifin kendi capUsd'sinden gelir.
        setLcxStockRows([TSLAC], OPEN)
        const quoteCap = await mount({ selected: TSLAC.address, amount: '2', state: await buyReady({ stock: TSLAC.address, referenceUsd: 388.61, symbol: 'TSLAC' }) })
        expect(hookText(quoteCap.html, 'data-trade-unref-body')).toContain('limits each purchase to $500.00.')
    })

    it('sira: ATS karti, sonra referanssiz amber blok, sonra fiyat etkisi blogu', async () => {
        __gates.unref = BUY_UNREF
        __gates.priceImpactHigh = true
        const { html } = await mount({ amount: '2', state: await buyReady() })
        const ats = html.indexOf('data-stock-ats-card')
        const unref = posOf(html, 'data-trade-unref')
        const impact = html.indexOf('data-trade-impact')
        expect(ats).toBeGreaterThan(-1)
        expect(unref).toBeGreaterThan(ats)
        expect(impact).toBeGreaterThan(unref)
    })

    it('extraBlock "unref-ack": dugme "Tick the box to continue" ve KAPALI; blok kalkinca bu metin yok', async () => {
        __gates.unref = BUY_UNREF
        __gates.extraBlock = 'unref-ack'
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(text(primaryTag(html))).toBe('Tick the box to continue')
        expect(isDisabled(primaryTag(html))).toBe(true)
        const tr_ = await mount({ locale: 'tr', amount: '2', state: await buyReady() })
        expect(text(primaryTag(tr_.html))).toBe('Devam için kutuyu işaretleyin')
    })

    it('onay verildi (extraBlock null, unrefAck true): dugme "Tick the box" DEGIL, etkin "Buy"; amber blok ve kutu durur', async () => {
        __gates.unref = BUY_UNREF
        __gates.unrefAck = true
        __gates.extraBlock = null
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(text(primaryTag(html))).not.toBe('Tick the box to continue')
        expect(text(primaryTag(html))).toBe('Buy')
        expect(isDisabled(primaryTag(html))).toBe(false)
        expect(html).toContain('data-trade-unref')
    })
})

describe('StockTrade.vue -- referanssiz hisse: teklif karti', () => {
    it('piyasa fiyati (CoinGecko) ve fark satirlari; "Reference price" satiri ve fark uyarisi (data-trade-gap-warn) YOK', async () => {
        __gates.unref = BUY_UNREF
        const ready = await buyReady()
        // Kontrol: ayni teklif referanssiz isaretsiz iken fark uyarisi cikar (asagidaki iddia bu yuzden anlamli).
        ready.result = { ...ready.result, display: { ...ready.result.display, gapPct: 3.2, gapWarn: true } }
        __gates.unref = null
        expect((await mount({ amount: '2', state: ready })).html).toContain('data-trade-gap-warn')
        __gates.unref = BUY_UNREF
        const { html } = await mount({ amount: '2', state: ready })
        expect(hookText(html, 'data-trade-market-price')).toBe('Market price (CoinGecko) $15.34')
        expect(hookText(html, 'data-trade-market-gap')).toBe('Difference from market price: +0.15%')
        expect(text(html)).not.toContain('Reference price')
        expect(html).not.toContain('data-trade-gap-warn')
    })

    it('piyasa yok (market null): iki satirda da "-"', async () => {
        __gates.unref = { ...BUY_UNREF, market: null, devBps: null }
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(hookText(html, 'data-trade-market-price')).toBe('Market price (CoinGecko) -')
        expect(hookText(html, 'data-trade-market-gap')).toBe('Difference from market price: -')
    })

    it('referansli LCX teklifinde "Reference price" aynen, piyasa satirlari YOK', async () => {
        const { html } = await mount({ selected: TSLAC.address, amount: '2', state: await buyReady({ stock: TSLAC.address, unref: undefined, referenceUsd: 388.61, symbol: 'TSLAC' }) })
        expect(text(html)).toMatch(/Unit price \$[\d.,]+ Reference price \$388\.61/)
        expect(html).not.toContain('data-trade-market-price')
        expect(html).not.toContain('data-trade-market-gap')
    })

    it("uyarilar ['band', 'cost', 'no_market']: iki amber satir (fiyat + piyasa); onay verildikten sonra da cikar", async () => {
        const state = await buyReady({ side: 'sell', amount: '0.001', unref: { ...SELL_UNREF, warnings: ['band', 'cost', 'no_market'] } })
        __gates.unref = { ...SELL_UNREF, warnings: ['band', 'cost', 'no_market'] }
        for (const ack of [false, true]) {
            __gates.unrefAck = ack
            const { html } = await mount({ side: 'sell', amount: '0.001', state })
            expect(count(html, 'data-trade-unref-warn'), `unrefAck ${ack}`).toBe(2)
            const lines = [...html.matchAll(/<p[^>]*data-trade-unref-warn[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]))
            expect(lines).toEqual([en.stockUnref.warn.price, en.stockUnref.warn.noMarket])
            // Bildirim blogu GERCEKTEN var: `data-trade-unref` kendi onekli kardeslerini (`-warn`, `-title`) saymaz, onay kutusu ayrica sayilir.
            expect(count(html, 'data-trade-unref'), `unrefAck ${ack} bildirim blogu`).toBe(1)
            expect(hook(html, 'data-trade-unref'), `unrefAck ${ack} bildirim blogu`).not.toBe('')
            expect(count(html, 'data-trade-unref-ack'), `unrefAck ${ack} onay kutusu`).toBe(1)
        }
    })

    it('uyari yoksa uyari satiri yok', async () => {
        __gates.unref = BUY_UNREF
        const { html } = await mount({ amount: '2', state: await buyReady() })
        expect(html).not.toContain('data-trade-unref-warn')
    })

    // Fark satirinin isareti uygulamanin mevcut kuralidir: pozitif sayi fiyatin kullanici icin piyasa fiyatindan KOTU oldugunu gosterir,
    // alimda da satimda (tipki mevcut "Difference from reference" satiri gibi). Satimda 16.00 $ piyasaya karsi %4.08 eksik fiyat "+4.08%" yazilir.
    it('satim: piyasa fiyati var, devBps 408 -> "Difference from market price: +4.08%"', async () => {
        __gates.unref = SELL_WARN_UNREF
        const { html } = await mount({ side: 'sell', amount: '0.001', state: await buyReady({ side: 'sell', amount: '0.001', unref: SELL_WARN_UNREF }) })
        expect(hookText(html, 'data-trade-market-price')).toBe('Market price (CoinGecko) $16.00')
        expect(hookText(html, 'data-trade-market-gap')).toBe('Difference from market price: +4.08%')
        // band ve cost tek fiyat uyarisina iner.
        expect(count(html, 'data-trade-unref-warn')).toBe(1)
        expect(plain(hook(html, 'data-trade-unref-warn'))).toBe(en.stockUnref.warn.price)
    })

    it('satim: piyasa yok -> iki satir "-" ve piyasa uyarisi', async () => {
        __gates.unref = SELL_UNREF
        const { html } = await mount({ side: 'sell', amount: '0.001', state: await buyReady({ side: 'sell', amount: '0.001', unref: SELL_UNREF }) })
        expect(hookText(html, 'data-trade-market-price')).toBe('Market price (CoinGecko) -')
        expect(plain(hook(html, 'data-trade-unref-warn'))).toBe(en.stockUnref.warn.noMarket)
    })
})

describe('StockTrade.vue -- referanssiz hisse: baslik rozeti', () => {
    it('tam referanssiz satir: data-stock-unref-badge="badge" ve "No reference price"', async () => {
        const { html } = await mount({})
        const tag = (html.match(/<span[^>]*data-stock-unref-badge[^>]*>[\s\S]*?<\/span>/) ?? [''])[0]
        expect(tag).toContain('data-stock-unref-badge="badge"')
        expect(text(tag)).toBe('No reference price')
        expect(tag).toMatch(/amber/)
        expect(tag).not.toMatch(/gradient|shadow|blur/)
    })

    it('sell_only satir: data-stock-unref-badge="sellOnly" ve "Sell only"', async () => {
        const { html } = await mount({ selected: `0x${'c4'.repeat(20)}`, side: 'sell' })
        const tag = (html.match(/<span[^>]*data-stock-unref-badge[^>]*>[\s\S]*?<\/span>/) ?? [''])[0]
        expect(tag).toContain('data-stock-unref-badge="sellOnly"')
        expect(text(tag)).toBe('Sell only')
    })

    it('referansli satir: rozet YOK', async () => {
        const { html } = await mount({ selected: TSLAC.address })
        expect(html).not.toContain('data-stock-unref-badge')
    })
})

describe('StockTrade.vue -- referanssiz hisse: tavan satiri ve odeme tokenleri', () => {
    it('UNREF_CAP + errorInfo.max: hata metni ve "Up to 999.9999 USDC can be traded."', async () => {
        const { html } = await mount({ amount: '1500', state: { state: 'error', errorCode: 'UNREF_CAP', errorInfo: { max: '999.9999 USDC' } } })
        expect(plain(html)).toContain(en.stockTrade.error.UNREF_CAP)
        expect(text(hook(html, 'data-trade-liquidity-max'))).toBe('Up to 999.9999 USDC can be traded.')
    })

    it('UNREF_CAP, max yok: yalniz hata metni, ikinci satir YOK', async () => {
        const { html } = await mount({ amount: '1500', state: { state: 'error', errorCode: 'UNREF_CAP', errorInfo: null } })
        expect(plain(html)).toContain(en.stockTrade.error.UNREF_CAP)
        expect(html).not.toContain('data-trade-liquidity-max')
    })

    it('INSUFFICIENT_LIQUIDITY satiri bugunku gibi; baska kodda max olsa bile satir yok', async () => {
        const liquid = await mount({ amount: '1', state: { state: 'error', errorCode: 'INSUFFICIENT_LIQUIDITY', errorInfo: { max: '0.25 HIMSC' } } })
        expect(text(hook(liquid.html, 'data-trade-liquidity-max'))).toBe('Up to 0.25 HIMSC can be traded.')
        const other = await mount({ amount: '1', state: { state: 'error', errorCode: 'UNREF_COST', errorInfo: { max: '0.25 HIMSC' } } })
        expect(other.html).not.toContain('data-trade-liquidity-max')
    })

    it('referanssiz satir + gercek lcxEngine: odeme tokenlerinde native YOK (yalniz USDC, USDT)', async () => {
        const { html, st } = await mount({})
        expect(st().engine.id).toBe('lcx')
        expect(payOrder(html)).toEqual(['USDC', 'USDT'])
        expect(st().payTokens.some((p) => p.native === true)).toBe(false)
    })

    it('referansli LCX satirinda native odeme secenegi AYNEN (USDC, USDT, ETH)', async () => {
        const { html } = await mount({ selected: TSLAC.address })
        expect(payOrder(html)).toEqual(['USDC', 'USDT', 'ETH'])
    })
})

describe('StockTrade.vue -- referanssiz hisse: onay katmani baglari', () => {
    const atsOk = () => { __gates.atsQuoted = { transferFee: 0.4, commissionFee: 0.1 } }

    it('katman: unref + unrefAck false -> gri satir, imza dugmesi KAPALI', async () => {
        atsOk()
        __gates.unref = BUY_UNREF
        __gates.unrefAck = false
        const { html } = await mount({ amount: '2', state: await buyReady(), setup: (s) => { s.confirmOpen = true } })
        expect(html).toContain('data-order-confirm')
        expect(plain(hook(html, 'data-confirm-unref'))).toBe('No reference price')
        expect(isDisabled((html.match(/<button[^>]*data-confirm-sign[^>]*>/) ?? [''])[0])).toBe(true)
    })

    it('katman: unref + unrefAck true -> imza dugmesi ETKIN', async () => {
        atsOk()
        __gates.unref = BUY_UNREF
        __gates.unrefAck = true
        const { html } = await mount({ amount: '2', state: await buyReady(), setup: (s) => { s.confirmOpen = true } })
        expect(html).toContain('data-confirm-unref')
        expect(isDisabled((html.match(/<button[^>]*data-confirm-sign[^>]*>/) ?? [''])[0])).toBe(false)
    })

    it('katman: unref yok -> gri satir YOK, imza dugmesi etkin (bugunku davranis)', async () => {
        atsOk()
        const { html } = await mount({ selected: TSLAC.address, amount: '2', state: await buyReady({ stock: TSLAC.address, unref: undefined, referenceUsd: 388.61, symbol: 'TSLAC' }), setup: (s) => { s.confirmOpen = true } })
        expect(html).toContain('data-order-confirm')
        expect(html).not.toContain('data-confirm-unref')
        expect(isDisabled((html.match(/<button[^>]*data-confirm-sign[^>]*>/) ?? [''])[0])).toBe(false)
    })
})

describe('StockTrade.vue -- referanssiz hisse: kaynak taramasi', () => {
    const src = yorumsuz(readFileSync(resolve(HERE, 'StockTrade.vue'), 'utf8'))

    it('odeme tokenleri satirla sorulur: payTokens(stock.value.chainId, stock.value)', () => {
        expect(src).toContain('engine.value.payTokens(stock.value.chainId, stock.value)')
    })

    it("dugme metni haritasinda 'unref-ack' var; liquidityMax UNREF_CAP'i de kabul eder", () => {
        expect(src).toContain("'unref-ack'")
        expect(src).toMatch(/r === 'unref-ack'\) return t\('stockTrade\.btn\.confirmUnref'\)/)
        expect(src).toMatch(/errorCode === 'INSUFFICIENT_LIQUIDITY' \|\| quote\.errorCode === 'UNREF_CAP'/)
    })

    it('onay durumu kapidan (gates.unrefAck, dogrudan v-model); ekranda ikinci bir onay ref i YOK', () => {
        expect(src).toMatch(/v-model="gates\.unrefAck"/)
        expect(src).not.toMatch(/(?:const|let)\s+\w*[Uu]nref\w*\s*=\s*ref\(/)
    })

    it('katmana yalniz gates.unref ve gates.unrefAck gecer (:ats-total tan sonra)', () => {
        expect(src).toMatch(/<StockOrderConfirm[\s\S]*?:ats-total="gates\.ats\.totalAtsCost"\s+:unref="gates\.unref"\s+:unref-ack="gates\.unrefAck"/)
    })

    // Liste ayari (`lcxUnrefConfig()`) reaktif DEGIL: hesaplanan once `gates.unref`i (reaktif, her teklifle degisir) okumazsa ayar doluyken
    // `??` kisa devresi onu hic izlemez ve onbellekten eski tavan metni gelir. Okuma sirasi kaynak kilidiyle sabitlenir (SSR'da hesaplananlar
    // onbelleklenmez, davranis testi bunu gormez).
    it('tavan metni hesaplananinda gates.unref liste ayarindan (lcxUnrefConfig) ONCE okunur', () => {
        const body = cagriGovdesi(src, /const unrefCapText = computed\(/)
        expect(body).not.toBeNull()
        const unrefAt = body.indexOf('gates.unref')
        const configAt = body.indexOf('lcxUnrefConfig()')
        expect(unrefAt).toBeGreaterThan(-1)
        expect(configAt).toBeGreaterThan(-1)
        expect(unrefAt).toBeLessThan(configAt)
    })

    it('motor kimligi ve kaynak dize sabiti YOK: .source === ve issuer === aranmaz', () => {
        expect(src).not.toMatch(/\.source\s*[!=]==?/)
        expect(src).not.toMatch(/issuer\s*[!=]==?/)
        expect(src).not.toMatch(/engine\.value\??\.id\b/)
    })

    it('amber blok fiyat etkisi blogundan ONCE, ATS kartindan SONRA; fiyat etkisi v-if / v-else-if zinciri bozulmaz', () => {
        const ats = src.indexOf('<StockAtsFeeCard')
        const unref = src.search(/data-trade-unref(?![-\w])/) // `-warn` onekli kancalar teklif kartinda, ATS kartindan once gelir
        const impact = src.indexOf('v-if="gates.priceImpactHigh"')
        const unmeasured = src.indexOf('v-else-if="gates.priceImpactUnmeasured"')
        expect(ats).toBeGreaterThan(-1)
        expect(unref).toBeGreaterThan(ats)
        expect(impact).toBeGreaterThan(unref)
        expect(src).toMatch(/<div v-if="gates\.unref" data-trade-unref\b/)
        // Zincirin iki ucu (v-if ... v-else-if) arasinda baska kosullu dugum yok: ikisi bitisik.
        expect(src.slice(impact, unmeasured).match(/\bv-(?:if|else-if|else)\b/g)).toHaveLength(1)
    })
})
