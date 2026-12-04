import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { HDNodeWallet, Interface, getAddress } from 'ethers'
import { bootBackground, teardownBackground } from './test-utils/backgroundHarness'
import { createVault, deriveMasterKey, randBytes } from './utils/crypto-utils'
import { derivePrivateAccount } from './utils/privacy/privateAccount'
import { heavyBackgroundTimeouts } from './test-utils/heavyBackgroundTimeouts.js'
import { LCX_STOCK_ROWS_KEY, LCX_STOCK_REFRESH_MAX_AGE_MS } from './utils/lcx/stockRows'
import rwaBuyFx from './utils/lcx/fixtures/rwa-quote-base.json'
import rwaSellFx from './utils/lcx/fixtures/rwa-quote-base-sell.json'
import rwaNativeBuyFx from './utils/lcx/fixtures/rwa-quote-base-native-buy.json'
import settleDoc from './utils/lcx/fixtures/settle-bodies.json'

// Tum background.js'i ayaga kaldiran dosya: yukluyken 15 sn yetmiyor (T28, test-utils/heavyBackgroundTimeouts.js).
heavyBackgroundTimeouts()

// REFERANSSIZ HISSE ARKA PLAN KANCALARI (Gorev 15; spec 5.3): rwaQuoteResponse (teklif anindaki imza kurali, guard blogu, 7 alanli kayit)
// ve lcxStockExecRoute (yurutmede kayit esitligi, tavan, imza icin kullanici onayi). Ag yoktur: LCX istemcisinin teklif / build / hisse
// listesi uclari, ATS / gazsiz yurutuculer, saglayici (yalniz izin okumasi), cuzdanin gonderimi ve kapi taklit edilir. Referanssiz satir
// katmani (tokenizedStocks), yukleyici, teklif eslemesi (mapQuote), unrefGuard.js, teklif kaydi, build dogrulamasi (routerGuard.js:
// GERCEK swapSplit calldata) ve arka plan akisi GERCEKTIR (background.lcxRwaQuote.test.js + background.lcxRwaSwap.test.js deseni).
const flag = vi.hoisted(() => ({ on: true }))
const keep = vi.hoisted(() => ({ client: null }))
const h = vi.hoisted(() => ({
    buildMock: vi.fn(),        // utils/lcx/client fetchLcxBuild
    quoteMock: vi.fn(),        // utils/lcx/client fetchLcxQuote
    stocksMock: vi.fn(),       // utils/lcx/client fetchLcxStocks (yalniz bayat katalog yeniden deneme yolunda beklenir; baska yerde cagrilmamali)
    stablesMock: vi.fn(),      // utils/lcx/client fetchLcxStablecoins
    expected: vi.fn(),         // bugunku (yedek) yol: MultiChainSwapManager#getExpectedOutput
    decimals: vi.fn(),         // MultiChainSwapManager#getTokenDecimals (RWA yolu ZINCIRDEN ondalik OKUMAZ)
    buildSwapCalls: vi.fn(),   // bugunku motor (ATS / gazsiz)
    executeSwap: vi.fn(),      // bugunku motor (normal)
    executeAts: vi.fn(),
    quoteAts: vi.fn(),
    executeSponsored: vi.fn(),
    bundlerToken: vi.fn(),
    sendTx: vi.fn(),           // HDNodeWallet / Wallet #sendTransaction
    providerCall: vi.fn(),     // JsonRpcProvider#call (allowance okumasi)
    balance: vi.fn(),          // MultiChainSwapManager#getTokenBalance (bakiye kapisi)
    gate: vi.fn(),             // ilk alim kapisi, katalog yolu: evaluate({ chainId, outAddress })
    issuerGate: vi.fn(),       // ilk alim kapisi, ihracci yolu: evaluateIssuer({ issuer })
}))
const callOrder = []           // teklif yolundaki cagri sirasi: 'quote' | 'issuerGate'

vi.mock('ethers', async (importOriginal) => {
    const real = await importOriginal()
    real.HDNodeWallet.prototype.sendTransaction = function (...a) { return h.sendTx(...a) }
    real.Wallet.prototype.sendTransaction = function (...a) { return h.sendTx(...a) }
    class FakeProvider {
        constructor(url) { this.url = url }
        call(tx) { return h.providerCall(tx) }
    }
    return { ...real, JsonRpcProvider: FakeProvider, ethers: { ...real.ethers, JsonRpcProvider: FakeProvider } }
})
vi.mock('./utils/lcx/client', async (importOriginal) => {
    keep.client ??= await importOriginal()
    return {
        ...keep.client,
        fetchLcxBuild: (...a) => h.buildMock(...a),
        fetchLcxQuote: (...a) => (callOrder.push('quote'), h.quoteMock(...a)),
        fetchLcxStocks: (...a) => h.stocksMock(...a),
        fetchLcxStablecoins: (...a) => h.stablesMock(...a),
    }
})
vi.mock('./utils/swap', async (importOriginal) => ({
    ...(await importOriginal()),
    MultiChainSwapManager: class {
        getExpectedOutput(...a) { return h.expected(...a) }
        getTokenDecimals(address) { return h.decimals(address) }
        getTokenBalance(...a) { return h.balance(...a) }
        buildSwapCalls(...a) { return h.buildSwapCalls(...a) }
        executeSwap(...a) { return h.executeSwap(...a) }
    },
}))
vi.mock('./utils/atsPaymaster', async (importOriginal) => ({
    ...(await importOriginal()),
    executeAtsTransfer: (...a) => h.executeAts(...a),
    quoteAtsTransfer: (...a) => h.quoteAts(...a),
}))
vi.mock('./utils/smartAccount', async (importOriginal) => ({
    ...(await importOriginal()),
    executeSponsored: (...a) => h.executeSponsored(...a),
}))
vi.mock('./utils/bundlerAuth', async (importOriginal) => ({
    ...(await importOriginal()),
    getBundlerToken: (...a) => h.bundlerToken(...a),
}))
vi.mock('./utils/stockGate/gate', async (importOriginal) => ({
    ...(await importOriginal()),
    createStockGate: () => ({
        evaluate: (...a) => h.gate(...a),
        evaluateIssuer: (...a) => (callOrder.push('issuerGate'), h.issuerGate(...a)),
        evaluateBridgeTarget: async () => ({ ok: true }),
        status: async () => ({ ok: true }),
    }),
}))

const MNEMONIC = 'test test test test test test test test test test test junk'
let A, GIZLI, vault, jwk
beforeAll(async () => {
    const masterKey = await deriveMasterKey('parola-123456', randBytes(32))
    const hd = HDNodeWallet.fromPhrase(MNEMONIC, null, 'm')
    const path1 = "m/44'/60'/0'/0/0"
    A = { key: 'a-1', name: 'Hesap 1', type: 'hd', index: 0, derivationPath: path1, address: hd.derivePath(path1).address }
    vault = await createVault(masterKey, MNEMONIC, A)
    GIZLI = derivePrivateAccount(MNEMONIC, vault, { name: 'Gizli Hesap' })
    vault.privateAccount = GIZLI
    jwk = await crypto.subtle.exportKey('jwk', masterKey)
}, 60000)

// --- Sabitler -------------------------------------------------------------------------------------------------------------
const ROUTER_A = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'
const NATIVE = '0x0000000000000000000000000000000000000000'
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const USDT = getAddress('0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2')
const TSLAC = getAddress('0xb2000000000000000000001e800a7f5189430cD0')
const POOL = getAddress('0x2222222222222222222222222222222222222222')
const OTHER = getAddress('0x4444444444444444444444444444444444444444')
const ATS_QUOTED = { transferFee: '1000', commissionFee: '10' }
// Kullanicinin uyari onayi: '<chainId>:<hisse kucuk harf>:<yon>' (unrefGuard.js unrefAckValue).
const ACK_BUY = '8453:0xb2000000000000000000001e800a7f5189430cd0:buy'
const ACK_SELL = '8453:0xb2000000000000000000001e800a7f5189430cd0:sell'

