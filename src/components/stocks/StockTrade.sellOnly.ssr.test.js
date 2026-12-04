// StockTrade.vue (SSR) -- `sell_only` satir (referanssiz LCX satiri; sunucu modu `sell_only` ya da bozuk dayanak yuzunden alimi kapali)
// Al yuzeylerinde yoktur (Gorev 13; spec 5.2 "sell_only yuzeyleri"). Satir yalniz SATILIR.
//
// KOK NEDEN: ihracci uygun diye `sell_only` satir Al sekmesinde sunulursa kullanici alamayacagi tokenin teklifini ister, sunucu 422 doner
// ve ekran olu uca girer. Bu dosyanin kapattigi hata siniflari:
//  (1) sirketin tek satiri `sell_only` iken Al sekmesi cizilir (ihracci uygun oldugu icin buyOffered true kalir);
//  (2) giris uzlastirmasi `sell_only` satiri "ihraccisi uygun" diye alim satiri sayar ve uygun full kardese gecmez;
//  (3) ihracci secicisi `sell_only` ihraccisini secenek olarak sunar: Al'da hic, Sat'ta yalniz secili satir oldugunda sunulur;
//  (4) `sell_only` satir Al yonundeyken teklif istenir.
// Donanim StockTrade.eligibility.ssr.test.js ile ayni (useStockEligibility sahtesi + senaryo); LCX bayragi bu dosyada ACIK.
// Referanssiz satirlar setLcxStockRows(rows, { ...OPEN, unref: UNREF_CFG }) ile kurulur (`unref` yoksa satir atilir).
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

vi.mock('../../utils/featureFlags', async (importOriginal) => ({ ...(await importOriginal()), XSTOCKS_ENABLED: true, LCX_ENABLED: true }))

// Uygunluk senaryosu surulur; GERCEK useStockGate bu sahteyle calisir (kapi aynasi ayni kaynaktan beslenir, K29).
vi.mock('../../composables/useStockEligibility', async (importOriginal) =>
    (await import('../../test-utils/useStockEligibilityMock.js')).createUseStockEligibilityMock(await importOriginal()))

vi.mock('../../composables/useCowQuote', async () => {
    const { reactive } = await import('vue')
    const __quote = reactive({
        state: 'idle', result: null, quoteId: null, expiresAt: null, errorCode: null, errorInfo: null, lockReason: null,
        refresh: vi.fn(), invalidate: vi.fn(),
    })
    const __quoteCalls = []
    return { useCowQuote: (opts) => { __quoteCalls.push(opts); return __quote }, __quote, __quoteCalls }
})

vi.mock('../../composables/useStockEngineGates', async () => {
    const { reactive } = await import('vue')
    const __gates = reactive({
        ats: { atsFee: null, atsSymbol: 'ATS', loading: false, errorCode: null, feeRefundable: false, prepaid: null, decision: null, nextSteps: [], insufficient: false, totalAtsCost: null, opCount: 1, requiredAtsFor: () => null },
        atsQuoted: null, atsBlocked: false, atsBlock: null, extraBlock: null,
        acknowledged: false, priceImpactHigh: false, priceImpactUnmeasured: false,
        startOnboarding: vi.fn(),
    })
    return { useStockEngineGates: () => __gates, __gates }
})

vi.mock('../../composables/useTokenBalance', () => ({ useTokenBalance: async () => ({ balance: 1000, atoms: 1000n * 10n ** 18n, decimals: 18 }) }))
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
const agDegisimi = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../../utils/applyNetworkChange', () => ({ applyNetworkChange: (...a) => agDegisimi(...a) }))
vi.mock('../../utils/stocks/marketStatus', () => ({ fetchMarketStatus: async () => null }))

