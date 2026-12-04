// StockOrderConfirm.vue -- LCX BUILD reddi (LCX ekibi yaniti, K32.6): arka plan imzadan ONCE `LCX_UNAVAILABLE` + `lcxCode` doner. Eskiden katman
// acik kalir, "tekrar dene" cumlesi gorunur, ikinci basis motorun QUOTE_USED yanitina ("bu teklif zaten kullanildi") carpardi. Simdi katman HEMEN kapanir
// (expired { code }), teklif yenilenir ve kodun KENDI cumlesi ekranin bandi olur; reddedilen teklif kullanilmis kalir (hicbir sey iki kez gonderilmez).
// Donanim StockOrderConfirm.unref.ssr.test.js ile ayni (yoklama sahte) ve GERCEK lcxEngine + sahte chrome mesajlari.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

// Yoklama: sabit reaktif nesne (zamanlayici / ag yok).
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
import { setLcxStockRows, _resetLcxStockRows, stockEntry } from '../../utils/tokenizedStocks'
import { createLcxEngine } from '../../utils/stocks/engines/lcxEngine'
import StockOrderConfirm from './StockOrderConfirm.vue'

const HERE = dirname(fileURLToPath(import.meta.url))
const ADDR = '0xAbCdEf0000000000000000000000000000000001'
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const TSLAC = {
    chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)', decimals: 8,
    issuer: 'coinbase', underlying: 'TSLA', category: 'stocks', priceUsd: 388.61280861, priceSource: 'Chainlink Coinbase TSLA on Base',
    priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 252144.395038,
}

let mesajlar
let swapYaniti
function chromeKur() {
    mesajlar = []
    const stub = installChromeStub({ active_account: { address: ADDR, type: 'imported', key: 'acc1' } })
    stub.setSendMessage(async (m) => {
        mesajlar.push(m)
        if (m.type === 'SWAP_QUOTE') {
            return {
                success: true,
                data: {
                    expectedOutput: '0.00513279', minimumReceived: '0.00510712', priceImpact: '0.02%', liquidityProviderFee: 'N/A', routerType: { name: 'lcx' },
                    lcxQuote: {
                        kind: 'rwa', quoteId: 'q_abc123', chainId: 8453, expiresAt: Date.now() / 1000 + 120,
                        rwa: { issuer: 'coinbase', marketOpen: false, refDeviationBps: -26.66, referenceUsd: 388.61280861, symbol: 'TSLAC', underlying: 'TSLA' },
                    },
                },
            }
        }
        if (m.type === 'SWAP') return typeof swapYaniti === 'function' ? swapYaniti() : swapYaniti
        return { error: 'beklenmeyen ' + m.type }
    })
}
const say = (type) => mesajlar.filter((m) => m.type === type).length

// Gercek motor teklifi (engine.quote) -> katman. `motor` verilirse (sahte place / closesOnRefusal'siz motor) katmana o gecer; teklif yine `engine`den alinir.
// expiresAt null (unref donanimi gibi): SSR'da onUnmounted calismaz, katmanin 30 sn'lik sure zamanlayicisi kurulup sonraki testlerde atesleyemez.
async function kur({ motor } = {}) {
    const engine = createLcxEngine()
    const request = engine.buildQuoteMessage({ side: 'buy', chainId: 8453, stockAddress: TSLAC.address, payToken: BASE_USDC, amount: '2' })
    const result = await engine.quote(request)
    if (result.success !== true) throw new Error('teklif kurulamadi ' + JSON.stringify(result))
    const quote = { state: 'ready', result, quoteId: result.quoteId, expiresAt: null, errorCode: null, lockReason: null, refresh: vi.fn(), invalidate: vi.fn() }
    const handlers = { onClose: vi.fn(), onExpired: vi.fn(), onPlaced: vi.fn(), onNew: vi.fn() }
    const app = createApp(StockOrderConfirm, {
        props: { quote, side: 'buy', stock: stockEntry(8453, TSLAC.address), paySymbol: 'USDC', locale: 'en', engine: motor ?? engine, atsQuoted: { transferFee: 0.4, commissionFee: 0.1 }, ...handlers },
    })
    app.use(createTestPinia())
    app.use(createTestI18n('en'))
    const holder = captureInstance(app, 'StockOrderConfirm', () => {})
    await render(app)
    return { engine, quote, handlers, state: holder.instance.setupState }
}

beforeEach(() => {
    setLcxStockRows([TSLAC], { usEquitiesOpen: true })
    chromeKur()
})
afterEach(() => {
    delete globalThis.chrome
    _resetLcxStockRows()
})