// Referansli satir: sunucunun /lcx/stocks satiri (background.lcxRwaQuote.test.js ile ayni).
const TSLAC_ROW = {
    chainId: 8453, address: TSLAC, symbol: 'TSLAC', name: 'Tesla (Coinbase Tokenized Stocks)', decimals: 8, issuer: 'coinbase',
    underlying: 'TSLA', category: 'stocks', priceUsd: 388.61280861, priceSource: 'Chainlink Coinbase TSLA on Base',
    priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 252144.395038,
}
const nowSec = () => Math.floor(Date.now() / 1000)
// Referanssiz satir (v2): fiyat yok, gorunen fiyat CoinGecko (marketUsd). Damga KULLANILDIGI ANDA hesaplanir.
const unrefRow = (over = {}) => ({
    ...TSLAC_ROW, priceUsd: null, priceSource: 'market', referenced: false, mode: 'full', marketUsd: 388.6, marketUpdatedAt: nowSec() - 30, ...over,
})
// Liste ayari (sunucunun `unreferenced` nesnesi): depo kaydiyla birlikte saklanir. YOKSA referanssiz satir hic kurulmaz (Gorev 12).
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
const storedRows = (rows = [TSLAC_ROW], unref = null) => ({
    v: 2, fetchedAt: Date.now() - 30_000, asOf: Date.now() - 40_000, usEquitiesOpen: false, rows, ...(unref ? { unref } : {}),
})
const unrefStored = (rowOver = {}) => storedRows([unrefRow(rowOver)], UNREF_CFG)
const clone = (x) => JSON.parse(JSON.stringify(x))

// Sunucunun referanssiz teklif cevabi: Task 1 fiksturu + referans alanlari null + guard blogu (spec 5.3; sozlesme: lcxUnreferenced.js buildGuard).
const GUARD_BUY = {
    v: 1, side: 'buy', usd: 2, capUsd: 1000, maxSlippageBps: 200,
    market: { usd: 388.61, updatedAt: 1795071867 }, devBps: 27, costBps: 27, warnings: [],
}
function unrefify(data, guard) {
    data.rwa.refDeviationBps = null
    data.rwa.referenceIn = null
    data.rwa.referenceOut = null
    data.rwa.maxRefDeviationBps = null
    if (guard) data.guard = clone(guard)
    return data
}
const unrefBuyData = (mutate) => {
    const d = unrefify(clone(rwaBuyFx.data), GUARD_BUY)
    mutate?.(d)
    return d
}
const GUARD_SELL = {
    v: 1, side: 'sell', usd: 1.74, capUsd: 0, maxSlippageBps: 200,
    market: { usd: 388.61, updatedAt: 1795071867 }, devBps: 10, costBps: 10, warnings: [],
}
const unrefSellData = (guard = {}) => unrefify(clone(rwaSellFx.data), { ...GUARD_SELL, ...guard })

// --- Altyapi --------------------------------------------------------------------------------------------------------------
const SWAP_SPLIT_ABI =
    'function swapSplit(address tokenIn, address tokenOut, uint256 totalIn, uint256 minAmountOut, address recipient, uint256 deadline, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] legs) payable returns (uint256 amountOut)'
const router = new Interface([SWAP_SPLIT_ABI])
const erc20 = new Interface(['function approve(address spender, uint256 amount) returns (bool)'])
const approveData = (spender, amount) => erc20.encodeFunctionData('approve', [spender, amount])
function swapCalldata({ tokenIn, tokenOut, totalIn, minAmountOut, recipient = A.address, deadline = BigInt(nowSec() + 300) }) {
    const legs = [{ amountIn: totalIn, hops: [{ family: 2, pool: POOL, tokenIn, tokenOut, aux: 0n }] }]
    return router.encodeFunctionData('swapSplit', [tokenIn, tokenOut, totalIn, minAmountOut, recipient, deadline, legs])
}
// fetchLcxBuild'in dondurdugu { tx, approval }: calldata teklifteki tutarlarla kurulur.
const buildFor = (q) => ({
    tx: {
        to: ROUTER_A,
        data: swapCalldata({ tokenIn: q.tokenIn, tokenOut: q.tokenOut, totalIn: BigInt(q.amountIn), minAmountOut: BigInt(q.minOut) }),
        value: q.tokenIn === NATIVE ? q.amountIn : '0',
    },
    approval: q.tokenIn === NATIVE ? null : { target: ROUTER_A },
})

// Yonler: mesaj yuku + o yonun teklif iskeleti (background.lcxRwaSwap.test.js ile ayni degerler; kayma 0.5 -> minOut floor(amountOut * 9950 / 10000)).
const DIRS = {
    buy: { in: USDC, out: TSLAC, amount: '2', side: 'buy', q: { tokenIn: USDC, tokenOut: TSLAC, amountIn: '2000000', amountOut: '513279', minOut: '510712' } },
    sell: { in: TSLAC, out: USDC, amount: '0.005', side: 'sell', q: { tokenIn: TSLAC, tokenOut: USDC, amountIn: '500000', amountOut: '1741646', minOut: '1732937' } },
}
const rwaQuote = (dir, over = {}) => ({
    kind: 'rwa', quoteId: `q_rwa_${dir}`, chainId: 8453, ...DIRS[dir].q, slippageBps: 50,
    expiresAt: nowSec() + 60, spender: ROUTER_A, ...over,
})
const swapMsg = ({ dir = 'buy', mode = 'normal', lcxQuote, ...over } = {}) => ({
    type: 'SWAP',
    message: {
        index: 0, chainId: 8453, inTokenAddress: DIRS[dir].in, outTokenAddress: DIRS[dir].out, amount: DIRS[dir].amount,
        slippage: 0.5, lcxKind: 'rwa', side: DIRS[dir].side, lcxQuote, ...(mode === 'ats' ? { atsSwap: true, atsQuoted: ATS_QUOTED } : {}), ...over,
    },
})
const feeMsg = (over = {}) => {
    const m = swapMsg(over)
    return { type: 'ATS_SWAP_FEE_QUOTE', message: { ...m.message, atsSwap: true } }
}
// SWAP_QUOTE: Base, USDC -> TSLAC, "2" USDC (alim); sellMsg: TSLAC -> USDC.
const buyMsg = (over = {}) => ({
    type: 'SWAP_QUOTE',
    message: { chainId: 8453, inTokenAddress: USDC, outTokenAddress: TSLAC, amount: '2', slippage: 0.5, lcxKind: 'rwa', side: 'buy', ...over },
})
const sellMsg = (over = {}) => buyMsg({ inTokenAddress: TSLAC, outTokenAddress: USDC, amount: '0.005', side: 'sell', ...over })

let bg
// `rows`: depo kaydi (null: depo bos). Satirlar BELLEKTE degildir: servis isci yeni kalkmis gibi arka plan depodan yukler.
async function boot(signer = A, { privacyFlag, rows = unrefStored() } = {}) {
    const acilis = privacyFlag === 'false' ? A : signer
    vi.stubEnv('VITE_LCX_ENABLED', flag.on ? 'true' : 'false')
    bg = await bootBackground({
        privacyFlag,
        localStore: {
            active_account: acilis, vaults: [structuredClone(vault)], dapps: {}, solana_dapps: {},
            ...(rows ? { [LCX_STOCK_ROWS_KEY]: rows } : {}),
        },
        sessionStore: { sessionMasterKeyJwk: jwk },
    })
    if (acilis !== signer) {
        for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
        bg.localStore.active_account = structuredClone(signer)
    }
}
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)) }
// Servis iscisinin teklif kaydi (bellek): background'un kullandigi modul ornegi boot'tan SONRA alinir (vi.resetModules).
const memory = () => import('./utils/lcx/rwaQuoteMemory')
const remember = async (quoteId, info, now) => (await memory()).rememberRwaQuote(quoteId, info, now)
const recall = async (quoteId) => (await memory()).recallRwaQuote(quoteId)
const cards = () => bg.localStore.current_transactions || []

