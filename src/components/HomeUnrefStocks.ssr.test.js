// Home.vue (SSR) -- Hisseler sekmesinde referanssiz LCX satirlarinin etiketleri (Gorev 19; spec 5.4 "Etiketler"). Etiket SATIR duzeyinde: sirket satirinin
// temsilcisinden (companyRepresentative) okunur; referanssiz tam satir `stockUnref.badge` ("No reference price"), `sell_only` satir `stockUnref.sellOnly`
// ("Sell only"). Referansli satir, grup basliklari, ag secici ve ihracci dugmeleri etiketsiz. `sell_only` satir YALNIZ tutuluyorsa listelenir;
// dayanagi olmayan (`underlying: null`) tutulan satir sirket grubuna katilmadan tek basina durur.
// Referanssiz satirlar depo kaydiyla gelir: { v: 2, unref: UNREF_CFG, rows } (`unref` yoksa referanssiz satir kurulmaz). Kalip HomeLcxStocks.ssr.test.js.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { Interface, toBeHex } from 'ethers'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

vi.mock('../utils/featureFlags', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, LCX_ENABLED: true }
})

vi.mock('../composables/useSolanaAssets', () => ({ useSolanaAssets: async () => [] }))
vi.mock('../composables/useTokenBalance', () => ({ useTokenBalance: async () => 0 }))

// Hisseler bakiyesi: GERCEK readStockBalances, ama Multicall3 saglayicisi taklit (RPC yok).
const providerSpy = vi.hoisted(() => ({ provider: null }))
vi.mock('../utils/stockBalances', async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        readStockBalances: (args) => actual.readStockBalances({ ...args, provider: providerSpy.provider(args.chainId) }),
        ensureMultipliersFor: async () => {},
    }
})

vi.mock('../utils/applyNetworkChange', () => ({ applyNetworkChange: async () => true }))

const axiosPostMock = vi.fn()
vi.mock('axios', () => ({
    default: {
        post: (...args) => axiosPostMock(...args),
        get: async () => ({ status: 200, data: { news: [] } }),
    },
}))

vi.hoisted(() => {
    globalThis.chrome = {
        windows: { onRemoved: { addListener: () => {} } },
        storage: { local: { get: async () => ({}), set: async () => {} } },
    }
})

import { createApp, captureInstance, render, installChromeStub, createTestPinia, createTestI18n } from '../test-utils/ssrRender.js'
import { yorumsuz } from '../test-utils/kaynakTarama.js'
import { networkStore } from '../store/network'
import { disposeStockEligibilityStore } from '../composables/useStockEligibility'
import Home from './Home.vue'
import { LCX_STOCK_ROWS_KEY } from '../utils/lcx/stockRows'
import { _resetLcxStockRows, stockKey } from '../utils/tokenizedStocks'
import en from '../i18n/locales/en.json'
import supported_chains from '../data/supported_chains.json'

const HERE = dirname(fileURLToPath(import.meta.url))
const ETH_CHAIN = supported_chains.find((c) => c.chainId === 1)
const HESAP = { address: '0xabcdef0000000000000000000000000000000001', key: 'acc1' }
const E18 = 10n ** 18n
const OK = { decision: 'OK', reason: 'OK', ipCountry: null }
const ELIGIBILITY = { bstocks: OK, xstocks: OK, coinbase: OK, ondo: OK }

// Liste ayari (GET /lcx/stocks?v=2 `unreferenced`): depo kaydiyla birlikte saklanir ve her yuklemede verilir.
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
// Piyasa damgasi (saniye) hydrate anindaki `Date.now()`a gore taze: referanssiz satirin gorunen fiyati ancak taze damgayla gelir.
const stamp = () => Math.floor(Date.now() / 1000) - 60

