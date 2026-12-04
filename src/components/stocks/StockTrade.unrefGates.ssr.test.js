// StockTrade.vue -- referanssiz LCX hissesi, GERCEK kapi composable'i ve GERCEK lcxEngine ile (final inceleme F5, cli-ui-i18n-6).
// StockTrade.unref.ssr.test.js (ve oteki LCX ekran dosyalari) `useStockEngineGates`i taklit eder; kapi composable'i ayri birim testlenir.
// Ikisi arasindaki SOZLESME (alan adlari unref / unrefAck / extraBlock, sablonun v-model'inin reactive() uzerinden yazmasi) o testlerde HICBIR
// yerde sinanmaz: bir tarafta ad degisse iki grup da yesil kalir, gercek ekranda onay kutusu yazmaz ve referanssiz hisse islem gormez.
// Burada yalniz uc sey taklittir: teklif kaynagi (`useCowQuote`: ag / zamanlayici yok), motorun mesaj kanali (`chrome.runtime.sendMessage`) ve
// `chrome` kendisi. Motor `lcxEngine` tekilidir: teklif onunla alinir, imza onun `place`i ile gider; kapi composable'i gercektir.
// Kaldirilan sahte: `useStockEngineGates`. Digerleri StockTrade.unref.ssr.test.js ile ayni.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getAddress } from 'ethers'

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
    return { useCowQuote: () => __quote, __quote }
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
import { __quote } from '../../composables/useCowQuote'
import { resetGateMock } from '../../test-utils/useStockGateMock.js'
import { networkStore } from '../../store/network'
import { cryptoStore } from '../../store/crypto'
import { pageStore } from '../../store/pageStore'
import { ALL_CHAINS } from '../../data/chains'
import { setLcxStockRows, lcxStockRows, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import { lcxEngine } from '../../utils/stocks/engines/lcxEngine'
import StockTrade from './StockTrade.vue'

const ADDR = '0xAbCdEf0000000000000000000000000000000001'
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
const NOW_MS = 1_795_362_000_000
const OPEN = { usEquitiesOpen: true, now: NOW_MS }
// Adres KARISIK harfli (EIP-55 saglama toplamli, LCX listesindeki gibi): onay anahtari kucuk harfli adresle kurulur (F5 incelemesi, kucuk 1).
const HIMSC = {
    chainId: 8453, address: getAddress(`0x${'c3'.repeat(20)}`), symbol: 'HIMSC', name: 'Hims & Hers Health (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'HIMS', category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null,
    marketHours: 'us_equities', depthUsd: 31250.5, referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940,
}
// Arka planin pencereye verdigi `data.unref` gosterimi. Alim: piyasa var, uyari yok. Satim: piyasa yok, uyari var.
const BUY_UNREF = { side: 'buy', capUsd: 1000, market: { usd: 15.34, updatedAt: 1_795_361_940 }, devBps: 15, costBps: 22, warnings: [] }
const SELL_UNREF = { side: 'sell', capUsd: 0, market: null, devBps: null, costBps: null, warnings: ['no_market'] }

const OK = Object.freeze({ decision: 'OK', reason: 'OK', ipCountry: null })
const ELIGIBLE = Object.freeze({ bstocks: OK, xstocks: OK, coinbase: OK, ondo: OK })

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const primaryTag = (html) => (html.match(/<button[^>]*data-trade-primary[^>]*>[\s\S]*?<\/button>/) ?? [''])[0]
const signTag = (html) => (html.match(/<button[^>]*data-confirm-sign[^>]*>/) ?? [''])[0]
const isDisabled = (tag) => / disabled(=|>| )/.test(tag.replace(/class="[^"]*"/, ''))
const box = (html) => (html.match(/<input[^>]*data-trade-unref-ack[^>]*>/) ?? [''])[0]

// Motorun mesaj kanali: SWAP_QUOTE (referanssiz gosterim `data.unref` ile), ATS ucret teklifi ve SWAP. Giden her mesaj `sent`e yazilir.
// Teklif kimligi her cagrida FARKLI: `lcxEngine` tekildir, onceki testin kullanilmis teklifi bu testinkine karismaz.
const sent = []
let seq = 0
function stubChannel({ unref }) {
    const stub = installChromeStub({ active_account: { address: ADDR, type: 'imported', key: 'acc1' } }, { eligibility: ELIGIBLE })
    stub.setSendMessage(async (msg) => {
        sent.push(msg)
        if (msg.type === 'SWAP_QUOTE') {
            return {
                success: true,
                data: {
                    expectedOutput: '0.00513279', minimumReceived: '0.00510712', priceImpact: '0.02%', liquidityProviderFee: 'N/A', routerType: { name: 'lcx' },
                    lcxQuote: {
                        kind: 'rwa', quoteId: `q_gates_${++seq}`, chainId: 8453, expiresAt: Date.now() / 1000 + 120,
                        rwa: { issuer: 'coinbase', marketOpen: false, refDeviationBps: null, referenceUsd: null, symbol: 'HIMSC', underlying: 'HIMS' },
                    },
                    unref,
                },
            }
        }
        if (msg.type === 'ATS_SWAP_FEE_QUOTE') {
            return { success: true, transferFee: 0.4, symbol: 'ATS', atsBalance: 5, opCount: 1, ready: true, commissionAtsHuman: 0.1, commissionAts: '100000000000000000', nextSteps: [] }
        }
        if (msg.type === 'SWAP') return { success: true, hash: `0x${'12'.repeat(32)}` }
        return { error: 'beklenmeyen ' + msg.type }
    })
}

// Teklif GERCEK motorla alinir ve kapi composable'inin okudugu useCowQuote durumuna konur (ekran motorun ciktisini oldugu gibi tuketir).
async function readyQuote({ side, amount, unref }) {
    stubChannel({ unref })
    const request = lcxEngine.buildQuoteMessage({ side, chainId: 8453, stockAddress: HIMSC.address, payToken: BASE_USDC, amount })
    const result = await lcxEngine.quote(request)
    if (result.success !== true) throw new Error('lcx teklifi kurulamadi: ' + JSON.stringify(result))
    Object.assign(__quote, { state: 'ready', result, quoteId: result.quoteId, expiresAt: result.expiresAt })
    return result
}

// `setup`: ekranin KENDI ic durumuna yazar (StockTrade'in `gates` reactive nesnesi dahil) ve ilk render'dan ONCE calisir.
async function mount({ side, amount, unref, setup }) {
    await readyQuote({ side, amount, unref })
    const app = createApp(StockTrade)
    app.use(createTestPinia())
    app.use(createTestI18n('en'))
    networkStore().currentNetwork = ALL_CHAINS.find((c) => c.chainId === 8453)
    cryptoStore().selected_token_ref = { id: null, chainId: 8453, address: HIMSC.address, decimals: 8, symbol: 'X' }
    pageStore().currentPage = 'stock_trade'
    const holder = captureInstance(app, 'StockTrade', (inst) => {
        if (side !== 'buy') inst.setupState.side = side
        inst.setupState.amount = amount
        setup?.(inst.setupState)
    })
    const confirm = captureInstance(app, 'StockOrderConfirm')
    const html = clean(await render(app))
    return { html, st: () => holder.instance.setupState, confirm: () => confirm.instance?.setupState }
}
const swaps = () => sent.filter((m) => m.type === 'SWAP')

beforeEach(() => {
    setLcxStockRows([HIMSC], { ...OPEN, unref: UNREF_CFG })
    resetGateMock()
    sent.length = 0
    Object.assign(__quote, { state: 'idle', result: null, quoteId: null, expiresAt: null, errorCode: null, errorInfo: null, lockReason: null })
})
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockTrade.vue -- gercek kapilar ve gercek lcxEngine: referanssiz hisse', () => {
    it('pozitif bekci: satir referanssiz; motor lcx; kapi composable i GERCEK (unref, unrefAck, extraBlock alanlari kapida)', async () => {
        expect(lcxStockRows().find((r) => r.address === HIMSC.address)).toMatchObject({ referenced: false, mode: 'full', source: 'lcx' })
        const { st } = await mount({ side: 'buy', amount: '2', unref: BUY_UNREF })
        expect(st().engine.id).toBe('lcx')
        expect(st().engine).toBe(lcxEngine)
        // Ekranin kapi nesnesi taklit degil gercek composable'dir: sozlesmenin uc alani ve gercek ATS durumu orada.
        for (const k of ['unref', 'unrefAck', 'extraBlock', 'atsQuoted', 'startOnboarding']) expect(Object.keys(st().gates), k).toContain(k)
        expect(st().gates.unref).toEqual(BUY_UNREF)
    })

    describe.each([
        ['buy', '2', BUY_UNREF, 'Buy'],
        ['sell', '0.001', SELL_UNREF, 'Sell'],
    ])('%s', (side, amount, unref, readyLabel) => {
        const ACK = `8453:${HIMSC.address.toLowerCase()}:${side}`

        it('bekci: test hissesinin adresi karisik harfli; beklenen onay ham adresle kurulandan farkli', () => {
            expect(HIMSC.address).not.toBe(HIMSC.address.toLowerCase())
            expect(ACK).not.toBe(`8453:${HIMSC.address}:${side}`)
        })

        it('onaysiz: extraBlock "unref-ack", kutu isaretsiz, dugme KAPALI ve "Tick the box to continue" (stockTrade.btn.confirmUnref)', async () => {
            const { html, st } = await mount({ side, amount, unref })
            expect(st().gates.unref).toEqual(unref)
            expect(st().gates.unrefAck).toBe(false)
            expect(st().gates.extraBlock).toBe('unref-ack')
            expect(box(html)).toContain('type="checkbox"')
            expect(box(html)).not.toMatch(/ checked(=|>| )/)
            expect(text(primaryTag(html))).toBe('Tick the box to continue')
            expect(isDisabled(primaryTag(html))).toBe(true)
            expect(swaps()).toHaveLength(0)
        })

        it(`gates.unrefAck = true (sablonun v-model yazisi): kapi acilir; onay katmaninda sign() TEK SWAP gonderir ve unrefAck "${ACK}" olur`, async () => {
            const { html, st, confirm } = await mount({
                side, amount, unref,
                setup: (s) => { s.gates.unrefAck = true; s.confirmOpen = true },
            })
            expect(st().gates.unrefAck).toBe(true)
            expect(st().gates.extraBlock).toBeNull()
            expect(text(primaryTag(html))).toBe(readyLabel)
            expect(isDisabled(primaryTag(html))).toBe(false)
            expect(box(html)).toMatch(/ checked(=|>| )/)
            expect(html).toContain('data-order-confirm')
            expect(isDisabled(signTag(html))).toBe(false)
            expect(swaps()).toHaveLength(0)
            await confirm().sign()
            expect(swaps()).toHaveLength(1)
            const { message } = swaps()[0]
            expect(message.unrefAck).toBe(ACK)
            expect(message).toMatchObject({ chainId: 8453, side, atsSwap: true, lcxKind: 'rwa' })
            expect(confirm().placed).toMatchObject({ kind: 'tx', side })
        })

        it('onaysiz katman zorla acik (confirmOpen): imza KAPALI, sign() hicbir SWAP gondermez', async () => {
            const { html, st, confirm } = await mount({ side, amount, unref, setup: (s) => { s.confirmOpen = true } })
            expect(st().gates.unrefAck).toBe(false)
            expect(html).toContain('data-order-confirm')
            expect(isDisabled(signTag(html))).toBe(true)
            await confirm().sign()
            expect(swaps()).toHaveLength(0)
            expect(confirm().placed).toBeNull()
        })
    })
})