// 7 alanli referanssiz kayit (unrefGuard.js buildUnrefRecord): teklifle birebir.
const unrefRec = (q, over = {}) => ({
    capUsd: 1000, side: 'buy', quoteId: q.quoteId, amountIn: q.amountIn, amountOut: q.amountOut, minOut: q.minOut, slippageBps: q.slippageBps, ...over,
})
// Teklifi kaydeder (referanssiz alim: ihracci coinbase, hisse, 7 alanli unref) ve build'i o teklife gore calldata'li yapar.
async function seededUnref(dir = 'buy', { unref = {}, record = {}, skipRecord = false } = {}) {
    const q = rwaQuote(dir)
    if (!skipRecord) {
        await remember(q.quoteId, { issuer: 'coinbase', chainId: 8453, stock: TSLAC, side: DIRS[dir].side, unref: unrefRec(q, { side: DIRS[dir].side, ...unref }), ...record })
    }
    h.buildMock.mockImplementation(async () => buildFor(q))
    return q
}

function txResponse(hash, receipt = { status: 1 }) {
    return { hash, wait: vi.fn(async () => receipt) }
}

beforeEach(() => {
    for (const m of Object.values(h)) m.mockReset()
    callOrder.length = 0
    flag.on = true
    h.gate.mockResolvedValue({ ok: true })
    h.issuerGate.mockResolvedValue({ ok: true })
    h.expected.mockResolvedValue({ expectedOutput: '7', estimatedGasFee: { totalCost: '0.001', totalCostUSD: null } })
    h.decimals.mockResolvedValue(18)
    // Liste ucu varsayilan olarak reddeder: yalniz bayat katalog yeniden deneme yolu (depo 60 sn'den eskiyse) onu cagirir.
    h.stocksMock.mockRejectedValue(new Error('list fetch only on the stale-catalog retry path'))
    h.stablesMock.mockResolvedValue(new Map())
    h.quoteMock.mockImplementation(async () => unrefBuyData())
    h.providerCall.mockImplementation(async () => '0x' + '0'.repeat(64)) // izin 0
    h.executeAts.mockResolvedValue({ hash: '0xuserop', txHash: '0xatstx' })
    h.quoteAts.mockResolvedValue({ transferFee: '1000', commissionFee: '10' })
    h.executeSponsored.mockResolvedValue({ hash: '0xsponsored', waitPromise: Promise.resolve({ receipt: { status: 'success', transactionHash: '0xsptx' } }) })
    h.bundlerToken.mockResolvedValue('bundler-token')
    h.buildSwapCalls.mockResolvedValue({ calls: [{ to: OTHER, value: 0n, data: '0x1234' }], meta: {} })
    h.executeSwap.mockResolvedValue({ hash: '0xlegacy', waitPromise: Promise.resolve({ status: 1 }) })
    h.balance.mockResolvedValue(10n ** 30n) // bol bakiye: bakiye kapisi gecer
    let n = 0
    h.sendTx.mockImplementation(async () => txResponse(`0xsent${++n}`))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
    await settle()
    teardownBackground()
    vi.restoreAllMocks()
})

// Hicbir imza / gonderim yapilmadi ve bugunku motor yedek olarak calismadi.
function expectNothingSigned() {
    expect(h.executeAts).not.toHaveBeenCalled()
    expect(h.executeSponsored).not.toHaveBeenCalled()
    expect(h.sendTx).not.toHaveBeenCalled()
    expect(h.bundlerToken).not.toHaveBeenCalled()
    expect(h.buildSwapCalls).not.toHaveBeenCalled()
    expect(h.executeSwap).not.toHaveBeenCalled()
}
// Build istenmedi, imza ve kart yok (alimda kapi build'den ONCE sorulur; bu yuzden kapi burada aranmaz).
async function expectStoppedBeforeBuild() {
    expect(h.buildMock).not.toHaveBeenCalled()
    expectNothingSigned()
    await settle()
    expect(cards()).toHaveLength(0)
}

// ==============================================================================================================================
describe('TEKLIF (rwaQuoteResponse): fetchLcxQuote cagrisi', () => {
    const PARAMS = { kind: 'rwa', chainId: 8453, tokenIn: USDC, tokenOut: TSLAC, amountIn: '2000000', slippageBps: 50 }

    it('yol-secimi: referanssiz satir fetchLcxQuote(params, { v2: true }) ile istenir', async () => {
        await boot(A, { rows: unrefStored() })

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock).toHaveBeenCalledWith(PARAMS, { v2: true })
    })

    it('yol-secimi: referansli satir AYNI nesneyle TEK argumanli cagirir ({ v2: false } ya da undefined ikinci arguman da YASAK)', async () => {
        h.quoteMock.mockImplementation(async () => clone(rwaBuyFx.data))
        await boot(A, { rows: storedRows() })

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock).toHaveBeenCalledWith(PARAMS)
        expect(h.quoteMock.mock.calls[0]).toHaveLength(1)
    })

    it('basari: res.data.unref gosterimi, lcxQuote guard/unref tasimaz, kayit tam 7 alan, ilk alim kapisi teklifden ONCE', async () => {
        await boot()

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(res.data.unref).toEqual({
            side: 'buy', capUsd: 1000, market: { usd: 388.61, updatedAt: 1795071867 }, devBps: 27, costBps: 27, warnings: [],
        })
        expect(res.data).not.toHaveProperty('guard')
        expect(res.data.lcxQuote).not.toHaveProperty('guard')
        expect(res.data.lcxQuote).not.toHaveProperty('unref')
        const quoteId = res.data.lcxQuote.quoteId
        expect(quoteId).toBe(rwaBuyFx.data.quote.quoteId)

        const rec = await recall(quoteId)
        expect(rec).toEqual({
            issuer: 'coinbase', chainId: 8453, stock: TSLAC, side: 'buy',
            unref: { capUsd: 1000, side: 'buy', quoteId, amountIn: '2000000', amountOut: '513279', minOut: '510712', slippageBps: 50 },
        })
        expect(Object.keys(rec.unref)).toHaveLength(7)
        // KAPI AG CAGRISINDAN ONCE: LCX'e hicbir sey gitmeden karar verilmis olmali.
        expect(callOrder.indexOf('issuerGate')).toBeGreaterThan(-1)
        expect(callOrder.indexOf('issuerGate')).toBeLessThan(callOrder.indexOf('quote'))
        expect(h.issuerGate.mock.invocationCallOrder[0]).toBeLessThan(h.quoteMock.mock.invocationCallOrder[0])
        expect(h.expected).not.toHaveBeenCalled()
        expect(h.decimals).not.toHaveBeenCalled()
    })

    it('referansli teklif (guard yok, sayisal refDeviationBps): bugunku yol; data.unref yok, kayitta unref yok', async () => {
        h.quoteMock.mockImplementation(async () => clone(rwaBuyFx.data))
        await boot(A, { rows: storedRows() })

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(res.data).not.toHaveProperty('unref')
        const rec = await recall(res.data.lcxQuote.quoteId)
        expect(rec).toEqual({ issuer: 'coinbase', chainId: 8453, stock: TSLAC, side: 'buy' })
        expect(rec).not.toHaveProperty('unref')
    })

    it('satis: referanssiz satir v2 ile istenir; guard tavani 0 (tavan yok) kabul, kayit satis yonlu', async () => {
        h.quoteMock.mockImplementation(async () => unrefSellData())
        await boot()

        const res = await bg.call(sellMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledWith(
            { kind: 'rwa', chainId: 8453, tokenIn: TSLAC, tokenOut: USDC, amountIn: '500000', slippageBps: 50 }, { v2: true },
        )
        expect(res.data.unref).toMatchObject({ side: 'sell', capUsd: 0 })
        expect(h.issuerGate).not.toHaveBeenCalled() // satis kapidan gecmez
        const rec = await recall(res.data.lcxQuote.quoteId)
        expect(rec.unref).toEqual({
            capUsd: 0, side: 'sell', quoteId: res.data.lcxQuote.quoteId, amountIn: '500000', amountOut: '1741646', minOut: '1732937', slippageBps: 50,
        })
    })

    it('satis tavani: stable CIKIS tarafindan (6 ondalik) hesaplanir; 1741646 ham = 1.74 USDC > 1 USD -> LCX_UNREF_CAP, kayit yok', async () => {
        h.quoteMock.mockImplementation(async () => unrefSellData({ capUsd: 1 }))
        await boot()

        const res = await bg.call(sellMsg())

        expect(res).toEqual({ error: 'LCX_UNREF_CAP', code: 'LCX_UNREF_CAP' })
        expect(await recall(rwaSellFx.data.quote.quoteId)).toBeNull()
    })
})