import { createApp, render, installChromeStub, createTestPinia, createTestI18n, captureInstance } from '../../test-utils/ssrRender.js'
import { resetEligibilityMock, ELIGIBILITY_ALL, ELIGIBILITY_LOADING } from '../../test-utils/useStockEligibilityMock.js'
import { __quote } from '../../composables/useCowQuote'
import { refOfRow } from '../../composables/useIssuerSwitch'
import { networkStore } from '../../store/network'
import { cryptoStore } from '../../store/crypto'
import { pageStore } from '../../store/pageStore'
import { ALL_CHAINS } from '../../data/chains'
import { companyRows } from '../../utils/stocks/stockCompanies'
import { setLcxStockRows, lcxStockRows, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import StockTrade from './StockTrade.vue'

const ADDR = '0xAbCdEf0000000000000000000000000000000001'

// Referanssiz satirlarin liste ayari (GET /lcx/stocks?v=2 `unreferenced`) ve yorumlayici bayraklari (Gorev 12'deki gibi).
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
const NOW_MS = 1_795_362_000_000
const OPEN = { usEquitiesOpen: true, now: NOW_MS }
const unrefRaw = (over) => ({
    chainId: 8453, address: `0x${'c3'.repeat(20)}`, symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'sell_only', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940, ...over,
})
const seed = (...raws) => {
    setLcxStockRows(raws, { ...OPEN, unref: UNREF_CFG })
    return lcxStockRows()
}

// Ihracci uygunlugu: coinbase / ondo da uygun (sahtenin varsayilan senaryolari yalniz bstocks / xstocks tasir).
const OK = ELIGIBILITY_ALL.verdicts.bstocks
const ELIGIBLE = Object.freeze({ ready: true, verdicts: Object.freeze({ bstocks: OK, xstocks: OK, coinbase: OK, ondo: OK }) })

const GME_B = companyRows('GME', { xstocksEnabled: true }).find((r) => r.issuer === 'bstocks') // BSC 56
const ONDO_GME = (over) => unrefRaw({
    chainId: 56, address: `0x${'d5'.repeat(20)}`, symbol: 'GMEON', name: 'GameStop (Ondo Tokenized Stock)', decimals: 18, issuer: 'ondo', underlying: 'GME', ...over,
})

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
const tabTag = (html, tab) => (html.match(new RegExp(`<button[^>]*data-trade-tab="${tab}"[^>]*>`)) ?? [''])[0]
const isDisabled = (tag) => / disabled(=|>| )/.test(tag.replace(/class="[^"]*"/, ''))
const tabsTag = (html) => (html.match(/<div[^>]*data-trade-tabs[^>]*>/) ?? [''])[0]
const issuerOptionsIn = (html) => [...html.matchAll(/data-issuer-option="(\w+)"/g)].map((m) => m[1])

function build(row, { side = null, setup } = {}) {
    installChromeStub({ active_account: { address: ADDR, type: 'imported', key: 'acc1' } })
    const app = createApp(StockTrade)
    app.use(createTestPinia())
    app.use(createTestI18n('en'))
    networkStore().currentNetwork = ALL_CHAINS.find((c) => c.chainId === row.chainId)
    cryptoStore().selected_token_ref = refOfRow(row)
    pageStore().currentPage = 'stock_trade'
    pageStore().tradeSide = side
    const holder = captureInstance(app, 'StockTrade', (inst) => { setup?.(inst.setupState) })
    return { app, holder }
}
async function mount(row, opts) {
    const { app, holder } = build(row, opts)
    const html = clean(await render(app))
    return { html, st: () => holder.instance.setupState }
}

beforeEach(() => {
    resetEligibilityMock(ELIGIBLE)
    agDegisimi.mockClear()
    Object.assign(__quote, { state: 'idle', result: null, quoteId: null, expiresAt: null, errorCode: null, errorInfo: null, lockReason: null })
    __quote.refresh.mockClear()
    __quote.invalidate.mockClear()
})
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockTrade sell_only ssr: sirketin tek satiri sell_only -> Al yok, Sat acik', () => {
    it('pozitif bekci: satir referanssiz + sell_only, ihraccisi (coinbase) uygun; bStocks GME gercek katalog satiri', () => {
        const [row] = seed(unrefRaw({}))
        expect(row).toMatchObject({ referenced: false, mode: 'sell_only', issuer: 'coinbase', source: 'lcx' })
        expect(ELIGIBLE.verdicts.coinbase.decision).toBe('OK')
        expect(GME_B?.chainId).toBe(56)
    })

    it("StockTrade: tek satiri sell_only sirket + eligibilityReady (side buy ile acildi) -> side sell'e iner, data-trade-tab=\"buy\" DOM'da yok, Sat etkin ve tam genislik", async () => {
        const [row] = seed(unrefRaw({}))
        const { html, st } = await mount(row, { side: 'buy' })
        expect(st().side).toBe('sell')
        expect(st().buyOffered).toBe(false)
        expect(st().showBuyTab).toBe(false)
        expect(html).not.toContain('data-trade-tab="buy"')
        const sat = tabTag(html, 'sell')
        expect(sat).not.toBe('')
        expect(isDisabled(sat)).toBe(false)
        expect(tabsTag(html)).toContain('grid-cols-1')
        expect(tabsTag(html)).not.toContain('grid-cols-2')
        // secili satir DEGISMEZ (kardes yok; Sat'ta hisse okunabilir kalir) ve cuzdan agi ayni
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(row))
        expect(agDegisimi).not.toHaveBeenCalled()
    })

    it("StockTrade: Sat'ta acilan sell_only satirda da Al sekmesi yok; Sat'tan Al'a basis (setSide) Sat'ta birakir", async () => {
        const [row] = seed(unrefRaw({}))
        const { html, st } = await mount(row, { side: 'sell' })
        expect(st().side).toBe('sell')
        expect(html).not.toContain('data-trade-tab="buy"')
        expect(isDisabled(tabTag(html, 'sell'))).toBe(false)
        st().setSide('buy')
        expect(st().side).toBe('sell')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(row))
    })

    it('kontrol: ayni satir referanssiz ama mode full ise Al sekmesi etkin cizilir ve side buy kalir (yalniz sell_only elenir)', async () => {
        const [row] = seed(unrefRaw({ mode: 'full' }))
        expect(row.mode).toBe('full')
        const { html, st } = await mount(row, { side: 'buy' })
        expect(st().side).toBe('buy')
        expect(isDisabled(tabTag(html, 'buy'))).toBe(false)
        expect(html.indexOf('data-trade-tab="buy"')).toBeLessThan(html.indexOf('data-trade-tab="sell"'))
        expect(tabsTag(html)).toContain('grid-cols-2')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(row))
    })

    it('yukleniyor: uzlastirma ready olunca calisir; o ana kadar Al AYNI YERDE pasif (mevcut yukleme davranisi korunur)', async () => {
        resetEligibilityMock(ELIGIBILITY_LOADING)
        const [row] = seed(unrefRaw({}))
        const { html, st } = await mount(row, { side: 'buy' })
        expect(st().side).toBe('buy')
        expect(isDisabled(tabTag(html, 'buy'))).toBe(true)
        expect(st().quoteEnabled).toBe(false)
    })
})

