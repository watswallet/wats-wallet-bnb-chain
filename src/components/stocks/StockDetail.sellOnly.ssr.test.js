// StockDetail.vue (SSR) -- `sell_only` satir (referanssiz LCX satiri; alimi kapali): detay ekraninda Al dugmesi YOK, Sat tutulurken etkin;
// fiyat kaynagi etiketi CoinGecko, yalniz gosterilen bir fiyat varken (Gorev 13; spec 5.2 "sell_only yuzeyleri" ve "Fiyat etiketi"; final inceleme
// cli-ui-i18n-4). StockDetail.vue ve Home.vue kodu DEGISMEZ:
// davranis `canOfferBuy` (offerable.js) ve `priceModel` / `headerModel` (stockDetailModel.js) uzerinden gelir.
//
// KOK NEDEN: ihracci uygun diye `sell_only` satirin Al dugmesi etkin cizilirse kullanici alamayacagi tokenin ekranina yonlenir; fiyat satirinda
// "Chainlink (LCX)" yazarsa yanlis bir referans kaynagi iddia edilir (referanssiz satirin gorunen fiyati CoinGecko piyasa fiyatidir);
// dayanagi olmayan satirda `header.ticker` null olursa `ticker.slice(0, 1)` ekrani cokertirdi.
// Donanim StockDetail.eligibility.ssr.test.js ile ayni (useStockEligibility sahtesi + senaryo); LCX bayragi bu dosyada ACIK.
// Referanssiz satirlar setLcxStockRows(rows, { ...OPEN, unref: UNREF_CFG }) ile kurulur (`unref` yoksa satir atilir).
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

vi.mock('../../utils/featureFlags', async (importOriginal) => ({ ...(await importOriginal()), XSTOCKS_ENABLED: true, LCX_ENABLED: true }))

vi.mock('../../composables/useStockEligibility', async (importOriginal) =>
    (await import('../../test-utils/useStockEligibilityMock.js')).createUseStockEligibilityMock(await importOriginal()))

const axiosMock = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('axios', () => ({ default: { post: (...a) => axiosMock.post(...a) } }))

const balMock = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../../utils/stocksTab', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, loadGroupBalances: (...a) => balMock.fn(...a) }
})

vi.mock('../../utils/stocks/marketStatus', () => ({ fetchMarketStatus: async () => null }))

vi.mock('../CryptoChart.vue', async () => {
    const { h } = await import('vue')
    return { default: { name: 'CryptoChart', props: ['id', 'days', 'divisor'], setup: () => () => h('div', { 'data-chart': '' }) } }
})