describe('TEKLIF: imza tablosu (guard + refDeviationBps) ve tavan', () => {
    const UNAVAILABLE = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' }

    it('guard + gecerli blok -> referanssiz rejim (refDeviationBps sayisal olsa da): data.unref ve kayit var', async () => {
        h.quoteMock.mockImplementation(async () => unrefBuyData((d) => { d.rwa.refDeviationBps = -26.66 }))
        await boot()

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(res.data.unref.capUsd).toBe(1000)
        expect((await recall(res.data.lcxQuote.quoteId)).unref).toBeDefined()
    })

    it.each([
        ['referanssiz satir', unrefStored],
        ['referansli satir', () => storedRows()],
    ])('guard yok + sayisal refDeviationBps (%s) -> referansli rejim: data.unref ve kayitta unref yok', async (_ad, rows) => {
        h.quoteMock.mockImplementation(async () => clone(rwaBuyFx.data))
        await boot(A, { rows: rows() })

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(res.data).not.toHaveProperty('unref')
        expect(await recall(res.data.lcxQuote.quoteId)).not.toHaveProperty('unref')
    })

    it.each([
        ['guard yok, refDeviationBps null', (d) => { delete d.guard }],
        ['guard yok, refDeviationBps dize', (d) => { delete d.guard; d.rwa.refDeviationBps = '41.05' }],
        ['guard null', (d) => { d.guard = null }],
        ['guard surumu 2', (d) => { d.guard.v = 2 }],
        ['guard yonu satis', (d) => { d.guard.side = 'sell' }],
        ['alimda market null', (d) => { d.guard.market = null }],
        ['alimda uyari dolu', (d) => { d.guard.warnings = ['band'] }],
        ['guard kayma siniri teklif kaymasindan dar (49 < 50)', (d) => { d.guard.maxSlippageBps = 49 }],
    ])('gecersiz guard / imza kurali: %s -> LCX_UNAVAILABLE, kayit yok', async (_ad, mutate) => {
        h.quoteMock.mockImplementation(async () => unrefBuyData(mutate))
        await boot()

        const res = await bg.call(buyMsg())

        expect(res).toEqual(UNAVAILABLE)
        expect(await recall(rwaBuyFx.data.quote.quoteId)).toBeNull()
        // Ret admitUnrefQuote'tan geldi (LCX teklifi alindi, unref logu yazildi), catch-all'dan degil.
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(console.warn).toHaveBeenCalledWith('lcx rwa quote unref refused', 'LCX_UNAVAILABLE')
    })

    it('satir referansli ama cevap referanssiz (refDeviationBps null, guard yok) -> LCX_UNAVAILABLE, kayit yok', async () => {
        h.quoteMock.mockImplementation(async () => unrefBuyData((d) => { delete d.guard }))
        await boot(A, { rows: storedRows() })

        const res = await bg.call(buyMsg())

        expect(res).toEqual(UNAVAILABLE)
        expect(h.quoteMock).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rwa' })) // tek argumanli yol
        expect(h.quoteMock.mock.calls[0]).toHaveLength(1)
        expect(await recall(rwaBuyFx.data.quote.quoteId)).toBeNull()
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(console.warn).toHaveBeenCalledWith('lcx rwa quote unref refused', 'LCX_UNAVAILABLE')
    })

    // Spec 5.3: KARARI CEVAP VERIR, katalog satiri degil. Referansli satira gelen cevap referanssiz ve guard blogu gecerliyse teklif
    // referanssiz rejimle kabul edilir (v2 isareti yok: satir referansli), kayit unref tasir ve imza onaysiz gitmez.
    it('referansli-satir-gecerli-blok: referansli satir + referanssiz cevap + gecerli guard -> referanssiz rejim; onaysiz SWAP LCX_UNREF_ACK', async () => {
        h.quoteMock.mockImplementation(async () => unrefBuyData((d) => { d.quote.expiresAt = nowSec() + 100 }))
        await boot(A, { rows: storedRows() })

        const res = await bg.call(buyMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock.mock.calls[0]).toHaveLength(1) // v2 secenegi yok: satir referansli
        expect(res.data.unref).toEqual({
            side: 'buy', capUsd: 1000, market: { usd: 388.61, updatedAt: 1795071867 }, devBps: 27, costBps: 27, warnings: [],
        })
        const lcxQuote = res.data.lcxQuote
        expect((await recall(lcxQuote.quoteId)).unref).toBeDefined()

        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))
        const refused = await bg.call(swapMsg({ lcxQuote }))

        expect(refused).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        await expectStoppedBeforeBuild()
    })

    it('alim tavani: 1001 USDC (tavan 1000) -> LCX_UNREF_CAP ve kayit yok; tam 1000 gecer', async () => {
        const amount = (usd) => (mutate) => unrefBuyData((d) => {
            d.quote.input.amount = `${usd}000000`
            d.guard.usd = usd
            mutate?.(d)
        })
        h.quoteMock.mockImplementation(async () => amount(1001)())
        await boot()

        const over = await bg.call(buyMsg({ amount: '1001' }))

        expect(over).toEqual({ error: 'LCX_UNREF_CAP', code: 'LCX_UNREF_CAP' })
        expect(await recall(rwaBuyFx.data.quote.quoteId)).toBeNull()
        expect(console.warn).toHaveBeenCalledWith('lcx rwa quote unref refused', 'LCX_UNREF_CAP')

        h.quoteMock.mockImplementation(async () => amount(1000)())
        const exact = await bg.call(buyMsg({ amount: '1000' }))

        expect(exact.success).toBe(true)
        expect(exact.data.lcxQuote.amountIn).toBe('1000000000')
        expect((await recall(exact.data.lcxQuote.quoteId)).unref.amountIn).toBe('1000000000')
    })

    it('native odeme + guard -> LCX_UNAVAILABLE (referanssiz hissede odeme stable olmali), kayit yok', async () => {
        h.quoteMock.mockImplementation(async () => unrefify(clone(rwaNativeBuyFx.data), GUARD_BUY))
        await boot()

        const res = await bg.call(buyMsg({ inTokenAddress: '0x0', amount: '0.0006' }))

        expect(res).toEqual(UNAVAILABLE)
        expect(await recall(rwaNativeBuyFx.data.quote.quoteId)).toBeNull()
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(console.warn).toHaveBeenCalledWith('lcx rwa quote unref refused', 'LCX_UNAVAILABLE')
    })

    it('Gizli Hesap imzacisi -> LCX_UNAVAILABLE; fetchLcxQuote, kapi ve kayit yok', async () => {
        await boot(GIZLI, { privacyFlag: 'false' })
        expect(bg.localStore.active_account.key).toBe(GIZLI.key)

        const res = await bg.call(buyMsg())

        expect(res).toEqual(UNAVAILABLE)
        expect(h.quoteMock).not.toHaveBeenCalled()
        expect(h.issuerGate).not.toHaveBeenCalled()
        expect(await recall(rwaBuyFx.data.quote.quoteId)).toBeNull()
    })
})