// Referansli LCX satiri (kontrol): sunucunun /lcx/stocks satir bicimi.
const TSLAC = {
    chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)',
    decimals: 8, issuer: 'coinbase', underlying: 'TSLA', category: 'stocks', priceUsd: 364.74, priceSource: 'Chainlink Coinbase TSLA on Base',
    priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 252144.39,
}
// Referanssiz satirlar (Gorev 12 fiksturu: HIMSC adresi `c3` x 20).
const unrefRaw = (over) => ({
    chainId: 8453, address: `0x${'c3'.repeat(20)}`, symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: stamp(), ...over,
})
const HIMSC = () => unrefRaw({}) // tam referanssiz, tutulmuyor
const LLYC = () => unrefRaw({ address: `0x${'c4'.repeat(20)}`, symbol: 'LLYC', name: 'Eli Lilly (Coinbase Tokenized Stocks)', underlying: 'LLY', mode: 'sell_only', marketUsd: 780.1 }) // sell_only, tutulmuyor
const ABNBC = () => unrefRaw({ address: `0x${'c5'.repeat(20)}`, symbol: 'ABNBC', name: 'Airbnb (Coinbase Tokenized Stocks)', underlying: 'ABNB', mode: 'sell_only', marketUsd: 120.5 }) // sell_only, TUTULUYOR
const ORPHC = () => unrefRaw({ address: `0x${'c6'.repeat(20)}`, symbol: 'ORPHC', name: 'Orphan Token (Coinbase)', underlying: null, mode: 'full', marketUsd: 1.5 }) // dayanaksiz, TUTULUYOR
const ADDR = { abnbc: `0x${'c5'.repeat(20)}`, orphc: `0x${'c6'.repeat(20)}` } // tutulan satirlarin adresleri

const depoKaydi = (rows, over = {}) => ({
    v: 2, fetchedAt: Date.now() - 30_000, asOf: Date.now() - 40_000, usEquitiesOpen: true, rows, unref: UNREF_CFG, ...over,
})

// --- Multicall3 taklidi (HomeLcxStocks ile ayni) -----------------------------------------------------------------------------
const ERC20 = new Interface([
    'function balanceOf(address owner) view returns (uint256)',
    'function balanceOfUI(address owner) view returns (uint256)',
    'function getCurrentMultiplier() view returns (uint256)',
])
const MC = new Interface([
    'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
])
const word = (n) => toBeHex(n, 32)

let tablo = {} // `${zincir}:${adres kucuk harf}:${fonksiyon}` -> bigint
const taklitSaglayici = (chainId) => ({
    async call({ data }) {
        const [subs] = MC.decodeFunctionData('aggregate3', data)
        const calls = subs.map((s) => ({ target: s[0].toLowerCase(), fn: ERC20.parseTransaction({ data: s[2] }).name }))
        const out = calls.map(({ target, fn }) => {
            const deger = tablo[`${chainId}:${target}:${fn}`]
            if (deger !== undefined) return [true, word(deger)]
            return [true, word(fn === 'getCurrentMultiplier' ? E18 : 0n)]
        })
        return MC.encodeFunctionResult('aggregate3', [out])
    },
})
const BIR = 10n ** 8n
const UNITS = 3n * BIR // tutulan satirlarin bakiyesi: 3 adet (8 ondalik)
const tut = (address) => { tablo[`8453:${address.toLowerCase()}:balanceOf`] = UNITS }

const fetchMock = vi.fn()

beforeEach(() => {
    tablo = {}
    providerSpy.provider = taklitSaglayici
    _resetLcxStockRows()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => { throw new Error('ag yok') })
    axiosPostMock.mockReset()
    axiosPostMock.mockImplementation(async () => ({ status: 200, data: { tokens: [] } }))
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} })
    vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
    vi.unstubAllGlobals()
    _resetLcxStockRows()
    disposeStockEligibilityStore()
    delete globalThis.chrome
})

/**
 * Home.vue'yu activeTab ZATEN 'stocks' iken render eder (HomeLcxStocks.renderHome kalibi). `held`: tutulan satir adresleri (Base). Bakiye
 * okumasi (loadBStockData) onMounted'da BEKLENMEZ: SSR HTML'i okuma bitmeden uretilebilir ve tutulan satir (sell_only yalniz tutulurken
 * listelenir) HTML'de eksik kalirdi. Bu yuzden yakalama aninda stockBalances GERCEK yukleyicinin urettigi sekille kurulur; Multicall3
 * taklidi (tablo) ayni adetleri verir, yukleyici sonradan ayni degeri yazar.
 */