import { createApp, render, installChromeStub, createTestPinia, createTestI18n } from '../../test-utils/ssrRender.js'
import { resetEligibilityMock, ELIGIBILITY_ALL } from '../../test-utils/useStockEligibilityMock.js'
import { cryptoStore } from '../../store/crypto'
import { pageStore } from '../../store/pageStore'
import { networkStore } from '../../store/network'
import { stockKey, setLcxStockRows, lcxStockRows, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import { ALL_CHAINS } from '../../data/chains'
import en from '../../i18n/locales/en.json'
import StockDetail from './StockDetail.vue'

const OWNER = '0xAbCdEf0000000000000000000000000000000001'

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

const BIR = 10n ** 8n
const tutulan = (...satirlar) => Object.fromEntries(satirlar.map((row) => [
    stockKey(row.chainId, row.address),
    { status: 'ok', balance: 3n * BIR, multiplier: null },
]))
const hepsiSifir = (...satirlar) => Object.fromEntries(satirlar.map((row) => [
    stockKey(row.chainId, row.address),
    { status: 'ok', balance: 0n, multiplier: null },
]))

beforeEach(() => { resetEligibilityMock(ELIGIBLE) })
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

function setup({ row, balances = {} }) {
    installChromeStub({ active_account: { address: OWNER, key: 'acc1' } })
    axiosMock.post = vi.fn(async () => ({ status: 200, data: { tokens: [] } }))
    balMock.fn = vi.fn(async () => balances)
    const app = createApp(StockDetail)
    app.use(createTestPinia())
    app.use(createTestI18n('en'))
    networkStore().currentNetwork = ALL_CHAINS.find((c) => c.chainId === row.chainId)
    cryptoStore().selected_token_ref = { id: row.coingeckoId, chainId: row.chainId, address: row.address, decimals: row.decimals, symbol: row.symbol }
    pageStore().currentPage = 'token'
    return app
}
const mount = async (opts) => (await render(setup(opts))).replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().replace(/&#39;/g, "'")
const tag = (html, attr) => (html.match(new RegExp(`<button[^>]*${attr}[^>]*>`)) ?? [''])[0]
const bar = (html) => html.slice(html.indexOf('data-stock-bar'))
const barButtons = (html) => (bar(html).match(/<button/g) ?? []).length
const sourceText = (html) => text((html.match(/<p[^>]*data-stock-source[^>]*>[\s\S]*?<\/p>/) ?? [''])[0])

describe('StockDetail sell_only ssr: Al dugmesi yok, Sat tutulurken etkin', () => {
    it('pozitif bekci: satir referanssiz + sell_only, ihraccisi (coinbase) uygun', () => {
        const [row] = seed(unrefRaw({}))
        expect(row).toMatchObject({ referenced: false, mode: 'sell_only', issuer: 'coinbase', source: 'lcx' })
        expect(ELIGIBLE.verdicts.coinbase.decision).toBe('OK')
    })

    it('StockDetail: yalniz sell_only satir TUTULUYOR -> data-stock-buy YOK, data-stock-sell etkin ve tam genislik (class flex-1, tek dugme)', async () => {
        const [row] = seed(unrefRaw({}))
        const html = await mount({ row, balances: tutulan(row) })
        expect(html).toContain('data-stock-bar')
        expect(html).not.toContain('data-stock-buy')
        const sat = tag(html, 'data-stock-sell')
        expect(sat).not.toBe('')
        expect(sat).not.toContain('disabled')
        expect(sat).toMatch(/class="[^"]*\bflex-1\b/)
        expect(barButtons(html)).toBe(1)
        expect(html).not.toContain('data-stock-empty-detail')
    })

    it('StockDetail: yalniz sell_only satir tutulmuyor (bakiye 0 okundu) -> Al yok, tarafsiz bos not gorunur (stockGate.empty.detail)', async () => {
        const [row] = seed(unrefRaw({}))
        const html = await mount({ row, balances: hepsiSifir(row) })
        expect(html).not.toContain('data-stock-buy')
        expect(html).toContain('data-stock-empty-detail')
        expect(text(html)).toContain(en.stockGate.empty.detail)
        expect(barButtons(html)).toBe(0)
    })

    it('kontrol: ayni satir referanssiz ama mode full ise Al etkin, Sat yaninda (yalniz sell_only elenir)', async () => {
        const [row] = seed(unrefRaw({ mode: 'full' }))
        expect(row.mode).toBe('full')
        const html = await mount({ row, balances: tutulan(row) })
        expect(tag(html, 'data-stock-buy')).not.toBe('')
        expect(tag(html, 'data-stock-buy')).not.toContain('disabled')
        expect(tag(html, 'data-stock-sell')).not.toContain('disabled')
        expect(barButtons(html)).toBe(2)
    })

    it('StockDetail: sell_only satir + ayni zincirde uygun full kardes (Ondo) -> Al kardes sayesinde gorunur (sell_only satir Al saymaz, kardes sayar)', async () => {
        const [row, kardes] = seed(
            unrefRaw({}),
            unrefRaw({ issuer: 'ondo', symbol: 'HIMSON', address: `0x${'c4'.repeat(20)}`, mode: 'full' }),
        )
        expect([row.mode, kardes.mode]).toEqual(['sell_only', 'full'])
        const html = await mount({ row, balances: tutulan(row) })
        expect(tag(html, 'data-stock-buy')).not.toBe('')
        expect(tag(html, 'data-stock-buy')).not.toContain('disabled')
        expect(barButtons(html)).toBe(2)
    })

    it('StockDetail: sell_only satir + kardesin ihraccisi uygun DEGIL -> Al yok (yalniz sell_only satirin ihraccisinin uygunlugu Al acmaz)', async () => {
        resetEligibilityMock({ ready: true, verdicts: { bstocks: OK, xstocks: OK, coinbase: OK } }) // ondo tabloda yok -> uygun degil
        const [row] = seed(
            unrefRaw({}),
            unrefRaw({ issuer: 'ondo', symbol: 'HIMSON', address: `0x${'c4'.repeat(20)}`, mode: 'full' }),
        )
        const html = await mount({ row, balances: tutulan(row) })
        expect(html).not.toContain('data-stock-buy')
        expect(tag(html, 'data-stock-sell')).not.toContain('disabled')
    })
})

describe('StockDetail sell_only ssr: fiyat etiketi ve baslik (referanssiz satir)', () => {
    it('StockDetail: kaynak satiri CoinGecko yazar, "Chainlink (LCX)" yazmaz; fiyat piyasa fiyatidir', async () => {
        const [row] = seed(unrefRaw({}))
        const html = await mount({ row, balances: tutulan(row) })
        expect(html).toContain('data-stock-source')
        expect(sourceText(html)).toBe('Price: CoinGecko')
        expect(text(html)).not.toContain('Chainlink')
        expect(text(html)).toContain('$15.34')
    })

    it('StockDetail: fiyat dustu (marketUsd bayat) -> fiyat tire, kaynak etiketi YOK (gosterilmeyen fiyatin kaynagi yazilmaz)', async () => {
        const [row] = (() => {
            setLcxStockRows([unrefRaw({})], { ...OPEN, now: NOW_MS + 31 * 60 * 1000, unref: UNREF_CFG })
            return lcxStockRows()
        })()
        expect(row.priceUsd).toBeNull()
        const html = await mount({ row, balances: tutulan(row) })
        expect(html).toContain('data-stock-detail')
        expect(html).not.toContain('data-stock-source')
        expect(text(html)).not.toContain('$15.34')
    })

    it('StockDetail: referansli LCX satirinin etiketi DEGISMEZ: Chainlink (LCX)', async () => {
        setLcxStockRows([{
            category: 'stocks', priceSource: 'Chainlink', priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 1000, decimals: 8, priceUsd: 388.61280861,
            chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)', issuer: 'coinbase', underlying: 'TSLA',
        }], OPEN)
        const [row] = lcxStockRows()
        const html = await mount({ row, balances: tutulan(row) })
        expect(sourceText(html)).toBe('Price: Chainlink (LCX)')
    })

    it('StockDetail: dayanagi olmayan satir (underlying null; sell_only) cokmez: ticker sembol, avatar bas harfi sembolden', async () => {
        const [row] = seed(unrefRaw({ underlying: null }))
        expect(row.underlying).toBeNull()
        expect(row.mode).toBe('sell_only')
        const html = await mount({ row, balances: tutulan(row) })
        expect(html).toContain('data-stock-detail')
        expect(html).not.toContain('data-stock-buy')
        expect(html).toMatch(/uppercase tracking-\[0\.08em\]">HIMSC</)
        expect(html).toMatch(/text-slate-500 dark:text-zinc-400">H</)
    })
})