// BAYAT KATALOG BAYRAGI (final inceleme cli-catalog-engine-1): depodaki eski kayit TSLAC'i hala referansli sayar, LCX ise referansi dusurmus.
// Isaretsiz (v1) satis no_reference_price ile reddedilir; SATIS (cikti stable) v2 isaretiyle TAM BIR KEZ yeniden istenir ve ikinci cevap ilk
// cevapmis gibi islenir (rejimi cevap belirler: guard, 7 alanli kayit, onay). Alim asla yeniden denenmez. Ayni redde liste tazelemesi
// (refreshLcxStockRows, Hisseler sekmesinin 60 sn kurali) beklenmeden baslar: depodaki bayrak iyilesir.
describe('TEKLIF: bayat katalog bayragi -- satis no_reference_price reddinde v2 ile bir kez yeniden denenir', () => {
    const SELL_PARAMS = { kind: 'rwa', chainId: 8453, tokenIn: TSLAC, tokenOut: USDC, amountIn: '500000', slippageBps: 50 }
    const refusal = (code) => new keep.client.LcxRefusalError(code)
    // Depo kaydi 10 gun once yazildi (TSLAC referansli): tazeleme onu bayat bulur ve listeyi agdan ister.
    const staleRefRows = () => ({ ...storedRows(), fetchedAt: Date.now() - 10 * 86_400_000 })
    // Agdan gelen guncel liste: TSLAC artik referanssiz ve sell_only.
    const healedList = () => ({ usEquitiesOpen: false, asOf: Date.now() - 1000, rows: [unrefRow({ mode: 'sell_only' })], unref: UNREF_CFG })
    const freshSell = () => {
        const d = unrefSellData()
        d.quote.expiresAt = nowSec() + 100
        return d
    }

    it('referansli satir + satis + v1 reddi: ikinci cagri { v2: true } (ilki TEK argumanli); referanssiz rejim, onaysiz SWAP LCX_UNREF_ACK; tazeleme bir kez, bayrak iyilesir', async () => {
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockImplementationOnce(async () => freshSell())
        h.stocksMock.mockImplementation(async () => healedList())
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(sellMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(2)
        expect(h.quoteMock.mock.calls[0]).toEqual([SELL_PARAMS])
        expect(h.quoteMock.mock.calls[1]).toEqual([SELL_PARAMS, { v2: true }])
        expect(res.data.unref).toMatchObject({ side: 'sell', capUsd: 0 })
        const lcxQuote = res.data.lcxQuote
        expect((await recall(lcxQuote.quoteId)).unref).toBeDefined()
        await settle()
        expect(h.stocksMock).toHaveBeenCalledTimes(1)

        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))
        const refused = await bg.call(swapMsg({ dir: 'sell', lcxQuote }))
        expect(refused).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        await expectStoppedBeforeBuild()

        // Tazelenen liste satiri referanssiz yapti: sonraki satis dogrudan v2 ile istenir, yeniden deneme ve yeni tazeleme yok.
        h.quoteMock.mockClear()
        h.quoteMock.mockImplementation(async () => freshSell())
        const again = await bg.call(sellMsg())
        expect(again.success).toBe(true)
        expect(h.quoteMock.mock.calls).toEqual([[SELL_PARAMS, { v2: true }]])
        await settle()
        expect(h.stocksMock).toHaveBeenCalledTimes(1)
    })

    // Tazelemenin yas kurali Hisseler sekmesininkiyle AYNI ortak sabittir (stockRows.js LCX_STOCK_REFRESH_MAX_AGE_MS, 60 sn): varsayilan depo
    // kaydi 30 sn yasinda oldugu icin yeniden deneme olur ama liste agdan istenmez (her satis reddinde /lcx/stocks istegi olmaz).
    it('varsayilan depo kaydi (30 sn, 60 sn kuralindan taze): yeniden deneme olur, liste ucu CAGRILMAZ', async () => {
        expect(LCX_STOCK_REFRESH_MAX_AGE_MS).toBe(60_000)
        const stored = storedRows()
        expect(Date.now() - stored.fetchedAt).toBeLessThan(LCX_STOCK_REFRESH_MAX_AGE_MS)
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockImplementationOnce(async () => freshSell())
        await boot(A, { rows: stored })

        const res = await bg.call(sellMsg())

        expect(res.success).toBe(true)
        expect(h.quoteMock.mock.calls).toEqual([[SELL_PARAMS], [SELL_PARAMS, { v2: true }]])
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })

    // Bulgu (F4 incelemesi, kucuk 2): liste tazelemesi basarisiz (liste ucu reddetmeye devam eder) ve depo 10 gunluk REFERANSLI kayitta kalir.
    // Yeniden denenen teklifin SWAP'i dogru satis onayiyla yine gecer: yurutme katalogdaki satir bayragina degil teklif kaydina bakar.
    it('liste tazelemesi basarisiz, katalog hala referansli: yeniden denenen teklifin SWAP i satis onayiyla gecer; build bir kez o quoteId ile', async () => {
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockImplementationOnce(async () => freshSell())
        const stale = staleRefRows()
        await boot(A, { rows: stale })

        const res = await bg.call(sellMsg())
        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(2)
        const lcxQuote = res.data.lcxQuote
        await settle()
        expect(h.stocksMock).toHaveBeenCalledTimes(1) // tazeleme denendi ve basarisiz oldu
        expect(bg.localStore[LCX_STOCK_ROWS_KEY].fetchedAt).toBe(stale.fetchedAt) // depo hala bayat, referansli kayit

        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))
        const done = await bg.call(swapMsg({ dir: 'sell', lcxQuote, unrefAck: ACK_SELL }))
        expect(done.success).toBe(true)
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock.mock.calls[0][0]).toMatchObject({ quoteId: lcxQuote.quoteId })
    })

    it('ALIM yeniden denenmez: ayni red tek cagri, red aynen doner; tazeleme yok', async () => {
        h.quoteMock.mockRejectedValue(refusal('no_reference_price'))
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(buyMsg())

        expect(res).toMatchObject({ code: 'LCX_REFUSED', lcxCode: 'no_reference_price' })
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })

    it('satista alinan token native: tek cagri, red aynen doner; tazeleme yok', async () => {
        h.quoteMock.mockRejectedValue(refusal('no_reference_price'))
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(sellMsg({ outTokenAddress: NATIVE }))

        expect(res).toMatchObject({ code: 'LCX_REFUSED', lcxCode: 'no_reference_price' })
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock.mock.calls[0]).toHaveLength(1)
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })

    it('ilk red baska kod (insufficient_liquidity): tek cagri, red aynen doner; tazeleme yok', async () => {
        h.quoteMock.mockRejectedValue(refusal('insufficient_liquidity'))
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(sellMsg())

        expect(res).toMatchObject({ code: 'LCX_REFUSED', lcxCode: 'insufficient_liquidity' })
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })

    it('ikinci cagri reddedilir: IKINCI red doner, kayit yok; tazeleme bir kez', async () => {
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockRejectedValueOnce(refusal('no_route'))
        h.stocksMock.mockImplementation(async () => healedList())
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(sellMsg())

        expect(res).toMatchObject({ code: 'LCX_REFUSED', lcxCode: 'no_route' })
        expect(h.quoteMock).toHaveBeenCalledTimes(2)
        expect(h.quoteMock.mock.calls[1]).toEqual([SELL_PARAMS, { v2: true }])
        expect(await recall(rwaSellFx.data.quote.quoteId)).toBeNull()
        await settle()
        expect(h.stocksMock).toHaveBeenCalledTimes(1)
    })

    it('ikinci cagri ulasilamaz: LCX_UNAVAILABLE, kayit yok; tazeleme bir kez', async () => {
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockRejectedValueOnce(new keep.client.LcxUnavailableError('timeout'))
        h.stocksMock.mockImplementation(async () => healedList())
        await boot(A, { rows: staleRefRows() })

        const res = await bg.call(sellMsg())

        expect(res).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expect(h.quoteMock).toHaveBeenCalledTimes(2)
        expect(await recall(rwaSellFx.data.quote.quoteId)).toBeNull()
        await settle()
        expect(h.stocksMock).toHaveBeenCalledTimes(1)
    })

    it('referanssiz satir (zaten v2) no_reference_price ile reddedilir: tek cagri (dongu yok), red aynen doner; tazeleme yok', async () => {
        h.quoteMock.mockRejectedValue(refusal('no_reference_price'))
        await boot(A, { rows: { ...unrefStored(), fetchedAt: Date.now() - 10 * 86_400_000 } })

        const res = await bg.call(sellMsg())

        expect(res).toMatchObject({ code: 'LCX_REFUSED', lcxCode: 'no_reference_price' })
        expect(h.quoteMock.mock.calls).toEqual([[SELL_PARAMS, { v2: true }]])
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })

    it('gizli mod acikken (aktif hesap Gizli Hesap, mesaj normal hesapla): yeniden deneme olur ama /lcx/stocks tazelemesi YOK', async () => {
        h.quoteMock.mockRejectedValueOnce(refusal('no_reference_price')).mockImplementationOnce(async () => freshSell())
        await boot(GIZLI, { privacyFlag: 'false', rows: staleRefRows() })
        expect(bg.localStore.active_account.key).toBe(GIZLI.key)

        const res = await bg.call(sellMsg({ account: structuredClone(A) }))

        expect(res.success).toBe(true)
        expect(h.quoteMock).toHaveBeenCalledTimes(2)
        await settle()
        expect(h.stocksMock).not.toHaveBeenCalled()
    })
})

