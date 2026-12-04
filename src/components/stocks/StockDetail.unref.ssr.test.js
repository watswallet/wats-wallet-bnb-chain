// StockDetail.vue (SSR) -- referanssiz LCX satirinin etiketleri (Gorev 19; spec 5.4 "Etiketler"). Baslikta ticker'in yaninda duz amber etiket:
// referanssiz tam satir `stockUnref.badge` ("No reference price"), `sell_only` satir `stockUnref.sellOnly` ("Sell only"; sell_only ONCE bakilir,
// tek etiket); referansli LCX satiri ve statik hisse etiketsiz. Fiyat etiketi (Gorev 13) ve Al duğmesi kapisi bu dosyanin konusu degil, ama
// etiketle BIRLIKTE dogru kalir: kaynak CoinGecko ("Chainlink" cikmaz), sell_only satirda Al yok.
// Referanssiz satirlar setLcxStockRows(rows, { ...OPEN, unref: UNREF_CFG }) ile kurulur (`unref` yoksa satir atilir).
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

vi.mock('../../utils/featureFlags', async (importOriginal) => ({ ...(await importOriginal()), XSTOCKS_ENABLED: true, LCX_ENABLED: true }))

const axiosMock = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('axios', () => ({ default: { post: (...a) => axiosMock.post(...a) } }))

const balMock = vi.hoisted(() => ({ fn: vi.fn() }))
vi.mock('../../utils/stocksTab', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, loadGroupBalances: (...a) => balMock.fn(...a) }
})

vi.mock('../CryptoChart.vue', async () => {
    const { h } = await import('vue')
    return { default: { name: 'CryptoChart', props: ['id', 'days', 'divisor'], setup: () => () => h('div', { 'data-chart': '' }) } }
})