async function renderHome({ depo, locale = 'en', held = [] }) {
    for (const address of held) tut(address)
    // Saglikli kova ('1' ve '56' anahtarlari var): hasarli kovada varsayilan token tohumu calisir ve konsola uyari yazar (HomeLcxStocks Test 7).
    const store = { currentNetwork: ETH_CHAIN, active_account: HESAP, imported_tokens: { acc1: { 1: [], 56: [] } }, vaults: [], [LCX_STOCK_ROWS_KEY]: depo }
    installChromeStub(store, { eligibility: ELIGIBILITY })
    const app = createApp(Home, { props: { embedded: false } })
    app.use(createTestPinia())
    app.use(createTestI18n(locale))
    networkStore().currentNetwork = ETH_CHAIN
    const captured = captureInstance(app, 'Home', (instance) => {
        instance.setupState.activeTab = 'stocks'
        instance.setupState.stockChipChoice = 'all'
        if (held.length > 0) {
            instance.setupState.stockBalances = Object.fromEntries(held.map((address) => [
                stockKey(8453, address), { status: 'ok', balance: UNITS, multiplier: null },
            ]))
        }
    })
    const html = await render(app)
    return { html, state: captured.instance.setupState }
}

// Gercek yukleyicinin sonucuna bakan testler durumun oturmasini bekler.
const bitir = (state) => vi.waitFor(() => expect(state.balancesLoaded).toBe(true), { timeout: 3000 })

const govdeOf = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()
// data-row-key'i verilen satirin <button> govdesi ('8453:HIMS'); yoksa null.
const satirOf = (html, rowKey) => govdeOf(html).match(new RegExp(`<button[^>]*data-row-key="${rowKey}"[^>]*>[\\s\\S]*?<\\/button>`))?.[0] ?? null
const badgesOf = (fragment) => [...fragment.matchAll(/<span[^>]*data-stock-unref-badge="([^"]+)"[^>]*>([^<]*)<\/span>/g)].map((m) => ({ kind: m[1], label: m[2] }))
const company = (state, chainId, ticker) => state.visibleStockGroups.find((g) => g.chainId === chainId)?.rows.find((c) => c.ticker === ticker)