// ==============================================================================================================================
describe('YURUTME (lcxStockExecRoute): SWAP, imza icin kullanici onayi', () => {
    it.each(['normal', 'ats'])('onay dogru (%s): imza gider', async (mode) => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ mode, lcxQuote: q, unrefAck: ACK_BUY }))

        expect(res).toEqual({ success: true, hash: mode === 'ats' ? '0xuserop' : '0xsent2' })
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.issuerGate).toHaveBeenCalledWith({ issuer: 'coinbase' })
        if (mode === 'ats') expect(h.executeAts).toHaveBeenCalledTimes(1)
        else expect(h.sendTx).toHaveBeenCalledTimes(2) // onay + takas
    })

    // Uretimde motorun place'i HEP atsSwap: true gonderir (lcxEngine.js): tablo iki kipte de kosar (ATS yurutucusu, sponsorlu yurutucu ve
    // build cagrilmaz: expectStoppedBeforeBuild).
    const ACK_REFUSALS = [
        ['onay yok', undefined],
        ['onay bos', ''],
        ['baska yon', ACK_SELL],
        ['baska zincir', '1:0xb2000000000000000000001e800a7f5189430cd0:buy'],
        ['baska hisse', '8453:0x5555555555555555555555555555555555555555:buy'],
        ['buyuk harfli hisse', '8453:0xB2000000000000000000001E800A7F5189430CD0:buy'],
        ['checksum yazimli hisse', `8453:${TSLAC}:buy`],
        ['dize olmayan', { v: ACK_BUY }],
    ]
    it.each(['normal', 'ats'].flatMap((mode) => ACK_REFUSALS.map(([ad, ack]) => [mode, ad, ack])))('%s kip, %s -> LCX_UNREF_ACK; build, imza ve kart yok', async (mode, _ad, unrefAck) => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ mode, lcxQuote: q, unrefAck }))

        expect(res).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        await expectStoppedBeforeBuild()
    })

    it('gazsiz kip (gasToken, Base gazsiz zincir): onaysiz -> LCX_UNREF_ACK; sponsorlu yurutucu, ATS ve build yok', async () => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ lcxQuote: q, gasToken: USDC, bundlerBase: 'https://bundler.test' }))

        expect(res).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        await expectStoppedBeforeBuild()
    })

    it('satis: onay yon basinadir (alim onayi satisi gecirmez); satis onayi gecer', async () => {
        await boot()
        const q = await seededUnref('sell')

        const refused = await bg.call(swapMsg({ dir: 'sell', lcxQuote: q, unrefAck: ACK_BUY }))
        expect(refused).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        await expectStoppedBeforeBuild()

        const res = await bg.call(swapMsg({ dir: 'sell', lcxQuote: q, unrefAck: ACK_SELL }))
        expect(res.success).toBe(true)
        expect(h.issuerGate).not.toHaveBeenCalled() // satis kapidan gecmez
    })

    it('kapi kapali + yanlis onay -> STOCK_GATE:<neden> (kapi onaydan ONCE); build ve imza yok', async () => {
        h.issuerGate.mockResolvedValue({ ok: false, reason: 'IP_COUNTRY_ISSUER' })
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ lcxQuote: q, unrefAck: 'yanlis' }))

        expect(res).toEqual({ error: 'STOCK_GATE:IP_COUNTRY_ISSUER' })
        expect(h.issuerGate).toHaveBeenCalledWith({ issuer: 'coinbase' })
        await expectStoppedBeforeBuild()
    })

    it('kayit yok ya da 130001 ms yasli -> LCX_REQUOTE (onay olsa da); build ve imza yok', async () => {
        await boot()
        const q = await seededUnref('buy', { skipRecord: true })

        const none = await bg.call(swapMsg({ lcxQuote: q, unrefAck: ACK_BUY }))
        expect(none).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })

        await remember(q.quoteId, {
            issuer: 'coinbase', chainId: 8453, stock: TSLAC, side: 'buy', unref: unrefRec(q),
        }, Date.now() - 130_001)
        const old = await bg.call(swapMsg({ lcxQuote: q, unrefAck: ACK_BUY }))
        expect(old).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })
        await expectStoppedBeforeBuild()
    })

    it('referansli kayit: unrefAck yok sayilir (yok ya da cop deger), imza bugunku gibi gider', async () => {
        await boot()
        const q = rwaQuote('buy')
        await remember(q.quoteId, { issuer: 'coinbase', chainId: 8453, stock: TSLAC, side: 'buy' })
        h.buildMock.mockImplementation(async () => buildFor(q))

        const none = await bg.call(swapMsg({ lcxQuote: q }))
        const junk = await bg.call(swapMsg({ lcxQuote: q, unrefAck: 'cop' }))

        expect(none.success).toBe(true)
        expect(junk.success).toBe(true)
    })

    it('kayit tuketilmez: ayni SWAP iki kez gecer (130 sn icinde tekrar ayni sinirdadir)', async () => {
        await boot()
        const q = await seededUnref('buy')

        const first = await bg.call(swapMsg({ lcxQuote: q, unrefAck: ACK_BUY }))
        const second = await bg.call(swapMsg({ lcxQuote: q, unrefAck: ACK_BUY }))

        expect(first.success).toBe(true)
        expect(second.success).toBe(true)
        expect(h.buildMock).toHaveBeenCalledTimes(2)
    })

    it('gidis-donus: SWAP_QUOTE ile yazilan kayit, ayni teklifle SWAP yurutmesinden onayla gecer', async () => {
        h.quoteMock.mockImplementation(async () => unrefBuyData((d) => { d.quote.expiresAt = nowSec() + 100 }))
        await boot()
        const quoted = await bg.call(buyMsg())
        expect(quoted.success).toBe(true)
        const lcxQuote = quoted.data.lcxQuote
        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))

        const refused = await bg.call(swapMsg({ lcxQuote }))
        const res = await bg.call(swapMsg({ lcxQuote, unrefAck: ACK_BUY }))

        expect(refused).toEqual({ error: 'LCX_UNREF_ACK', code: 'LCX_UNREF_ACK' })
        expect(res.success).toBe(true)
        expect(h.buildMock).toHaveBeenCalledTimes(1)
    })
})