import { createApp, render, installChromeStub, createTestPinia, createTestI18n } from '../../test-utils/ssrRender.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import { cryptoStore } from '../../store/crypto'
import { pageStore } from '../../store/pageStore'
import { networkStore } from '../../store/network'
import { stockKey, setLcxStockRows, lcxStockRows, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import { ALL_CHAINS } from '../../data/chains'
import en from '../../i18n/locales/en.json'
import tr from '../../i18n/locales/tr.json'
import StockDetail from './StockDetail.vue'

const HERE = dirname(fileURLToPath(import.meta.url))
const OWNER = '0xAbCdEf0000000000000000000000000000000001'

// Referanssiz satirlarin liste ayari (GET /lcx/stocks?v=2 `unreferenced`) ve yorumlayici bayraklari (Gorev 12'deki gibi).
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
const NOW_MS = 1_795_362_000_000
const OPEN = { usEquitiesOpen: true, now: NOW_MS }
const unrefRaw = (over) => ({
    chainId: 8453, address: `0x${'c3'.repeat(20)}`, symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940, ...over,
})
// Referansli LCX satiri (kontrol): sunucunun /lcx/stocks satir bicimi.
const TSLAC = {
    chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'TSLA', category: 'stocks', priceUsd: 388.61280861, priceSource: 'Chainlink Coinbase TSLA on Base',
    priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 252144.395038,
}
const seed = (...raws) => {
    setLcxStockRows(raws, { ...OPEN, unref: UNREF_CFG })
    return lcxStockRows()
}

const OK = Object.freeze({ decision: 'OK', reason: 'OK', ipCountry: null })
// ssrRender'in varsayilan STOCK_GATE_STATUS yaniti yalniz bstocks / xstocks tasir; coinbase satiri icin tabloda da OLMALI.
const ELIGIBLE = Object.freeze({ bstocks: OK, xstocks: OK, coinbase: OK, ondo: OK })

const BIR = 10n ** 8n
const tutulan = (row) => ({ [stockKey(row.chainId, row.address)]: { status: 'ok', balance: 3n * BIR, multiplier: null } })

function setup({ row, balances = {}, locale = 'en' }) {
    installChromeStub({ active_account: { address: OWNER, key: 'acc1' } }, { eligibility: ELIGIBLE })
    axiosMock.post = vi.fn(async () => ({ status: 200, data: { tokens: [] } }))
    balMock.fn = vi.fn(async () => balances)
    const app = createApp(StockDetail)
    app.use(createTestPinia())
    app.use(createTestI18n(locale))
    networkStore().currentNetwork = ALL_CHAINS.find((c) => c.chainId === row.chainId)
    cryptoStore().selected_token_ref = { id: null, chainId: row.chainId, address: row.address, decimals: row.decimals, symbol: row.symbol }
    pageStore().currentPage = 'token'
    return app
}
const mount = async (opts) => (await render(setup(opts))).replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const badges = (html) => [...html.matchAll(/<span[^>]*data-stock-unref-badge="([^"]+)"[^>]*>([^<]*)<\/span>/g)].map((m) => ({ kind: m[1], label: m[2] }))
const sourceText = (html) => text((html.match(/<p[^>]*data-stock-source[^>]*>[\s\S]*?<\/p>/) ?? [''])[0])

afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockDetail unref ssr: baslik etiketi', () => {
    it('pozitif bekci: satir referanssiz + full, ihraccisi (coinbase) uygun', () => {
        const [row] = seed(unrefRaw({}))
        expect(row).toMatchObject({ referenced: false, mode: 'full', issuer: 'coinbase', source: 'lcx' })
        expect(ELIGIBLE.coinbase.decision).toBe('OK')
    })

    it('referanssiz full satir: tek etiket `badge` "No reference price"; fiyat kaynagi "Price: CoinGecko", "Chainlink" hicbir yerde yok', async () => {
        const [row] = seed(unrefRaw({}))
        const html = await mount({ row })
        expect(badges(html)).toEqual([{ kind: 'badge', label: en.stockUnref.badge }])
        expect(en.stockUnref.badge).toBe('No reference price')
        expect(html).not.toContain('data-stock-unref-badge="sellOnly"')
        expect(sourceText(html)).toBe('Price: CoinGecko')
        expect(html).not.toContain('Chainlink')
        expect(text(html)).toContain('$15.34')
    })

    it('etiket ticker satirinda (basligin altinda, ticker ile ayni kapta); duz amber etiket: gradyan, golge ve parlama yok', async () => {
        const [row] = seed(unrefRaw({}))
        const html = await mount({ row })
        const kap = html.match(/<div class="min-w-0">\s*<h2[\s\S]*?<\/div>/)[0]
        // Baslikta ticker dayanak adidir (HIMS; HIMSC sembolu degil).
        expect(kap).toContain('>HIMS<')
        expect(kap).toContain('data-stock-unref-badge="badge"')
        expect(kap.indexOf('>HIMS<')).toBeLessThan(kap.indexOf('data-stock-unref-badge'))
        const tag = html.match(/<span[^>]*data-stock-unref-badge[^>]*>/)[0]
        expect(tag).toContain('text-amber-700')
        expect(tag).toContain('bg-amber-50')
        expect(tag).not.toMatch(/gradient|shadow|blur|glow/)
    })

    it('sell_only satir TUTULUYOR: tek etiket `sellOnly` "Sell only" (sell_only ONCE bakilir, "No reference price" yok); Al yok', async () => {
        const [row] = seed(unrefRaw({ mode: 'sell_only' }))
        const html = await mount({ row, balances: tutulan(row) })
        expect(badges(html)).toEqual([{ kind: 'sellOnly', label: en.stockUnref.sellOnly }])
        expect(en.stockUnref.sellOnly).toBe('Sell only')
        expect(text(html)).not.toContain('No reference price')
        expect(html).not.toContain('data-stock-buy')
        expect(html).toContain('data-stock-sell')
        expect(sourceText(html)).toBe('Price: CoinGecko')
    })

    it('referansli LCX satiri: etiket YOK; fiyat kaynagi "Price: Chainlink (LCX)" (kontrol)', async () => {
        seed(TSLAC)
        const html = await mount({ row: TSLAC })
        expect(html).toContain('data-stock-detail')
        expect(html).not.toContain('data-stock-unref-badge')
        expect(text(html)).not.toContain('No reference price')
        expect(text(html)).not.toContain('Sell only')
        expect(sourceText(html)).toBe('Price: Chainlink (LCX)')
    })

    it('tr dilinde etiket metinleri', async () => {
        const [full] = seed(unrefRaw({}))
        expect(badges(await mount({ row: full, locale: 'tr' }))).toEqual([{ kind: 'badge', label: tr.stockUnref.badge }])
        expect(tr.stockUnref.badge).toBe('Referans fiyat yok')
        const [sat] = seed(unrefRaw({ mode: 'sell_only' }))
        expect(badges(await mount({ row: sat, balances: tutulan(sat), locale: 'tr' }))).toEqual([{ kind: 'sellOnly', label: tr.stockUnref.sellOnly }])
        expect(tr.stockUnref.sellOnly).toBe('Yalnız satış')
    })

    it('CoinGecko fiyati olmayan (marketUsd: null) referanssiz satir: fiyat tire, kaynak etiketi (data-stock-source) YOK', async () => {
        const [row] = seed(unrefRaw({ marketUsd: null }))
        expect(row.priceUsd).toBeNull()
        const html = await mount({ row })
        expect(html).toContain('data-stock-detail')
        expect(html).not.toContain('data-stock-source')
        expect(text(html)).not.toContain('CoinGecko')
        expect(text(html)).not.toContain('$15.34')
    })

    it('dayanagi olmayan (underlying: null) tutulan satir: etiket `sellOnly`, ekran cokmez', async () => {
        const [row] = seed(unrefRaw({ underlying: null }))
        expect(row.mode).toBe('sell_only')
        const html = await mount({ row, balances: tutulan(row) })
        expect(badges(html)).toEqual([{ kind: 'sellOnly', label: 'Sell only' }])
    })
})

describe('StockDetail.vue -- referanssiz etiketi kaynak kilidi', () => {
    const src = yorumsuz(readFileSync(resolve(HERE, 'StockDetail.vue'), 'utf8'))

    it('etiket unrefBadgeOf modelinden; ihracci / kaynak karsilastirmasi Vue dosyasina yazilmaz; SOURCE_LABELS ve Al duğmesi degismez', () => {
        expect(src).toContain('const unrefBadge = computed(() => unrefBadgeOf(entry.value))')
        expect(src).toMatch(/import \{[^}]*\bunrefBadgeOf\b[^}]*\} from '\.\.\/\.\.\/utils\/stocks\/unrefView'/)
        expect(src).not.toMatch(/\.issuer\s*[!=]==?\s*'/)
        expect(src).not.toMatch(/\.source\s*[!=]==?\s*'lcx'/)
        expect(src).toContain("const SOURCE_LABELS = { atlas: 'Atlas', coingecko: 'CoinGecko', lcx: 'Chainlink (LCX)' }")
        expect(src).toMatch(/<button v-if="buyOffered \|\| !eligibilityReady"[^>]*data-stock-buy/)
    })
})