describe('StockTrade sell_only ssr: sell_only + uygun full kardes -> kardese gecis', () => {
    it("StockTrade: sell_only Ondo GME (BSC) + full bStocks kardesi -> reconcileBuyEntry selected_token_ref'i kardese cevirir; Al sekmesi etkin, aktif ag DEGISMEZ", async () => {
        const [row] = seed(ONDO_GME())
        expect(row.mode).toBe('sell_only')
        const { html, st } = await mount(row, { side: 'buy' })
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(GME_B))
        expect(cryptoStore().selected_token_id).toBe(GME_B.coingeckoId)
        expect(st().stock.issuer).toBe('bstocks')
        expect(st().side).toBe('buy')
        expect(isDisabled(tabTag(html, 'buy'))).toBe(false)
        expect(networkStore().currentNetwork.chainId).toBe(56)
        expect(agDegisimi).not.toHaveBeenCalled()
        expect(__quote.invalidate).toHaveBeenCalled() // teklif sifirlandi
        expect(st().amount).toBe('')
    })

    it("StockTrade: Sat'ta acilan sell_only satirdan Al'a basis (setSide) uygun full kardese gecer", async () => {
        const [row] = seed(ONDO_GME())
        const { st } = await mount(row, { side: 'sell' })
        expect(st().side).toBe('sell')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(row)) // Sat'ta uzlastirma YOK
        st().setSide('buy')
        expect(st().side).toBe('buy')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(GME_B))
        expect(agDegisimi).not.toHaveBeenCalled()
    })

    it('StockTrade: kardesin kendisi de sell_only ise ASLA secilmez -> side sell, secili satir degismez', async () => {
        const [row, kardes] = seed(ONDO_GME(), unrefRaw({ chainId: 56, address: `0x${'e6'.repeat(20)}`, symbol: 'GMER', issuer: 'robinhood', underlying: 'GME', decimals: 18 }))
        expect([row.mode, kardes.mode]).toEqual(['sell_only', 'sell_only'])
        resetEligibilityMock({ ready: true, verdicts: { robinhood: OK, ondo: OK } }) // bStocks / xStocks uygun degil: kardes yalniz robinhood
        const { html, st } = await mount(row, { side: 'buy' })
        expect(st().side).toBe('sell')
        expect(html).not.toContain('data-trade-tab="buy"')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(row))
    })
})