describe('Home.vue (SSR) -- Hisseler: referanssiz satir etiketleri', () => {
    it('pozitif bekci: depo kaydi referanssiz satirlari kurar (unref ayariyla), referansli satir yaninda', async () => {
        const { state } = await renderHome({ depo: depoKaydi([TSLAC, HIMSC(), LLYC()]) })
        const rows = state.stockGroups.find((g) => g.chainId === 8453).rows
        expect(rows.map((r) => r.symbol)).toEqual(['TSLAC', 'HIMSC', 'LLYC'])
        expect(rows.map((r) => r.referenced)).toEqual([undefined, false, false])
        expect(rows.map((r) => r.mode)).toEqual([undefined, 'full', 'sell_only'])
    })

    it('referanssiz `full` satir (tutulmuyor): rozet `badge` "No reference price"; fiyat satirdan ($15.34)', async () => {
        const { html } = await renderHome({ depo: depoKaydi([HIMSC()]) })
        const satir = satirOf(html, '8453:HIMS')
        expect(satir, 'Base HIMS satiri cizilmedi').not.toBeNull()
        expect(badgesOf(satir)).toEqual([{ kind: 'badge', label: en.stockUnref.badge }])
        expect(en.stockUnref.badge).toBe('No reference price')
        expect(satir).not.toContain('Sell only')
        expect(text(satir)).toContain('$15.34')
    })

    it('referanssiz `sell_only` satir TUTULUYOR: rozet `sellOnly` "Sell only" ("No reference price" degil)', async () => {
        const { html, state } = await renderHome({ held: [ADDR.abnbc], depo: depoKaydi([ABNBC()]) })
        const satir = satirOf(html, '8453:ABNB')
        expect(satir, 'tutulan sell_only satir cizilmedi').not.toBeNull()
        expect(badgesOf(satir)).toEqual([{ kind: 'sellOnly', label: en.stockUnref.sellOnly }])
        expect(en.stockUnref.sellOnly).toBe('Sell only')
        expect(satir).not.toContain('No reference price')
        // bakiye blogu yerinde ("· 3.0000")
        expect(satir).toContain('data-stock-balance')
        expect(text(satir)).toContain('3.0000')

        // Gercek yukleyici (Multicall3 taklidi) ayni bakiyeyi okur: satir yukleme bitince de listede kalir.
        await bitir(state)
        expect(state.stockBalances[stockKey(8453, ADDR.abnbc)]).toMatchObject({ status: 'ok', balance: UNITS })
        expect(company(state, 8453, 'ABNB')).toBeDefined()
    })

    it('referansli satir ve grup basliklari / ag secici ROZETSIZ; referanssiz satirlar yaninda olsa da', async () => {
        const { html } = await renderHome({ held: [ADDR.abnbc], depo: depoKaydi([TSLAC, HIMSC(), ABNBC()]) })
        const tsla = satirOf(html, '8453:TSLA')
        expect(tsla, 'referansli TSLA satiri cizilmedi').not.toBeNull()
        expect(tsla).not.toContain('data-stock-unref-badge')
        expect(text(tsla)).toContain('$364.74')
        // grup basliklari
        const basliklar = govdeOf(html).match(/<div[^>]*data-stock-group-header[^>]*>[\s\S]*?<\/div>/g) ?? []
        expect(basliklar.length).toBeGreaterThan(1)
        for (const b of basliklar) expect(b).not.toContain('data-stock-unref-badge')
        // ag secici ve satirlarin disi
        const secici = govdeOf(html).match(/<div[^>]*data-stock-chips[^>]*>[\s\S]*?<\/div>/)?.[0] ?? ''
        expect(secici).toContain('data-chain-select-trigger')
        expect(secici).not.toContain('data-stock-unref-badge')
        // tum cikti: yalniz iki referanssiz satirin rozeti
        expect(badgesOf(govdeOf(html)).map((b) => b.kind).sort()).toEqual(['badge', 'sellOnly'])
        // statik gruplarin (bStocks / xStocks) satirlari rozetsiz
        expect(govdeOf(html).match(/data-stock-unref-badge/g)).toHaveLength(2)
    })

    it('tutulmayan `sell_only` sirket listede YOK (katalogda var: fiyat / bakiye okumasi icin); tutulan sell_only listede', async () => {
        const { html, state } = await renderHome({ held: [ADDR.abnbc], depo: depoKaydi([HIMSC(), LLYC(), ABNBC()]) })
        expect(state.stockGroups.find((g) => g.chainId === 8453).rows.map((r) => r.symbol)).toEqual(['HIMSC', 'LLYC', 'ABNBC'])
        expect(satirOf(html, '8453:LLY')).toBeNull()
        expect(text(govdeOf(html))).not.toContain('Eli Lilly')
        expect(company(state, 8453, 'LLY')).toBeUndefined()
        expect(state.visibleStockGroups.find((g) => g.chainId === 8453).rows.map((c) => c.ticker)).toEqual(['HIMS', 'ABNB'])
        expect(satirOf(html, '8453:ABNB')).not.toBeNull()
        expect(satirOf(html, '8453:HIMS')).not.toBeNull()
    })

    // Anahtar ADRESTENDIR (final inceleme cli-catalog-engine-4: dayanaksiz satir sembolle anahtarlanirsa ayni sembollu bir sirkete karisabilirdi);
    // gorunen ticker sembol kalir.
    it('`underlying: null` + tutulan satir: sirket grubuna KATILMADAN tek basina listelenir (anahtar adresten, ticker sembol); rozet `sellOnly`', async () => {
        const { html, state } = await renderHome({ held: [ADDR.orphc], depo: depoKaydi([HIMSC(), ORPHC()]) })
        const base = state.visibleStockGroups.find((g) => g.chainId === 8453).rows
        expect(base.map((c) => c.key)).toEqual(['8453:HIMS', `8453:@${ADDR.orphc}`])
        const orph = company(state, 8453, 'ORPHC')
        expect(orph.options.map((o) => o.symbol)).toEqual(['ORPHC'])
        expect(orph.underlying).toBe('ORPHC')
        // dayanagi bozuk satir `sell_only`ye indirilir: rozet `sellOnly`
        const satir = satirOf(html, `8453:@${ADDR.orphc}`)
        expect(satir, 'dayanaksiz tutulan satir cizilmedi').not.toBeNull()
        expect(badgesOf(satir)).toEqual([{ kind: 'sellOnly', label: 'Sell only' }])
        // komsu sirket (HIMS) kendi rozetiyle, ORPHC'ye karismaz
        expect(badgesOf(satirOf(html, '8453:HIMS'))).toEqual([{ kind: 'badge', label: 'No reference price' }])
    })

    it('`underlying: null` + TUTULMAYAN satir listede yok (sell_only tutulmuyor)', async () => {
        const { html, state } = await renderHome({ depo: depoKaydi([HIMSC(), ORPHC()]) })
        expect(satirOf(html, `8453:@${ADDR.orphc}`)).toBeNull()
        expect(state.visibleStockGroups.find((g) => g.chainId === 8453).rows.map((c) => c.ticker)).toEqual(['HIMS'])
    })

    it('rozet sirket satirinin TEMSILCISINDEN okunur: referansli Coinbase + tutulan referanssiz Ondo -> rozet; tutulmuyorsa (temsilci ilk secenek) rozet yok', async () => {
        const TSLAO = unrefRaw({ address: `0x${'e5'.repeat(20)}`, symbol: 'TSLAON', name: 'Tesla (Ondo)', issuer: 'ondo', underlying: 'TSLA', mode: 'full', marketUsd: 365.1 })
        const depo = depoKaydi([TSLAC, TSLAO])

        const bos = await renderHome({ depo })
        expect(company(bos.state, 8453, 'TSLA').options.map((o) => o.issuer)).toEqual(['coinbase', 'ondo'])
        expect(bos.state.companyRepresentative(company(bos.state, 8453, 'TSLA')).issuer).toBe('coinbase')
        expect(satirOf(bos.html, '8453:TSLA')).not.toContain('data-stock-unref-badge')

        _resetLcxStockRows()
        const dolu = await renderHome({ held: [TSLAO.address], depo })
        expect(dolu.state.companyRepresentative(company(dolu.state, 8453, 'TSLA')).issuer).toBe('ondo')
        expect(badgesOf(satirOf(dolu.html, '8453:TSLA'))).toEqual([{ kind: 'badge', label: 'No reference price' }])
    })

    it('tr dilinde rozet metinleri', async () => {
        const { html } = await renderHome({ held: [ADDR.abnbc], depo: depoKaydi([HIMSC(), ABNBC()]), locale: 'tr' })
        expect(badgesOf(satirOf(html, '8453:HIMS'))).toEqual([{ kind: 'badge', label: 'Referans fiyat yok' }])
        expect(badgesOf(satirOf(html, '8453:ABNB'))).toEqual([{ kind: 'sellOnly', label: 'Yalnız satış' }])
    })

    it('liste ayari (depodaki `unref`) yoksa referanssiz satir KURULMAZ: rozet de yok', async () => {
        const { html, state } = await renderHome({ depo: depoKaydi([TSLAC, HIMSC()], { unref: null }) })
        expect(state.stockGroups.find((g) => g.chainId === 8453).rows.map((r) => r.symbol)).toEqual(['TSLAC'])
        expect(satirOf(html, '8453:HIMS')).toBeNull()
        expect(govdeOf(html)).not.toContain('data-stock-unref-badge')
    })
})