describe('YURUTME: kayit esitligi ve tavan (ele gecirilmis pencere zincir ustu tabani gevsetemez)', () => {
    it.each([
        ['minOut', 'minOut', { minOut: '1' }],
        ['slippageBps', 'slippageBps', { slippageBps: 2000 }],
        ['amountIn', 'amountIn', { amountIn: '2000001' }],
        ['amountOut', 'amountOut', { amountOut: '513280' }],
    ])('SWAP, onayli: lcxQuote.%s kayittan farkli -> LCX_QUOTE_MISMATCH field %s; build ve imza yok', async (_ad, field, patch) => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ lcxQuote: { ...q, ...patch }, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field })
        await expectStoppedBeforeBuild()
    })

    it('ATS kipi, onayli: lcxQuote.minOut kayittan farkli -> LCX_QUOTE_MISMATCH field minOut; ATS, sponsorlu yurutucu ve build yok', async () => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ mode: 'ats', lcxQuote: { ...q, minOut: '1' }, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field: 'minOut' })
        await expectStoppedBeforeBuild()
    })

    // Kayit ANAHTARI varsa denetim calisir (degerin dogrulugu degil): bozuk / falsy deger checkUnrefExec'te kapali-basarisiz reddedilir.
    it.each([null, false, 0, ''])('kayitta unref anahtari var ama degeri %j -> LCX_QUOTE_MISMATCH field lcxQuote (onayli da olsa); build ve imza yok', async (bad) => {
        await boot()
        const q = await seededUnref('buy', { record: { unref: bad } })
        expect(Object.hasOwn(await recall(q.quoteId), 'unref')).toBe(true)

        const res = await bg.call(swapMsg({ lcxQuote: q, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field: 'lcxQuote' })
        await expectStoppedBeforeBuild()
    })

    it('pencere tabani %20 ye gevsetti (slippage 20, minOut = floor(amountOut * 0.8), slippageBps 2000): LCX_QUOTE_MISMATCH minOut; build yok', async () => {
        await boot()
        const q = await seededUnref('buy')
        const relaxed = { ...q, minOut: String((BigInt(q.amountOut) * 8000n) / 10000n), slippageBps: 2000 }

        const res = await bg.call(swapMsg({ lcxQuote: relaxed, slippage: 20, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field: 'minOut' })
        await expectStoppedBeforeBuild()
    })

    it('mesajdaki tutar kayittan farkli (amount 2.000001 USDC) -> LCX_QUOTE_MISMATCH amountIn; build yok', async () => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ lcxQuote: q, amount: '2.000001', unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field: 'amountIn' })
        await expectStoppedBeforeBuild()
    })

    it("'02000000' (basinda sifirli ayni tutar) kayit kontrolunden gecer: sahte ret uretmez", async () => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(swapMsg({ lcxQuote: { ...q, amountIn: '02000000' }, unrefAck: ACK_BUY }))

        expect(res.success).toBe(true)
    })

    it.each(['normal', 'ats'])('%s kip: kayit tavani 1 USD, alim 2 USDC -> LCX_UNREF_CAP; build ve imza yok', async (mode) => {
        await boot()
        const q = await seededUnref('buy', { unref: { capUsd: 1 } })

        const res = await bg.call(swapMsg({ mode, lcxQuote: q, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_UNREF_CAP', code: 'LCX_UNREF_CAP' })
        await expectStoppedBeforeBuild()
    })

    it('odeme-tokeni-degisimi (kilit): pencere teklifi USDT ye cevirir, kayit odeme tokenini SAKLAMAZ; build dogrulamasi (verifyLcxSwapTx) LCX_TX_MISMATCH tokenIn ile durdurur', async () => {
        await boot()
        const q = await seededUnref('buy') // build sahtesi ASIL teklifin (USDC) calldata'sini dondurur
        const swapped = { ...q, tokenIn: USDT } // ayni quoteId, ayni ham tutar, tutarli USDT teklifi

        const res = await bg.call(swapMsg({ lcxQuote: swapped, inTokenAddress: USDT, unrefAck: ACK_BUY }))

        expect(res).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'tokenIn' })
        expect(h.balance).toHaveBeenCalledWith(USDT, A.address) // bakiye kapisi build'den once USDT ile gecti
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expectNothingSigned()
    })
})