describe('StockOrderConfirm.vue -- LCX build reddi (K32.6)', () => {
    // [LCX build lcxCode, motor kodu]: LCX_UNAVAILABLE + dize lcxCode -> mapReply (REFUSAL_CODE degeri ya da PREPARE_REFUSED).
    const BUILD = [
        ['below_tolerance', 'REF_PRICE_OFF'], ['off_reference', 'OFF_REFERENCE'], ['no_reference_price', 'NO_REFERENCE_PRICE'],
        ['insufficient_liquidity', 'INSUFFICIENT_LIQUIDITY'], ['too_large_for_block', 'INSUFFICIENT_LIQUIDITY'],
        ['use_rwa', 'RWA_EXCLUDED'], ['transfer_tax', 'RWA_EXCLUDED'], ['transfer_blocked', 'RWA_EXCLUDED'], ['issuer_mismatch', 'ISSUER_MISMATCH'],
        ['impact_too_high', 'UNREF_COST'], ['pricing_unreliable', 'PRICING_UNRELIABLE'], ['no_route', 'NO_ROUTE'],
        ['unref_cap', 'UNREF_CAP'], ['unref_price_off', 'UNREF_PRICE_OFF'], ['unref_buy_paused', 'UNREF_BUY_PAUSED'],
        ['slippage_mismatch', 'PREPARE_REFUSED'], ['maker_unsupported', 'PREPARE_REFUSED'], ['route_not_executable', 'PREPARE_REFUSED'],
        ['yeni_bir_kod', 'PREPARE_REFUSED'], ['', 'PREPARE_REFUSED'], ['__proto__', 'PREPARE_REFUSED'], ['constructor', 'PREPARE_REFUSED'],
    ]

    it.each(BUILD)('build %j -> %s: katman KAPANIR (expired { code }), teklif yenilenir, hata kutusu acilmaz; tek SWAP', async (lcxCode, kod) => {
        swapYaniti = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode }
        const { quote, handlers, state } = await kur()
        expect(state.canSign).toBe(true)
        await state.sign()
        expect(say('SWAP')).toBe(1)
        expect(handlers.onExpired).toHaveBeenCalledTimes(1)
        expect(handlers.onExpired).toHaveBeenCalledWith({ code: kod })
        expect(quote.refresh).toHaveBeenCalledTimes(1)
        expect(state.errorCode).toBeNull()
        expect(handlers.onPlaced).not.toHaveBeenCalled()
        expect(state.signing).toBe(false)
    })

    // Reddedilen teklif KULLANILMIS kalir: ikinci basis (cumle "tekrar dene" dese de) SWAP gondermez, motor QUOTE_USED doner.
    it.each(['yeni_bir_kod', 'transfer_tax', 'impact_too_high'])('build %s: reddedilen teklif kullanilmis kalir; ikinci basis ikinci SWAP GONDERMEZ (QUOTE_USED)', async (lcxCode) => {
        swapYaniti = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode }
        const { handlers, state } = await kur()
        await state.sign()
        await state.sign()
        expect(say('SWAP')).toBe(1)
        expect(handlers.onExpired).toHaveBeenLastCalledWith({ code: 'QUOTE_USED' })
    })

    it('iki es zamanli basis (yanit gelmeden): tek SWAP; red gelince katman bir kez kapanir', async () => {
        let coz
        swapYaniti = () => new Promise((r) => { coz = r })
        const { handlers, quote, state } = await kur()
        const p1 = state.sign()
        const p2 = state.sign()
        await new Promise((r) => setTimeout(r, 20))
        expect(say('SWAP')).toBe(1)
        coz({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'yeni_bir_kod' })
        await Promise.all([p1, p2])
        expect(say('SWAP')).toBe(1)
        expect(handlers.onExpired).toHaveBeenCalledTimes(1)
        expect(handlers.onExpired).toHaveBeenCalledWith({ code: 'PREPARE_REFUSED' })
        expect(quote.refresh).toHaveBeenCalledTimes(1)
    })

    it('LCX_UNREF_CAP (arka plan, imzadan ONCE: unref tavani) ayni sinifta: UNREF_CAP koduyla kapanir', async () => {
        swapYaniti = { error: 'x', code: 'LCX_UNREF_CAP' }
        const { quote, handlers, state } = await kur()
        await state.sign()
        expect(handlers.onExpired).toHaveBeenCalledWith({ code: 'UNREF_CAP' })
        expect(quote.refresh).toHaveBeenCalledTimes(1)
        expect(state.errorCode).toBeNull()
    })

    // Katmanda KALAN kodlar BUGUNKU gibi: hizmet yok / kodsuz, dize olmayan lcxCode, kayma sinirI, adres uyusmazligi, bakiye, zincirde revert (islem gitmis
    // olabilir), onay yok, taninmayan metin. Katman acik, hata kutusu kodun cumlesi, teklif yenilenmez (ikinci basis yine QUOTE_USED alir).
    it.each([
        ['LCX_UNAVAILABLE (lcxCode yok)', { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' }, 'LCX_UNAVAILABLE'],
        ['LCX_UNAVAILABLE + lcxCode 5', { error: 'x', code: 'LCX_UNAVAILABLE', lcxCode: 5 }, 'LCX_UNAVAILABLE'],
        ['LCX_UNAVAILABLE + lcxCode null', { error: 'x', code: 'LCX_UNAVAILABLE', lcxCode: null }, 'LCX_UNAVAILABLE'],
        ['LCX_UNAVAILABLE + lcxCode {}', { error: 'x', code: 'LCX_UNAVAILABLE', lcxCode: {} }, 'LCX_UNAVAILABLE'],
        ['LCX_SLIPPAGE_LIMIT', { error: 'x', code: 'LCX_SLIPPAGE_LIMIT' }, 'SLIPPAGE_LIMIT'],
        ['LCX_TX_MISMATCH', { error: 'x', code: 'LCX_TX_MISMATCH', field: 'to' }, 'LCX_TX_REJECTED'],
        ['INSUFFICIENT_BALANCE', { error: 'x', code: 'INSUFFICIENT_BALANCE' }, 'INSUFFICIENT_BALANCE'],
        ['ONCHAIN_FAILED (islem zincire gitmis olabilir)', { error: 'x', code: 'ONCHAIN_FAILED' }, 'SWAP_REVERTED'],
        ['LCX_UNREF_ACK', { error: 'x', code: 'LCX_UNREF_ACK' }, 'UNREF_ACK'],
        ['kodsuz hata metni', { error: 'bir seyler ters gitti' }, 'SWAP_FAILED'],
        ['LCX_REFUSED + tabloda olmayan lcxCode', { error: 'x', code: 'LCX_REFUSED', lcxCode: 'yeni_bir_kod' }, 'SWAP_FAILED'],
    ])('katmanda KALIR: %s', async (_ad, yanit, kod) => {
        swapYaniti = yanit
        const { quote, handlers, state } = await kur()
        await state.sign()
        expect(say('SWAP')).toBe(1)
        expect(state.errorCode).toBe(kod)
        expect(handlers.onExpired).not.toHaveBeenCalled()
        expect(quote.refresh).not.toHaveBeenCalled()
    })

    it.each([
        ['LCX_REQUOTE', { error: 'x', code: 'LCX_REQUOTE' }, 'QUOTE_EXPIRED'],
        ['LCX_QUOTE_MISMATCH', { error: 'x', code: 'LCX_QUOTE_MISMATCH', field: 'amount' }, 'QUOTE_EXPIRED'],
        ['STOCK_GATE metni', { error: 'STOCK_GATE:IP_COUNTRY_ISSUER' }, 'STOCK_GATE'],
    ])('bugunku kapanan kodlar degismez: %s', async (_ad, yanit, kod) => {
        swapYaniti = yanit
        const { quote, handlers, state } = await kur()
        await state.sign()
        expect(handlers.onExpired).toHaveBeenCalledTimes(1)
        expect(handlers.onExpired).toHaveBeenCalledWith({ code: kod })
        expect(quote.refresh).toHaveBeenCalledTimes(1)
        expect(state.errorCode).toBeNull()
    })

    // Sahte place: motorun KENDI kodu kapatir; closesOnRefusal alani olmayan motor (pancake / cow gibi) ayni kodda katmanda kalir.
    it('sahte place PREPARE_REFUSED: LCX motorunda katman kapanir; closesOnRefusal alani olmayan motorda ayni kod katmanda kalir', async () => {
        const kapatan = await kur({ motor: { ...createLcxEngine(), place: vi.fn(async () => ({ ok: false, code: 'PREPARE_REFUSED' })) } })
        await kapatan.state.sign()
        expect(kapatan.handlers.onExpired).toHaveBeenCalledWith({ code: 'PREPARE_REFUSED' })
        expect(kapatan.quote.refresh).toHaveBeenCalledTimes(1)
        const place = vi.fn(async () => ({ ok: false, code: 'NO_ROUTE' }))
        const kalan = await kur({ motor: { ...createLcxEngine(), closesOnRefusal: undefined, place } })
        await kalan.state.sign()
        expect(place).toHaveBeenCalledTimes(1)
        expect(kalan.state.errorCode).toBe('NO_ROUTE')
        expect(kalan.handlers.onExpired).not.toHaveBeenCalled()
        expect(kalan.quote.refresh).not.toHaveBeenCalled()
    })

    it('kaynak: CLOSING_CODES ayni yedi kod; build reddi motordan okunur (closesOnRefusal), ?. ile (alani olmayan motor kirilmaz)', () => {
        const src = yorumsuz(readFileSync(resolve(HERE, 'StockOrderConfirm.vue'), 'utf8'))
        expect(src).toContain("const CLOSING_CODES = new Set(['QUOTE_EXPIRED', 'QUOTE_NOT_FOUND', 'QUOTE_USED', 'ACCOUNT_CHANGED', 'PERMIT_DOMAIN_MISMATCH', 'APPROVAL_REQUIRED', 'STOCK_GATE'])")
        expect(src).toContain('if (CLOSING_CODES.has(code) || eng.value.closesOnRefusal?.(code) === true) {')
    })
})