describe('Home.vue -- referanssiz rozeti kaynak kilidi', () => {
    const src = yorumsuz(readFileSync(join(HERE, 'Home.vue'), 'utf8'))

    it('rozet unrefBadgeOf(companyRepresentative(company)) ile; ticker span\'i ve bakiye blogu aynen, rozet ayni `truncate` span\'inde </template> sonrasi', () => {
        expect(src).toContain('const stockUnrefBadge = (company) => unrefBadgeOf(companyRepresentative(company))')
        expect(src).toMatch(/import \{[^}]*\bunrefBadgeOf\b[^}]*\} from '\.\.\/utils\/stocks\/unrefView'/)
        const span = src.match(/<span class="truncate text-xs text-slate-500[^"]*">[\s\S]*?<\/span>\s*<\/div>\s*<\/div>/)[0]
        expect(span).toContain('<span data-stock-ticker>{{ stock.ticker }}</span>')
        expect(span).toMatch(/<template v-if="stockGroupedOn">\s*<span v-if="companyBalanceLabel\(stock\)" data-stock-balance class="ml-1">&middot; \{\{ companyBalanceLabel\(stock\) \}\}<\/span>\s*<\/template>\s*<span v-if="stockUnrefBadge\(stock\)"/)
        // grup basligi, ihracci / ag secici ve Varliklar satirlari rozet tasimaz: rozet tek yerde
        expect(src.match(/data-stock-unref-badge/g)).toHaveLength(1)
        // Rozet satirdan gelir, ihracci dizesinden DEGIL: yasak yalniz rozet yardimcisinin tanimina bakar (Home.vue'nun geri kalani ihracci kimligiyle
        // baska isler yapabilir; o dosyanin tamamina konan yasak ilgisiz bir degisiklikte yanlis alarm verirdi).
        const tanim = src.match(/const stockUnrefBadge = [^\r\n]*/)?.[0]
        expect(tanim).toBeDefined()
        expect(tanim).not.toMatch(/\.issuer\s*[!=]==?\s*'/)
    })
})