describe('YURUTME: ATS_SWAP_FEE_QUOTE (imza uretmez: onay istenmez, kayit esitligi gecerli)', () => {
    it('onaysiz gecer: build istenmez, quoteAtsTransfer [approve, yer tutucu takas] ile cagrilir', async () => {
        await boot()
        // usdIn: 10 -> maker olasi degil: beklenen standIn (12 sicrama x 400 bin) T14 sonrasi da 4_800_000n kalir.
        const q = { ...(await seededUnref('buy')), usdIn: 10 }

        const res = await bg.call(feeMsg({ lcxQuote: q }))

        expect(res).toMatchObject({ success: true, transferFee: '1000', estimated: true })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(h.quoteAts.mock.calls[0][0].calls).toEqual([
            { to: USDC, value: 0n, data: approveData(ROUTER_A, 2_000_000n) },
            { to: ROUTER_A, value: 0n, data: '0x', lcxGas: { standIn: 4_800_000n } },
        ])
        expectNothingSigned()
    })

    // Spec 4.4.6: "20 onizleme sifir build" her dosyada ve her girdi biciminde ayrica dogrulanir (burada referanssiz alim: kayit esitligi + tavan her onizlemede, build hic).
    it('20 onizleme sifir build', async () => {
        await boot()
        // usdIn: 10 -> maker olasi degil: beklenen standIn (12 sicrama x 400 bin) T14 sonrasi da 4_800_000n kalir.
        const q = { ...(await seededUnref('buy')), usdIn: 10 }

        for (let i = 0; i < 20; i += 1) {
            expect(await bg.call(feeMsg({ lcxQuote: q })), `onizleme ${i}`).toMatchObject({ success: true, transferFee: '1000', estimated: true })
        }

        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).toHaveBeenCalledTimes(20)
        // quoteAtsTransfer sahtesine tanimlayici ULASTI (bir katman { to, value, data } a cevirseydi sessizce kaybolurdu); learnedTotal anahtari yok.
        for (const [arg] of h.quoteAts.mock.calls) {
            expect(arg.calls).toEqual([
                { to: USDC, value: 0n, data: approveData(ROUTER_A, 2_000_000n) },
                { to: ROUTER_A, value: 0n, data: '0x', lcxGas: { standIn: 4_800_000n } },
            ])
            expect(Object.keys(arg.calls.at(-1).lcxGas)).toEqual(['standIn'])
        }
        expect(h.providerCall).toHaveBeenCalledTimes(20) // izin her onizlemede zincirden okunur
        expect(h.stocksMock).not.toHaveBeenCalled() // yalniz bayat katalog yeniden deneme yolunda beklenir: burada taze
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it("amountOut '513280' -> { success:false, code: LCX_QUOTE_MISMATCH, field: 'amountOut' }; build ve quoteAtsTransfer yok", async () => {
        await boot()
        const q = await seededUnref('buy')

        const res = await bg.call(feeMsg({ lcxQuote: { ...q, amountOut: '513280' } }))

        expect(res).toEqual({ success: false, error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH', field: 'amountOut' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).not.toHaveBeenCalled()
    })

    it('tavan asildi -> { success:false, code: LCX_UNREF_CAP }; kapi kapaliysa STOCK_GATE once gelir', async () => {
        await boot()
        const q = await seededUnref('buy', { unref: { capUsd: 1 } })

        const capped = await bg.call(feeMsg({ lcxQuote: q }))
        expect(capped).toEqual({ success: false, error: 'LCX_UNREF_CAP', code: 'LCX_UNREF_CAP' })

        h.issuerGate.mockResolvedValue({ ok: false, reason: 'IP_COUNTRY_ISSUER' })
        const gated = await bg.call(feeMsg({ lcxQuote: q }))
        expect(gated).toEqual({ success: false, error: 'STOCK_GATE:IP_COUNTRY_ISSUER', code: 'STOCK_GATE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).not.toHaveBeenCalled()
    })
})

// KIRPILMIS KAYMA (final inceleme tests-1): kullanicinin kaymasi %5 (500 bps), sunucu LCX'e en fazla guard.maxSlippageBps (200) gonderir.
// Teklif LCX'in uyguladigi kaymayi (200) ve ona bagli tabani (floor(amountOut * 9800 / 10000)) tasir; kayit 200 saklar. Yurutme ve ATS ucret
// teklifi kullanicinin kaymasiyla (5) gelir: kayit esitligi lcxQuote ile kurulur (istegin kaymasi degil) ve build teklifin kaymasini (200) ister.
describe('kirpilmis kayma: kullanici %5, sunucu 200 bps -- teklif, ATS ucret teklifi ve SWAP gecer', () => {
    const clamp = (d) => {
        d.quote.expiresAt = nowSec() + 100
        const minOut = String((BigInt(d.quote.output.amount) * 9800n) / 10000n)
        // Kaynak son teklifin quote'udur (build parametresi ve calldata en az ciktisi); blok ayni degerleri tasir.
        d.quote.slippageBps = 200
        d.quote.output.minimumAmount = minOut
        d.rwa.slippageBps = 200
        d.rwa.minOut = minOut
        return d
    }

    it.each([
        ['buy', () => unrefBuyData(clamp), buyMsg, ACK_BUY],
        ['sell', () => clamp(unrefSellData()), sellMsg, ACK_SELL],
    ])('%s: kayit slippageBps 200; ATS_SWAP_FEE_QUOTE (onizleme, build yok) ve SWAP (kayma 5, ayni lcxQuote, onay) gecer; SWAP build i slippageBps 200 ile', async (dir, data, quoteMsg, ack) => {
        h.quoteMock.mockImplementation(async () => data())
        await boot()

        const quoted = await bg.call(quoteMsg({ slippage: 5 }))

        expect(quoted.success).toBe(true)
        expect(h.quoteMock.mock.calls[0][0].slippageBps).toBe(500)
        const lcxQuote = quoted.data.lcxQuote
        expect(lcxQuote.slippageBps).toBe(200)
        expect(lcxQuote.minOut).toBe(String((BigInt(lcxQuote.amountOut) * 9800n) / 10000n))
        expect((await recall(lcxQuote.quoteId)).unref.slippageBps).toBe(200)
        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))

        const fee = await bg.call(feeMsg({ dir, lcxQuote, slippage: 5, unrefAck: ack }))
        expect(fee).toMatchObject({ success: true, transferFee: '1000', estimated: true })

        const res = await bg.call(swapMsg({ dir, lcxQuote, slippage: 5, unrefAck: ack }))
        expect(res.success).toBe(true)

        // Yalniz SWAP build eder (ATS ucret teklifi onizlemedir, build istemez): tek build, o da teklifin kaymasiyla (200).
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        for (const [arg] of h.buildMock.mock.calls) expect(arg).toMatchObject({ quoteId: lcxQuote.quoteId, slippageBps: 200 })
    })
})

// T15 (spec 4.2.3 ve 5.4 madde 3): REFERANSSIZ zincir uctan uca (HIMSC alis, kullanici %20 = 2000 bps; sunucu LCX'e en fazla 200 gonderir ve
// LCX 200 yankilar/uygular: yeniden teklif tetiklenmez). GERCEK oturtma dongusu (fetchLcxQuote, v2) kayitli LCX cevabiyla kosar, yalniz HTTP
// sahtedir. Kayitli 115 govdesi `data.guard` TASIMAZ (guard blogunu bizim sunucumuz `?v=2` cevabina ekler) ve rwa.refDeviationBps null'dir:
// isUnreferencedQuote true olur ve admitUnrefQuote guard'siz cevabi SWAP_QUOTE'ta LCX_UNAVAILABLE ile reddeder. Bu yuzden sahte sunucu
// kopyaya expiresAt'i ve (yukaridaki GUARD_BUY kalibiyla) guard blogunu yazar; bant, sunucu kiskaciyla gonderilen bps'e gore min(gonderilen, 200).
// Bantta olmayan bps istenirse `misses`e yazar ve 500 doner (yanlis zincir sessiz gecmez).
describe('SWAP RWA: oturtma uctan uca (kayitli zincir, referanssiz)', () => {
    const HIMSC = getAddress('0xB20000000000000000000043a599976181Bcf336')
    const ACK_HIMSC_BUY = '8453:0xb20000000000000000000043a599976181bcf336:buy'
    const GUARD_HIMSC = {
        v: 1, side: 'buy', usd: 100, capUsd: 1000, maxSlippageBps: 200,
        market: { usd: 388.61, updatedAt: 1795071867 }, devBps: 27, costBps: 27, warnings: [],
    }

    it('gosterilen = zorlanan = calldata: referanssiz', async () => {
        const c = settleDoc.cases['rwa-himsc-unref-buy-u2000']
        const seen = []
        const misses = []
        const fetchImpl = vi.fn(async (_url, init) => {
            const sent = JSON.parse(init.body)
            seen.push(sent.slippageBps)
            const asked = Math.min(sent.slippageBps, c.serverClampBps)
            const file = c.tape[String(asked)]
            if (!file) {
                misses.push(asked)
                return { status: 500, ok: false, json: async () => ({ success: false }) }
            }
            const d = clone(settleDoc.bodies[file].data)
            d.quote.expiresAt = nowSec() + 60
            d.guard = clone(GUARD_HIMSC)
            return { status: 200, ok: true, json: async () => ({ success: true, kind: sent.kind, data: d }) }
        })
        await boot(A, { rows: storedRows([unrefRow({ address: HIMSC, symbol: 'HIMSC', underlying: 'HIMS' })], UNREF_CFG) })
        keep.client._resetLcxCaches() // keep.client ilk boot'tan sonra dolar
        h.quoteMock.mockImplementation((sent, opts) => keep.client.fetchLcxQuote(sent, { fetchImpl, ...opts }))

        const msg = { chainId: 8453, inTokenAddress: USDC, outTokenAddress: HIMSC, amount: '100', slippage: 20, lcxKind: 'rwa', side: 'buy' }
        const quoted = await bg.call({ type: 'SWAP_QUOTE', message: msg })

        // Tek cagri: sunucu kullanicinin 2000'ini 200'e kistirir, LCX 200 yankilar ve uygular (tetik yok).
        expect(quoted.success).toBe(true)
        expect(misses).toEqual([])
        expect(seen).toEqual([2000])
        const lcxQuote = quoted.data.lcxQuote
        expect(lcxQuote).toMatchObject({ kind: 'rwa', slippageBps: 200, minOut: '629179940' })
        expect(quoted.data.minimumReceived).toBe('6.2917994')

        // Calldata en az ciktisi gosterilen (lcxQuote.minOut): imza gider; build TEK kez ve 200 ile istenir.
        h.buildMock.mockImplementation(async () => buildFor(lcxQuote))
        const swapMessage = { type: 'SWAP', message: { index: 0, ...msg, lcxQuote, unrefAck: ACK_HIMSC_BUY } }
        const res = await bg.call(swapMessage)

        expect(res.success).toBe(true)
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'rwa', quoteId: lcxQuote.quoteId, recipient: A.address, slippageBps: 200 })
        expect(seen).toEqual([2000]) // yurutme LCX'e yeni teklif sormadi

        // Zemin tam lcxQuote.minOut: bir birim bile gevsek calldata LCX_TX_MISMATCH(minOut) ile reddedilir, hicbir sey gonderilmez.
        h.sendTx.mockClear()
        h.buildMock.mockImplementation(async () => ({
            ...buildFor(lcxQuote),
            tx: {
                ...buildFor(lcxQuote).tx,
                data: swapCalldata({ tokenIn: lcxQuote.tokenIn, tokenOut: lcxQuote.tokenOut, totalIn: BigInt(lcxQuote.amountIn), minAmountOut: BigInt(lcxQuote.minOut) - 1n }),
            },
        }))
        const loose = await bg.call(swapMessage)

        expect(loose).toMatchObject({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'minOut' })
        expect(h.sendTx).not.toHaveBeenCalled()
    })
})