describe('StockTrade sell_only ssr: ihracci secicisi ve teklif', () => {
    // Final inceleme cli-catalog-engine-2 karari: Sat'ta da secili OLMAYAN sell_only satir secenek degildir (tutulmayan token sunulmaz);
    // secili satir sell_only ise (sahip Hisseler listesinden geldi) Sat'ta alinabilir kardesiyle birlikte listelenir.
    it("StockTrade: secili olmayan sell_only Ondo Al'da da Sat'ta da secenek degil (tek secenek -> secici DOM'da yok); secili satir sell_only Ondo iken Sat'ta ikisi de", async () => {
        const [ondo] = seed(ONDO_GME())
        const al = await mount(GME_B, { side: 'buy' })
        expect(al.st().side).toBe('buy')
        expect(al.st().issuerSwitch.options.map((o) => o.issuer)).toEqual(['bstocks'])
        expect(issuerOptionsIn(al.html)).toEqual([])
        expect(al.html).not.toContain('data-issuer-switch')
        const sat = await mount(GME_B, { side: 'sell' })
        expect(sat.st().side).toBe('sell')
        expect(sat.st().issuerSwitch.options.map((o) => o.issuer)).toEqual(['bstocks'])
        expect(issuerOptionsIn(sat.html)).toEqual([])
        expect(sat.html).not.toContain('data-issuer-switch')
        const satOndo = await mount(ondo, { side: 'sell' })
        expect(satOndo.st().side).toBe('sell')
        expect(cryptoStore().selected_token_ref).toEqual(refOfRow(ondo))
        expect(satOndo.st().issuerSwitch.options.map((o) => o.issuer)).toEqual(['bstocks', 'ondo'])
        expect(issuerOptionsIn(satOndo.html)).toEqual(['bstocks', 'ondo'])
        expect(satOndo.html).toContain('data-issuer-switch')
    })

    it('StockTrade: sell_only satir Al yonunde teklif istemez (yon sonradan Al olsa bile); Sat teklifi gider', async () => {
        const [row] = seed(unrefRaw({}))
        const { st } = await mount(row, { side: 'sell' })
        expect(st().side).toBe('sell')
        expect(st().quoteEnabled).toBe(true) // Sat: kapi kaynagi null (idle), teklif etkin
        st().side = 'buy'
        expect(st().quoteEnabled).toBe(false)
        st().side = 'sell'
        expect(st().quoteEnabled).toBe(true)
    })

    it("StockTrade: referanssiz full satir Al'da teklif ister (quoteEnabled yalniz sell_only icin kapanir)", async () => {
        const [row] = seed(unrefRaw({ mode: 'full' }))
        const { st } = await mount(row, { side: 'buy' })
        expect(st().side).toBe('buy')
        expect(st().quoteEnabled).toBe(true)
    })
})
