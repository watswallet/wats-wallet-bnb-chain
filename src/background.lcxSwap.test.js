import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { HDNodeWallet, Interface, AbiCoder, MaxUint256, getAddress, formatUnits, parseUnits } from 'ethers'
import { bootBackground, teardownBackground } from './test-utils/backgroundHarness'
import { createVault, deriveMasterKey, randBytes } from './utils/crypto-utils'
import { derivePrivateAccount } from './utils/privacy/privateAccount'
import { heavyBackgroundTimeouts } from './test-utils/heavyBackgroundTimeouts.js'
import { LcxUnavailableError, LcxRefusalError } from './utils/lcx/client'
import { LCX_ROUTERS } from './utils/lcx/routerGuard'
import { readFileSync } from 'node:fs'
import { lcxGasCap, lcxMaxTotalGas, lcxSendFallback, lcxPreviewGas, parseLcxGasHint } from './utils/lcx/gas'
import { ATS_OP_ABOVE_TX_CAP, ATS_PREVIEW_ON_SEND } from './utils/atsPaymaster'
import { KAPI_SONUCU } from './test-utils/kapiSonucu.js'
import { blokGovdesi, yorumsuz } from './test-utils/kaynakTarama.js'
import { resolveTxError } from './utils/txErrors'
import { BSTOCKS } from './data/bStocks'
import { RETIRED_BSTOCKS } from './data/bStocksRetired'
import { XSTOCKS } from './data/xStocks'
import { RETIRED_XSTOCKS } from './data/xStocksRetired'
import { ATS_SALE_ATS } from './utils/atsSaleConfig'
import stableQuote from './utils/lcx/fixtures/stable-quote-base-usdc-usdt.json'
import settleDoc from './utils/lcx/fixtures/settle-bodies.json'
import makerFx from './utils/lcx/fixtures/maker-builds-arbitrum.json'

// Tum background.js'i ayaga kaldiran dosya: yukluyken 15 sn yetmiyor (T28, test-utils/heavyBackgroundTimeouts.js).
heavyBackgroundTimeouts()

// SWAP ve ATS_SWAP_FEE_QUOTE LCX DALI (Bolum 1, Gorev 7). Imza yolu: her ret / uyusmazlik yolunda HICBIR imza ya da
// gonderim fonksiyonu (executeAtsTransfer, executeSponsored, cuzdanin sendTransaction'i, bundler token imzasi) cagrilmaz
// ve bugunku motor (buildSwapCalls / executeSwap) YEDEK olarak calismaz.
//
// Ag yoktur: LCX istemcisinin build ucu, ATS / gazsiz yurutuculer, saglayici (yalniz izin okumasi) ve cuzdanin gonderimi
// taklit edilir. Teklif eslemesi (calls.js), build dogrulamasi (routerGuard.js), cagri listesi ve arka plan akisi
// GERCEKTIR. Hata siniflari GERCEK siniflardir: istemci bir kez alinip saklanir (bkz. background.lcxQuote.test.js).
//
// T12 (gonderim tarafi gaz): cuzdanin sendTransaction'i gibi estimateGas'i da taklit edilir (h.estimateGas: ipucu / maker yolunda
// swap oncesi tahmin). Eklenen bloklar: gonderim yolu secimi (lcxSendPath), swap.gas ipucu ve lcxGas tanimlayicisi, tavan kurali ve
// sirasi, duz hesap gasLimit'i, K37 (tahmin revert: onay gonderildiyse kodsuz hata, gonderilmediyse route_not_executable) ve
// K25 esleme (ATS_OP_ABOVE_TX_CAP -> too_large_for_block; gonderim sonrasi isareti tasiyan hata eslenmez, K47).
//
// T13 (kart ve sayim kurali; ogrenen taban yazma tarafi): imzadan once ret (prepareLcxSwap donmeden firlayan LcxExecError, K25 dahil) kart
// birakmaz ve sayilmaz; hazirlik sonrasi hatalar kart ve sayimi korur; ucret tavani asimi ogrenen tabana yazilir ve servis isci
// yeniden baslamasindan sag cikar (dosyanin sonundaki dort describe).
//
// T14 (makerSwap satiri, gercek fikstur): T12'nin maker senaryolari (gazsiz maker_unsupported, ATS tavani, EOA gasLimit, CALL_EXCEPTION) bu dosyada
// GERCEK Arbitrum build'leri ve GERCEK korumayla tekrarlanir (utils/lcx/fixtures/maker-builds-arbitrum.json; sistem saati build'in deadline'indan 299 sn
// once sabitlenir); varsayilan maker listesi uretim yoluna ulasir (Base, usdIn'li ve usdIn'siz onizleme) ve build'siz onizlemenin usdIn / tokenIn
// tesisati sinanir (L5 describe'inin sonu ve dosyanin sonundaki iki describe).
const flag = vi.hoisted(() => ({ on: true }))
const keep = vi.hoisted(() => ({ client: null }))
const h = vi.hoisted(() => ({
    buildMock: vi.fn(),        // utils/lcx/client fetchLcxBuild
    quoteMock: vi.fn(),        // utils/lcx/client fetchLcxQuote (yurutmede ASLA cagrilmamali)
    stablesMock: vi.fn(),      // utils/lcx/client fetchLcxStablecoins (yurutmede ASLA cagrilmamali)
    decimals: vi.fn(),         // MultiChainSwapManager#getTokenDecimals
    buildSwapCalls: vi.fn(),   // bugunku motor (ATS / gazsiz)
    executeSwap: vi.fn(),      // bugunku motor (normal)
    executeAts: vi.fn(),
    quoteAts: vi.fn(),
    executeSponsored: vi.fn(),
    bundlerToken: vi.fn(),
    sendTx: vi.fn(),           // HDNodeWallet / Wallet #sendTransaction
    estimateGas: vi.fn(),      // HDNodeWallet / Wallet #estimateGas (duz hesap: ipucu / maker yolunda swap oncesi tahmin)
    providerCall: vi.fn(),     // JsonRpcProvider#call (allowance okumasi)
    balance: vi.fn(),          // MultiChainSwapManager#getTokenBalance (bakiye kapisi + MAX artigi)
    gate: vi.fn(),
    saleQuote: vi.fn(),        // utils/atsSale fetchAtsSaleQuote (satis motoru)
    saleExec: vi.fn(),         // utils/atsSale executeAtsSale (satis motoru)
}))

vi.mock('ethers', async (importOriginal) => {
    const real = await importOriginal()
    real.HDNodeWallet.prototype.sendTransaction = function (...a) { return h.sendTx(...a) }
    real.Wallet.prototype.sendTransaction = function (...a) { return h.sendTx(...a) }
    // Sahte olmasa wallet.estimateGas gercek (agsiz) saglayiciya gider ve TypeError firlatirdi: kural (c) yanlis nedenle yesil olurdu.
    real.HDNodeWallet.prototype.estimateGas = function (...a) { return h.estimateGas(...a) }
    real.Wallet.prototype.estimateGas = function (...a) { return h.estimateGas(...a) }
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
        fetchLcxQuote: (...a) => h.quoteMock(...a),
        fetchLcxStablecoins: (...a) => h.stablesMock(...a),
    }
})
vi.mock('./utils/swap', async (importOriginal) => ({
    ...(await importOriginal()),
    MultiChainSwapManager: class {
        getTokenDecimals(address) { return h.decimals(address) }
        getTokenBalance(...a) { return h.balance(...a) }
        buildSwapCalls(...a) { return h.buildSwapCalls(...a) }
        executeSwap(...a) { return h.executeSwap(...a) }
    },
}))
vi.mock('./utils/atsSale', async (importOriginal) => ({
    ...(await importOriginal()),
    fetchAtsSaleQuote: (...a) => h.saleQuote(...a),
    executeAtsSale: (...a) => h.saleExec(...a),
    saleGaslessClient: () => ({ sahte: true }),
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
// Ilk alim kapisi agdan okunan kural tablosuna baglidir; bu dosya LCX dalini olcer: kapi her zaman ok.
vi.mock('./utils/stockGate/gate', async (importOriginal) => ({
    ...(await importOriginal()),
    createStockGate: () => ({
        evaluate: (...a) => h.gate(...a),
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

let bg
// session: servis isciligi yeniden baslamasini taklit eder (onceki bootun bg.sessionStore kopyasi; bootBackground modulleri sifirladigindan
// bellek bos, chrome.storage.session aynasi dolu dogar).
async function boot(signer = A, { privacyFlag, session } = {}) {
    // privacyFlag 'false': arka plan acilista Gizli Hesap'i genel hesaba geri alir; imzaci acilistan SONRA yazilir
    // (bkz. background.lcxQuote.test.js).
    const acilis = privacyFlag === 'false' ? A : signer
    vi.stubEnv('VITE_LCX_ENABLED', flag.on ? 'true' : 'false')
    bg = await bootBackground({
        privacyFlag,
        localStore: { active_account: acilis, vaults: [structuredClone(vault)], dapps: {}, solana_dapps: {} },
        sessionStore: { sessionMasterKeyJwk: jwk, ...session },
    })
    if (acilis !== signer) {
        for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
        bg.localStore.active_account = structuredClone(signer)
    }
}
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)) }

// --- Sabitler ve sentetik LCX verisi --------------------------------------------------------------------------------
const ROUTER_A = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const NATIVE = '0x0000000000000000000000000000000000000000'
const BASE_USDC = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')
const BASE_WETH = getAddress('0x4200000000000000000000000000000000000006')
const ETH_USDT = getAddress('0xdac17f958d2ee523a2206206994597c13d831ec7')
const ETH_USDC = getAddress('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')
const BSC_USDT = '0x55d398326f99059fF775485246999027B3197955'
const POOL = getAddress('0x2222222222222222222222222222222222222222')
const OTHER = getAddress('0x4444444444444444444444444444444444444444')
const MAX_HEX = MaxUint256.toString(16)

const SWAP_SPLIT_ABI =
    'function swapSplit(address tokenIn, address tokenOut, uint256 totalIn, uint256 minAmountOut, address recipient, uint256 deadline, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] legs) payable returns (uint256 amountOut)'
const router = new Interface([SWAP_SPLIT_ABI])
const erc20 = new Interface(['function approve(address spender, uint256 amount) returns (bool)'])
const approveData = (spender, amount) => erc20.encodeFunctionData('approve', [spender, amount])
const allowanceReply = (v) => AbiCoder.defaultAbiCoder().encode(['uint256'], [v])
const nowSec = () => Math.floor(Date.now() / 1000)

// Base: 2 USDC -> WETH. amountIn = 2 * 10^6 (USDC 6 ondalik). Fikstur (quote-base-usdc-weth): MIN_OUT = floor(AMOUNT_OUT * 0.995).
const AMOUNT_IN = 2_000_000n
const AMOUNT_OUT = 1_109_639_748_685_926n
const MIN_OUT = 1_104_091_549_942_496n

// hops: TEK bacakta N ayni sicrama (T12 tavan kurali testleri; varsayilan 1: eski pinler lcxGas: null kalir).
function swapCalldata({ hops = 1, ...over } = {}) {
    const a = {
        tokenIn: BASE_USDC, tokenOut: BASE_WETH, totalIn: AMOUNT_IN, minAmountOut: MIN_OUT,
        recipient: A.address, deadline: BigInt(nowSec() + 300), ...over,
    }
    const legs = [{ amountIn: a.totalIn, hops: Array.from({ length: hops }, () => ({ family: 2, pool: POOL, tokenIn: a.tokenIn, tokenOut: a.tokenOut, aux: 0n })) }]
    return router.encodeFunctionData('swapSplit', [a.tokenIn, a.tokenOut, a.totalIn, a.minAmountOut, a.recipient, a.deadline, legs])
}
// chainId: 8453 disindaki satirlar build({ chainId }) + SAYI chainId ile kurulur (to / approval o agin router'i). chainId ve gas swapCalldata'ya
// gecmez; gas yalniz tanimliysa tx.gas olur (null dahil).
const build = ({ chainId = 8453, to = LCX_ROUTERS[chainId], value = '0', approval = { target: LCX_ROUTERS[chainId] }, gas, ...over } = {}) => ({
    tx: { to, data: swapCalldata(over), value, ...(gas !== undefined ? { gas } : {}) },
    approval,
})
const lcxQuote = (over = {}) => ({
    kind: 'swap', quoteId: 'q_test_1', chainId: 8453, tokenIn: BASE_USDC, tokenOut: BASE_WETH,
    amountIn: AMOUNT_IN.toString(), amountOut: AMOUNT_OUT.toString(), minOut: MIN_OUT.toString(), slippageBps: 50,
    expiresAt: nowSec() + 60, spender: ROUTER_A, ...over,
})
const ATS_QUOTED = { transferFee: '1000', commissionFee: '10' }
const swapMsg = ({ mode = 'normal', ...over } = {}) => ({
    type: 'SWAP',
    message: {
        index: 0, chainId: 8453, inTokenAddress: BASE_USDC, outTokenAddress: BASE_WETH, amount: '2', slippage: 0.5,
        lcxQuote: lcxQuote(), ...(mode === 'ats' ? { atsSwap: true, atsQuoted: ATS_QUOTED } : {}),
        ...(mode === 'gasless' ? { gasToken: BASE_USDC, bundlerBase: 'https://bundler.test' } : {}),
        ...over,
    },
})
const feeMsg = (over = {}) => ({ type: 'ATS_SWAP_FEE_QUOTE', message: { ...swapMsg().message, atsSwap: true, ...over } })
const MODES = ['ats', 'gasless', 'normal']

const LEGACY_CALLS = [{ to: OTHER, value: 0n, data: '0x1234' }]

// Normal yol gonderimi: her gonderim siraya yazilir, makbuz beklemesi de.
let order
function txResponse(hash, receipt = { status: 1 }) {
    return { hash, wait: vi.fn(async () => { order.push(`wait:${hash}`); return receipt }) }
}

beforeEach(() => {
    for (const m of Object.values(h)) m.mockReset()
    flag.on = true
    order = []
    h.gate.mockResolvedValue({ ok: true })
    h.decimals.mockImplementation(async (address) => {
        const a = String(address).toLowerCase()
        return [BASE_USDC, ETH_USDT, ETH_USDC, BSC_USDT].some((t) => t.toLowerCase() === a) ? 6 : 18
    })
    h.buildMock.mockImplementation(async () => build())
    h.providerCall.mockImplementation(async () => allowanceReply(0n))
    h.executeAts.mockResolvedValue({ hash: '0xuserop', txHash: '0xatstx' })
    h.quoteAts.mockResolvedValue({ transferFee: '1000', commissionFee: '10' })
    h.executeSponsored.mockResolvedValue({ hash: '0xsponsored', waitPromise: Promise.resolve({ receipt: { status: 'success', transactionHash: '0xsptx' } }) })
    h.bundlerToken.mockResolvedValue('bundler-token')
    h.buildSwapCalls.mockResolvedValue({ calls: LEGACY_CALLS, meta: {} })
    h.executeSwap.mockResolvedValue({ hash: '0xlegacy', waitPromise: Promise.resolve({ status: 1 }) })
    // Varsayilan: bol bakiye (kapi gecer, MAX artigi kirpmasi devreye girmez).
    h.balance.mockResolvedValue(10n ** 30n)
    h.saleQuote.mockRejectedValue(new Error('sale quote down'))
    let n = 0
    h.sendTx.mockImplementation(async (req) => {
        n += 1
        const hash = `0xsent${n}`
        order.push(`send:${hash}`)
        return txResponse(hash)
    })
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
    expect(h.saleExec).not.toHaveBeenCalled()
}
const cards = () => bg.localStore.current_transactions || []

describe('SWAP: LCX dali uc yurutme yolu', () => {
    it('1. lcxQuote + atsSwap: build {kind, quoteId, recipient, slippageBps}; executeAtsTransfer [approve(router, amountIn), takas] opKind swap', async () => {
        await boot()

        const res = await bg.call(swapMsg({ mode: 'ats' }))

        expect(res).toEqual({ success: true, hash: '0xuserop' })
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'swap', quoteId: 'q_test_1', recipient: A.address, slippageBps: 50 })
        expect(h.executeAts).toHaveBeenCalledTimes(1)
        const arg = h.executeAts.mock.calls[0][0]
        const b = await h.buildMock.mock.results[0].value
        expect(arg.calls).toEqual([
            { to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) },
            { to: ROUTER_A, value: 0n, data: b.tx.data },
        ])
        expect(arg.opKind).toBe('swap')
        expect(arg.chainId).toBe(8453)
        expect(arg.quoted).toEqual(ATS_QUOTED)
        expect(typeof arg.privateKey).toBe('string')
        expect(typeof arg.rpcUrl).toBe('string')
        for (const cb of ['onProgress', 'onUserOp', 'onRelayed']) expect(typeof arg[cb], cb).toBe('function')
        // Izin zincirden, hesap adresi + router icin okundu.
        expect(h.providerCall).toHaveBeenCalledTimes(1)
        expect(getAddress(h.providerCall.mock.calls[0][0].to)).toBe(BASE_USDC)
        // Bugunku motor ve diger yollar calismadi.
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
        expect(h.executeSwap).not.toHaveBeenCalled()
        expect(h.executeSponsored).not.toHaveBeenCalled()
        expect(h.sendTx).not.toHaveBeenCalled()
        expect(h.quoteMock).not.toHaveBeenCalled()
        await settle()
        expect(cards()[0].status).toBe('success')
    })

    it('1b. imzalanan takas cagrisi build in calldata sini aynen, adresini ise SABIT router dan alir (tx.to yansitilmaz)', async () => {
        const b = build({ to: ROUTER_A.toLowerCase() })
        h.buildMock.mockResolvedValue(b)
        await boot()

        await bg.call(swapMsg({ mode: 'ats' }))

        const swapCall = h.executeAts.mock.calls[0][0].calls.at(-1)
        expect(swapCall).toEqual({ to: LCX_ROUTERS[8453], value: 0n, data: b.tx.data })
        expect(swapCall.to).toBe(ROUTER_A)
        for (const c of h.executeAts.mock.calls[0][0].calls) expect(c.data.toLowerCase()).not.toContain(MAX_HEX)
    })

    it('2. gazsiz (gasToken): executeSponsored ayni calls ile; bundler token bugunku gibi', async () => {
        await boot()

        const res = await bg.call(swapMsg({ mode: 'gasless' }))

        expect(res).toEqual({ success: true, hash: '0xsponsored' })
        expect(h.executeSponsored).toHaveBeenCalledTimes(1)
        const arg = h.executeSponsored.mock.calls[0][0]
        const b = await h.buildMock.mock.results[0].value
        expect(arg.calls).toEqual([
            { to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) },
            { to: ROUTER_A, value: 0n, data: b.tx.data },
        ])
        expect(arg).toMatchObject({ chainId: 8453, gasToken: BASE_USDC, bundlerBase: 'https://bundler.test', bundlerToken: 'bundler-token' })
        expect(h.bundlerToken).toHaveBeenCalledTimes(1)
        expect(h.executeAts).not.toHaveBeenCalled()
        expect(h.sendTx).not.toHaveBeenCalled()
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
        await settle()
        expect(cards()[0].status).toBe('success')
    })

    it('3. normal yol: once onay gonderilir ve makbuzu beklenir, sonra takas {to, data, value}; kart processing -> success', async () => {
        await boot()

        const res = await bg.call(swapMsg())

        expect(res).toEqual({ success: true, hash: '0xsent2' })
        const b = await h.buildMock.mock.results[0].value
        expect(h.sendTx).toHaveBeenCalledTimes(2)
        expect(h.sendTx.mock.calls[0][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) })
        expect(h.sendTx.mock.calls[1][0]).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })
        // Onayin makbuzu takas gonderilmeden ONCE beklendi.
        expect(order.slice(0, 3)).toEqual(['send:0xsent1', 'wait:0xsent1', 'send:0xsent2'])
        expect(h.executeSwap).not.toHaveBeenCalled()
        expect(h.executeAts).not.toHaveBeenCalled()
        expect(h.executeSponsored).not.toHaveBeenCalled()

        await settle()
        const statuses = bg.chrome.storage.local.set.mock.calls
            .map(([o]) => o.current_transactions?.[0])
            .filter(Boolean)
            .map((c) => c.status)
        const i = statuses.indexOf('processing')
        expect(i).toBeGreaterThan(-1)
        expect(statuses.lastIndexOf('success')).toBeGreaterThan(i)
        expect(cards()[0]).toMatchObject({ status: 'success', meta: { txHash: '0xsent2', type: 'Swap', chainId: 8453 } })
    })

    it('3b. normal yol: takas zincirde revert (CALL_EXCEPTION + makbuz) -> kart ONCHAIN_FAILED', async () => {
        let n = 0
        h.sendTx.mockImplementation(async () => {
            n += 1
            if (n === 1) return txResponse('0xapprove')
            return {
                hash: '0xswap',
                wait: async () => { throw Object.assign(new Error('reverted'), { code: 'CALL_EXCEPTION', receipt: { status: 0 } }) },
            }
        })
        await boot()

        const res = await bg.call(swapMsg())

        expect(res).toEqual({ success: true, hash: '0xswap' })
        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: 'ONCHAIN_FAILED' } })
    })

    it('3c. normal yol: onay zincirde dustu (makbuz status 0) -> takas GONDERILMEZ, ONCHAIN_FAILED (yanit + kart)', async () => {
        h.sendTx.mockImplementation(async () => txResponse('0xapprove', { status: 0 }))
        await boot()

        const res = await bg.call(swapMsg())

        expect(res).toEqual({ error: 'ONCHAIN_FAILED', code: 'ONCHAIN_FAILED' })
        expect(h.sendTx).toHaveBeenCalledTimes(1)
        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: 'ONCHAIN_FAILED' } })
    })

    it('3d. normal yol: onay revert i ethers biciminde (CALL_EXCEPTION + makbuz firlatir) -> ayni ONCHAIN_FAILED, takas yok', async () => {
        h.sendTx.mockImplementation(async () => ({
            hash: '0xapprove',
            wait: async () => { throw Object.assign(new Error('reverted'), { code: 'CALL_EXCEPTION', receipt: { status: 0 } }) },
        }))
        await boot()

        const res = await bg.call(swapMsg())

        expect(res).toEqual({ error: 'ONCHAIN_FAILED', code: 'ONCHAIN_FAILED' })
        expect(h.sendTx).toHaveBeenCalledTimes(1)
    })

    it('R25a. normal yol, Ethereum USDT, izin 1: approve(0) -> bekle -> approve(amountIn) -> bekle -> takas, bu sirayla', async () => {
        const amountIn = 5_000_000n
        const b = build({ tokenIn: ETH_USDT, tokenOut: ETH_USDC, totalIn: amountIn, minAmountOut: 4_900_000n })
        h.buildMock.mockResolvedValue(b)
        h.providerCall.mockResolvedValue(allowanceReply(1n))
        await boot()

        const res = await bg.call(swapMsg({
            chainId: 1, inTokenAddress: ETH_USDT, outTokenAddress: ETH_USDC, amount: '5',
            lcxQuote: lcxQuote({ chainId: 1, tokenIn: ETH_USDT, tokenOut: ETH_USDC, amountIn: amountIn.toString(), amountOut: '4924000', minOut: '4900000' }),
        }))

        expect(res).toEqual({ success: true, hash: '0xsent3' })
        expect(h.sendTx.mock.calls.map(([req]) => req)).toEqual([
            { to: ETH_USDT, value: 0n, data: approveData(LCX_ROUTERS[1], 0n) },
            { to: ETH_USDT, value: 0n, data: approveData(LCX_ROUTERS[1], amountIn) },
            { to: LCX_ROUTERS[1], value: 0n, data: b.tx.data },
        ])
        expect(order.slice(0, 5)).toEqual(['send:0xsent1', 'wait:0xsent1', 'send:0xsent2', 'wait:0xsent2', 'send:0xsent3'])
        expect(h.executeAts).not.toHaveBeenCalled()
        expect(h.executeSponsored).not.toHaveBeenCalled()
    })

    it('native girdi (Base ETH -> USDC): onay yok, izin okunmaz, takas value === amountIn', async () => {
        const amountIn = 1_000_000_000_000_000n
        h.buildMock.mockResolvedValue(build({ tokenIn: NATIVE, tokenOut: BASE_USDC, totalIn: amountIn, minAmountOut: 1_000n, value: amountIn.toString(), approval: null }))
        await boot()

        const res = await bg.call(swapMsg({
            inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001',
            lcxQuote: lcxQuote({ tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: amountIn.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE }),
        }))

        expect(res).toEqual({ success: true, hash: '0xsent1' })
        expect(h.providerCall).not.toHaveBeenCalled()
        expect(h.sendTx).toHaveBeenCalledTimes(1)
        expect(h.sendTx.mock.calls[0][0].value).toBe(amountIn)
        expect(h.sendTx.mock.calls[0][0].to).toBe(ROUTER_A)
        // Native bakiye motorun native bicimiyle (ZeroAddress -> provider.getBalance) ve hesap adresiyle okundu.
        expect(h.balance).toHaveBeenCalledWith(NATIVE, A.address)
    })
})

describe('SWAP: LCX ret / uyusmazlik yollarinda hicbir sey imzalanmaz', () => {
    it.each(MODES)('4. build alicisi farkli -> LCX_TX_MISMATCH field recipient (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()

        const res = await bg.call(swapMsg({ mode }))

        expect(res).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'recipient' })
        expectNothingSigned()
        expect(h.providerCall).not.toHaveBeenCalled()
        await settle()
        // Imzadan once ret hayalet kart birakmaz (T13); i18n niyeti kartsiz da sabittir: kod hala bir cumleye eslenir.
        expect(cards()).toEqual([])
        expect(resolveTxError('LCX_TX_MISMATCH')).not.toBe('transactionStatus.errors.generic')
    })

    it.each(MODES)('5. build onay hedefi Permit2 -> LCX_TX_MISMATCH field approval (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ approval: { target: PERMIT2 } }))
        await boot()

        const res = await bg.call(swapMsg({ mode }))

        expect(res).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'approval' })
        expectNothingSigned()
    })

    it.each(MODES)('5b. build tx i baska bir adrese gidiyor -> LCX_TX_MISMATCH field to (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ to: OTHER }))
        await boot()

        const res = await bg.call(swapMsg({ mode }))

        expect(res).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'to' })
        expectNothingSigned()
    })

    it.each(['QUOTE_EXPIRED', 'price_moved', 'stale', 'store_unavailable'])('6. fetchLcxBuild LcxRefusalError(%s) -> LCX_REQUOTE, gonderim yok, yedek yok', async (code) => {
        h.buildMock.mockRejectedValue(new LcxRefusalError(code))
        await boot()

        for (const mode of MODES) {
            const res = await bg.call(swapMsg({ mode }))
            expect(res, mode).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })
        }
        expectNothingSigned()
        await settle()
        // Imzadan once ret: uc modun hicbiri kart birakmaz (T13).
        expect(cards()).toEqual([])
    })

    it('6b. baska LCX reddi -> LCX_UNAVAILABLE + lcxCode; LcxUnavailableError -> LCX_UNAVAILABLE; ikisinde de YEDEK yok', async () => {
        await boot()

        h.buildMock.mockRejectedValue(new LcxRefusalError('use_rwa'))
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'use_rwa' })
        h.buildMock.mockRejectedValue(new LcxUnavailableError('timeout'))
        expect(await bg.call(swapMsg())).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expect(await bg.call(swapMsg({ mode: 'gasless' }))).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expectNothingSigned()
    })

    it.each(MODES)('7. mesajin tutari lcxQuote.amountIn den farkli -> LCX_QUOTE_MISMATCH, fetchLcxBuild cagrilmaz (%s)', async (mode) => {
        await boot()

        const res = await bg.call(swapMsg({ mode, amount: '3' }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('7b. token / zincir / kayma farki da LCX_QUOTE_MISMATCH; build cagrilmaz', async () => {
        await boot()

        for (const over of [{ outTokenAddress: BASE_USDC, inTokenAddress: BASE_WETH }, { slippage: 0.3 }, { lcxQuote: lcxQuote({ chainId: 1 }) }, { lcxQuote: 'q' }]) {
            const res = await bg.call(swapMsg({ mode: 'ats', ...over }))
            expect(res.code, JSON.stringify(over)).toBe('LCX_QUOTE_MISMATCH')
        }
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('7c. teklifin suresi dolmus (expiresAt gecmis) -> LCX_REQUOTE, build cagrilmaz', async () => {
        await boot()

        const res = await bg.call(swapMsg({ mode: 'ats', lcxQuote: lcxQuote({ expiresAt: nowSec() - 1 }) }))

        expect(res).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('7d. LCX bayragi kapali + lcxQuote -> LCX_UNAVAILABLE, build cagrilmaz, bugunku motor da calismaz', async () => {
        flag.on = false
        await boot()

        const res = await bg.call(swapMsg({ mode: 'ats' }))

        expect(res).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('7e. katalog hissesi (bStock satis) ve emekli bStock + lcxQuote -> LCX_QUOTE_MISMATCH, build cagrilmaz', async () => {
        await boot()

        for (const stock of [BSTOCKS[0].address, RETIRED_BSTOCKS[0].address]) {
            const res = await bg.call(swapMsg({
                mode: 'ats', chainId: 56, inTokenAddress: stock, outTokenAddress: BSC_USDT, amount: '1', slippage: 1,
                lcxQuote: lcxQuote({ chainId: 56, tokenIn: getAddress(stock), tokenOut: BSC_USDT, amountIn: '1000000000000000000', slippageBps: 100 }),
            }))
            expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        }
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('7f. TON agi + lcxQuote -> LCX_QUOTE_MISMATCH (TON takas motoruna gidilmez)', async () => {
        await boot()

        const res = await bg.call(swapMsg({ chainId: -239 }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('izin okunamadi: hicbir sey imzalanmaz, yedek yok', async () => {
        h.providerCall.mockRejectedValue(new Error('rpc down'))
        await boot()

        for (const mode of MODES) {
            const res = await bg.call(swapMsg({ mode }))
            expect(res.error, mode).toBeTruthy()
        }
        expectNothingSigned()
    })

    it('11. Gizli Hesap imzacisi + lcxQuote -> fetchLcxBuild cagrilmaz, LCX_UNAVAILABLE', async () => {
        await boot(GIZLI, { privacyFlag: 'false' })
        expect(bg.localStore.active_account.key).toBe(GIZLI.key)

        for (const mode of MODES) {
            const res = await bg.call(swapMsg({ mode }))
            expect(res, mode).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        }
        expect(bg.localStore.active_account.key).toBe(GIZLI.key)
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteMock).not.toHaveBeenCalled()
        expect(h.stablesMock).not.toHaveBeenCalled()
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
    })
})

describe('SWAP: Review Focus', () => {
    it('8. _resetLcxCaches sonrasi (servis iscisi yeniden baslamis gibi) mesajdaki lcxQuote ile yurutme basarili; build bir kez', async () => {
        await boot()
        keep.client._resetLcxCaches()

        const res = await bg.call(swapMsg({ mode: 'ats' }))

        expect(res).toEqual({ success: true, hash: '0xuserop' })
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock).not.toHaveBeenCalled()
        expect(h.stablesMock).not.toHaveBeenCalled()
    })

    it('9. Ethereum, USDT girdisi, izin 1 -> calls uc oge: approve 0, approve amountIn, takas', async () => {
        const amountIn = 5_000_000n
        const b = build({ tokenIn: ETH_USDT, tokenOut: ETH_USDC, totalIn: amountIn, minAmountOut: 4_900_000n })
        h.buildMock.mockResolvedValue(b)
        h.providerCall.mockResolvedValue(allowanceReply(1n))
        await boot()

        const res = await bg.call(swapMsg({
            mode: 'ats', chainId: 1, inTokenAddress: ETH_USDT, outTokenAddress: ETH_USDC, amount: '5',
            lcxQuote: lcxQuote({ chainId: 1, tokenIn: ETH_USDT, tokenOut: ETH_USDC, amountIn: amountIn.toString(), amountOut: '4924000', minOut: '4900000', kind: 'stable' }),
        }))

        expect(res).toEqual({ success: true, hash: '0xuserop' })
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'stable', quoteId: 'q_test_1', recipient: A.address, slippageBps: 50 })
        expect(h.executeAts.mock.calls[0][0].calls).toEqual([
            { to: ETH_USDT, value: 0n, data: approveData(LCX_ROUTERS[1], 0n) },
            { to: ETH_USDT, value: 0n, data: approveData(LCX_ROUTERS[1], amountIn) },
            { to: LCX_ROUTERS[1], value: 0n, data: b.tx.data },
        ])
        expect(h.executeAts.mock.calls[0][0].chainId).toBe(1)
    })
})

// C1 + I1: imzalanacak alt sinir kullanicinin kaymasina bagli, kayma kurali teklif ve yurutmede AYNI.
describe('SWAP: alt sinir ve kayma kurali (C1, I1)', () => {
    it.each(MODES)('C1. lcxQuote gevsek alt sinir tasiyor (minOut 1; build calldata si da 1) -> LCX_QUOTE_MISMATCH, build yok, imza yok (%s)', async (mode) => {
        // routerGuard calldata'yi yalniz lcxQuote.minOut'a karsi denetler: o 1 olsaydi minAmountOut 1 gecerdi.
        h.buildMock.mockResolvedValue(build({ minAmountOut: 1n }))
        await boot()

        const res = await bg.call(swapMsg({ mode, lcxQuote: lcxQuote({ minOut: '1' }) }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('C1. rwa teklifi de: minOut 1 -> LCX_QUOTE_MISMATCH; amountOut yoksa da', async () => {
        await boot()

        expect(await bg.call(swapMsg({ lcxQuote: lcxQuote({ kind: 'rwa', minOut: '1' }) }))).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(await bg.call(swapMsg({ lcxQuote: lcxQuote({ amountOut: undefined }) }))).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('I1. SWAP_QUOTE -> SWAP gidis-donus, GERCEK stable fiksturu: LCX 30 bps uyguladi, kullanici 50 istedi -> teklif gosterilir, yurutme build i 30 ile ister ve imzalar (uyusmazlik / yeniden teklif dongusu yok)', async () => {
        const BASE_USDT = getAddress(stableQuote.data.quote.output.token)
        h.decimals.mockImplementation(async (address) => {
            const a = String(address).toLowerCase()
            return [BASE_USDC, BASE_USDT].some((t) => t.toLowerCase() === a) ? 6 : 18
        })
        h.stablesMock.mockResolvedValue(new Map([[8453, new Set([BASE_USDC.toLowerCase(), BASE_USDT.toLowerCase()])]]))
        h.quoteMock.mockImplementation(async () => {
            const d = JSON.parse(JSON.stringify(stableQuote.data))
            d.quote.expiresAt = nowSec() + 60 // fikstur zamani gecmiste: yalniz sure tazelenir, baska alan degismez
            return d
        })
        await boot()

        const pair = { inTokenAddress: BASE_USDC, outTokenAddress: BASE_USDT, amount: '2', slippage: 0.5 }
        const { lcxQuote: _yok, ...quoteMessage } = swapMsg(pair).message
        const quoted = await bg.call({ type: 'SWAP_QUOTE', message: quoteMessage })

        expect(h.quoteMock).toHaveBeenCalledWith(expect.objectContaining({ kind: 'stable', slippageBps: 50, amountIn: '2000000' }), { budgetMs: expect.any(Number) })
        expect(quoted.success).toBe(true)
        expect(quoted.data.routerType.name).toBe('lcx')
        const q = quoted.data.lcxQuote
        expect(q).toMatchObject({ kind: 'stable', slippageBps: 30, amountIn: '2000000', amountOut: '2002348', minOut: '1996340' })

        const b = build({ tokenIn: BASE_USDC, tokenOut: BASE_USDT, totalIn: 2_000_000n, minAmountOut: 1_996_340n })
        h.buildMock.mockResolvedValue(b)
        const res = await bg.call(swapMsg({ ...pair, lcxQuote: q }))

        expect(res).toEqual({ success: true, hash: '0xsent2' })
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'stable', quoteId: stableQuote.data.quote.quoteId, recipient: A.address, slippageBps: 30 })
        expect(h.sendTx.mock.calls.map(([req]) => req)).toEqual([
            { to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, 2_000_000n) },
            { to: ROUTER_A, value: 0n, data: b.tx.data },
        ])
        // Yeniden teklif istenmedi (dongu yok).
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
    })

    it('I1. teklifin kaymasi kullanicinin YURUTME ANINDAKI kaymasindan genis -> LCX_QUOTE_MISMATCH (her tur)', async () => {
        await boot()

        for (const kind of ['swap', 'stable', 'rwa']) {
            // Kullanici 0.3% (30 bps) ile onayladi, teklif 50 uyguluyor.
            const res = await bg.call(swapMsg({ slippage: 0.3, lcxQuote: lcxQuote({ kind }) }))
            expect(res, kind).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        }
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })
})

// T15 (spec 4.2.3 ve 5.4 madde 3): OTURMUS zincir uctan uca. GERCEK oturtma dongusu (fetchLcxQuote) kayitli LCX cevaplariyla kosar
// (stable-base-u100: kullanici 100 bps istedi, LCX 69 uyguladi, 69 ile yeniden teklif); yalniz HTTP sahtedir ve `opts` (budgetMs)
// gercek istemciye aynen gecer. Sahte sunucu her cevabin KOPYASINDA expiresAt'i tazeler (kayit eski). Bantta olmayan bps istenirse
// `misses`e yazar ve 500 doner (yanlis zincir sessiz gecmez); test `misses`in bos oldugunu dogrular.
function settleTapeServer(c) {
    const seen = []
    const misses = []
    const fetchImpl = vi.fn(async (_url, init) => {
        const sent = JSON.parse(init.body)
        seen.push(sent.slippageBps)
        const file = c.tape[String(sent.slippageBps)]
        if (!file) {
            misses.push(sent.slippageBps)
            return { status: 500, ok: false, json: async () => ({ success: false }) }
        }
        const d = structuredClone(settleDoc.bodies[file].data)
        d.quote.expiresAt = nowSec() + 60
        return { status: 200, ok: true, json: async () => ({ success: true, kind: sent.kind, data: d }) }
    })
    return { fetchImpl, seen, misses }
}

describe('SWAP_QUOTE -> SWAP: oturmus teklif uctan uca (kayitli zincir)', () => {
    it('gosterilen = zorlanan = calldata: oturmus (stable, 100 -> 69)', async () => {
        const c = settleDoc.cases['stable-base-u100']
        const BASE_USDT = getAddress(c.tokenOut)
        h.decimals.mockImplementation(async (address) => {
            const a = String(address).toLowerCase()
            return [BASE_USDC, BASE_USDT].some((t) => t.toLowerCase() === a) ? 6 : 18
        })
        h.stablesMock.mockResolvedValue(new Map([[8453, new Set([BASE_USDC.toLowerCase(), BASE_USDT.toLowerCase()])]]))
        const { fetchImpl, seen, misses } = settleTapeServer(c)
        await boot()
        keep.client._resetLcxCaches() // keep.client ilk boot'tan sonra dolar
        h.quoteMock.mockImplementation((sent, opts) => keep.client.fetchLcxQuote(sent, { fetchImpl, ...opts }))

        const pair = { inTokenAddress: BASE_USDC, outTokenAddress: BASE_USDT, amount: '1000', slippage: 1 }
        const { lcxQuote: _yok, ...quoteMessage } = swapMsg(pair).message
        const quoted = await bg.call({ type: 'SWAP_QUOTE', message: quoteMessage })

        // Sunucu iki teklif gordu: kullanicinin 100'u ve LCX'in uyguladigi 69 ile yeniden teklif; bantta olmayan istek yok.
        expect(quoted.success).toBe(true)
        expect(misses).toEqual([])
        expect(seen).toEqual([100, 69])
        // Soguk yol butcesi gercek istemciye gecti (deger sabitlenmez: gercek saat 7999 ya da 8000 verir).
        expect(h.quoteMock.mock.calls[0][1]).toEqual({ budgetMs: expect.any(Number) })
        const q = quoted.data.lcxQuote
        expect(q).toMatchObject({
            kind: 'stable', quoteId: 'q_e9e22875789c80eb2b213dea2f6517a0', slippageBps: 69, amountIn: '1000000000',
            amountOut: '1001916912', minOut: '995003685', routeHops: 1, usdIn: 1000,
        })
        expect(quoted.data.minimumReceived).toBe('995.003685')
        expect(quoted.data.slippageTolerance).toBe('0.69%')

        // Calldata en az ciktisi gosterilenle ayni: imza gider, build TEK kez ve OTURMUS bps (69) ile istenir.
        const b = build({ tokenIn: BASE_USDC, tokenOut: BASE_USDT, totalIn: 1_000_000_000n, minAmountOut: 995_003_685n })
        h.buildMock.mockResolvedValue(b)
        const res = await bg.call(swapMsg({ ...pair, lcxQuote: q }))

        expect(res).toEqual({ success: true, hash: '0xsent2' })
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'stable', quoteId: 'q_e9e22875789c80eb2b213dea2f6517a0', recipient: A.address, slippageBps: 69 })
        expect(seen).toEqual([100, 69]) // yurutme LCX'e yeni teklif sormadi

        // Zorlanan zemin tam gosterilen deger: bir birim gevsek calldata (kullanicinin 100 bps'i icinde olsa da) LCX_TX_MISMATCH(minOut).
        h.sendTx.mockClear()
        h.buildMock.mockResolvedValue(build({ tokenIn: BASE_USDC, tokenOut: BASE_USDT, totalIn: 1_000_000_000n, minAmountOut: BigInt(q.minOut) - 1n }))
        const loose = await bg.call(swapMsg({ ...pair, lcxQuote: q }))

        expect(loose).toMatchObject({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'minOut' })
        expect(h.sendTx).not.toHaveBeenCalled()
    })
})

describe('SWAP: lcxQuote yoksa bugunku yol degismez', () => {
    it('ATS, gazsiz ve normal: bugunku motor, LCX e hic istek yok', async () => {
        await boot()

        const ats = await bg.call(swapMsg({ mode: 'ats', lcxQuote: undefined }))
        expect(ats).toEqual({ success: true, hash: '0xuserop' })
        expect(h.buildSwapCalls).toHaveBeenCalledWith(BASE_USDC, BASE_WETH, '2', 0.5)
        expect(h.executeAts.mock.calls[0][0].calls).toBe(LEGACY_CALLS)

        const gasless = await bg.call(swapMsg({ mode: 'gasless', lcxQuote: null }))
        expect(gasless).toEqual({ success: true, hash: '0xsponsored' })
        expect(h.executeSponsored.mock.calls[0][0].calls).toBe(LEGACY_CALLS)

        const normal = await bg.call(swapMsg({ lcxQuote: undefined }))
        expect(normal).toEqual({ success: true, hash: '0xlegacy' })
        expect(h.executeSwap).toHaveBeenCalledWith(BASE_USDC, BASE_WETH, '2', 0.5)

        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.providerCall).not.toHaveBeenCalled()
        expect(h.balance).not.toHaveBeenCalled()
        expect(h.sendTx).not.toHaveBeenCalled()
    })
})

// R25b / R25c: hisse ve satis cifti teklifleri baska bir motora gitmez.
describe('SWAP: xStocks ve ATS satis cifti + lcxQuote', () => {
    const XSTOCK_ETH = XSTOCKS.find((t) => t.chains.includes(1)).address
    const RETIRED_X_ETH = RETIRED_XSTOCKS.find((r) => r.chains.includes(1)).address

    it('R25b. xStock satisi ve emekli xStock alimi (Ethereum) + lcxQuote -> LCX_QUOTE_MISMATCH, build yok, imza yok', async () => {
        await boot()

        const cases = [
            { inTokenAddress: XSTOCK_ETH, outTokenAddress: ETH_USDC },
            { inTokenAddress: ETH_USDC, outTokenAddress: RETIRED_X_ETH },
        ]
        for (const pair of cases) {
            for (const mode of MODES) {
                const res = await bg.call(swapMsg({
                    mode, chainId: 1, amount: '1', ...pair,
                    lcxQuote: lcxQuote({ chainId: 1, tokenIn: getAddress(pair.inTokenAddress), tokenOut: getAddress(pair.outTokenAddress) }),
                }))
                expect(res, `${pair.inTokenAddress}->${pair.outTokenAddress} ${mode}`).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
            }
        }
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.balance).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    // I2: urun kapsami (`chains`) DISINDA ama xStock'un var oldugu LCX aglari (Optimism 10, Arbitrum 42161). Katalog satiri yok
    // (stockEntry null); bugunku motor assertNotXStock ile reddeder, LCX yurutmesi de ayni yardimciyla (deriveLcxRequest) reddeder.
    const XSTOCK_OFF_CHAIN = XSTOCKS.find((t) => !t.chains.includes(10) && !t.chains.includes(42161)).address
    const L2_USDC = { 10: getAddress('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85'), 42161: getAddress('0xaf88d065e77c8cC2239327C5EDb3A432268e5831') }
    for (const chainId of [10, 42161]) {
        it(`I2. xStock (urun kapsami disi, zincir ${chainId}) ALIM ve SATIS + lcxQuote -> LCX_QUOTE_MISMATCH; build, bakiye okumasi ve imza yok`, async () => {
            await boot()

            const x = getAddress(XSTOCK_OFF_CHAIN)
            for (const pair of [{ inTokenAddress: L2_USDC[chainId], outTokenAddress: x }, { inTokenAddress: x, outTokenAddress: L2_USDC[chainId] }]) {
                for (const mode of MODES) {
                    const res = await bg.call(swapMsg({
                        mode, chainId, amount: '1', ...pair,
                        lcxQuote: lcxQuote({ chainId, tokenIn: pair.inTokenAddress, tokenOut: pair.outTokenAddress, amountIn: '1000000' }),
                    }))
                    expect(res, `${chainId} ${pair.inTokenAddress}->${pair.outTokenAddress} ${mode}`).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
                }
            }
            expect(h.buildMock).not.toHaveBeenCalled()
            expect(h.balance).not.toHaveBeenCalled()
            expectNothingSigned()
        })
    }

    it('R25c. ATS satis cifti (BSC USDT -> ATS) + lcxQuote -> LCX_QUOTE_MISMATCH; satis motoru, kart ve imza yok', async () => {
        await boot()
        const sale = { chainId: 56, inTokenAddress: BSC_USDT, outTokenAddress: ATS_SALE_ATS, amount: '5', slippage: 1 }

        const res = await bg.call(swapMsg({ mode: 'ats', ...sale, lcxQuote: lcxQuote({ chainId: 56, tokenIn: BSC_USDT, tokenOut: ATS_SALE_ATS }) }))

        expect(res).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        await settle()
        expect(h.saleQuote).not.toHaveBeenCalled()
        expect(h.saleExec).not.toHaveBeenCalled()
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
        expect(cards()).toEqual([])

        // POZITIF BEKCI: ayni cift lcxQuote olmadan satis motoruna gider (satis yolu bu ortamda acik).
        await bg.call(swapMsg({ mode: 'ats', ...sale, lcxQuote: undefined }))
        expect(h.saleQuote).toHaveBeenCalledTimes(1)
        expect(h.buildMock).not.toHaveBeenCalled()
    })
})

// R24 / R25d: bakiye kapisi ve MAX artigi. Teklif ve yurutme ayni turetmeden (deriveLcxRequest) gecer.
describe('SWAP: bakiye kapisi ve MAX artigi (R24)', () => {
    // 18 ondalikli ERC-20 girdi (Base WETH -> USDC): Number yuvarlamasi ham bakiyeyi gurultu kadar asabilir.
    const BAL = 1_234_567_890_123_456_789n
    const MAX_TEXT = '1.2345678901234568' // ekrandaki Number(BAL / 1e18): ham 1234567890123456800 = BAL + 11
    const wethMsg = (over = {}) => swapMsg({ inTokenAddress: BASE_WETH, outTokenAddress: BASE_USDC, ...over })
    const wethQuote = (amountIn, over = {}) => lcxQuote({ tokenIn: BASE_WETH, tokenOut: BASE_USDC, amountIn: amountIn.toString(), amountOut: '3000000', minOut: '2985000', ...over })
    const quoteData = (sent) => ({
        quote: {
            quoteId: 'q_dust', chainId: sent.chainId,
            input: { token: sent.tokenIn, amount: sent.amountIn, decimals: 18 },
            output: { token: sent.tokenOut, amount: '3000000', minimumAmount: '2985000', decimals: 6 },
            slippageBps: sent.slippageBps, expiresAt: nowSec() + 60, spender: ROUTER_A,
        },
    })

    it.each(MODES)('R25d. ERC-20 bakiye < amountIn -> INSUFFICIENT_BALANCE; build yok, izin okunmaz, imza yok (%s)', async (mode) => {
        h.balance.mockResolvedValue(AMOUNT_IN - 1n) // USDC: 1 birim eksik (gurultu degil, gercek eksik)
        await boot()

        const res = await bg.call(swapMsg({ mode }))

        expect(res).toEqual({ error: 'INSUFFICIENT_BALANCE', code: 'INSUFFICIENT_BALANCE' })
        expect(h.balance).toHaveBeenCalledWith(BASE_USDC, A.address)
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
        await settle()
        // Bakiye kapisi imzadan ve onaydan once: kart birakmaz (T13).
        expect(cards()).toEqual([])
    })

    it('R25d. native bakiye < amountIn (gaz haric) -> INSUFFICIENT_BALANCE; native bakiye = amountIn gecer', async () => {
        const amountIn = 1_000_000_000_000_000n
        const nativeMsg = (mode) => swapMsg({
            mode, inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001',
            lcxQuote: lcxQuote({ tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: amountIn.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE }),
        })
        h.buildMock.mockResolvedValue(build({ tokenIn: NATIVE, tokenOut: BASE_USDC, totalIn: amountIn, minAmountOut: 1_000n, value: amountIn.toString(), approval: null }))
        h.balance.mockResolvedValue(amountIn - 1n)
        await boot()

        expect(await bg.call(nativeMsg('ats'))).toEqual({ error: 'INSUFFICIENT_BALANCE', code: 'INSUFFICIENT_BALANCE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()

        // Native tutar KIRPILMAZ ve gaz kapiya katilmaz: tam amountIn kadar bakiye yeter.
        h.balance.mockResolvedValue(amountIn)
        expect(await bg.call(nativeMsg('ats'))).toEqual({ success: true, hash: '0xuserop' })
        expect(h.executeAts.mock.calls[0][0].calls.at(-1).value).toBe(amountIn)
    })

    it.each(MODES)('R25d. bakiye yurutmede okunamadi -> LCX_UNAVAILABLE; build yok, imza yok (%s)', async (mode) => {
        h.balance.mockRejectedValue(new Error('rpc down'))
        await boot()

        const res = await bg.call(swapMsg({ mode }))

        expect(res).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('R25d. MAX artigi (amountIn = bakiye + gurultu): teklif VE yurutme bakiyeye kirpar, takas yurur', async () => {
        // Ornek gercekten gurultu: ekran metni ham bakiyeyi asiyor (kirpma olmasa teklif / onay BAL + 11 olurdu).
        expect(parseUnits(MAX_TEXT, 18)).toBe(BAL + 11n)
        h.balance.mockResolvedValue(BAL)
        h.stablesMock.mockResolvedValue(new Map())
        h.quoteMock.mockImplementation(async (sent) => quoteData(sent))
        await boot()

        // Teklif: LCX'e giden ham tutar bakiyedir (BAL + 11 degil).
        const quoted = await bg.call({ type: 'SWAP_QUOTE', message: wethMsg({ amount: MAX_TEXT }).message })
        expect(h.quoteMock).toHaveBeenCalledTimes(1)
        expect(h.quoteMock.mock.calls[0][0].amountIn).toBe(BAL.toString())
        expect(quoted.success).toBe(true)
        const q = quoted.data.lcxQuote
        expect(q.amountIn).toBe(BAL.toString())

        // Yurutme: ayni metin ve teklifin kendisi -> ayni kirpma, eslesir; onay ve takas bakiye kadar.
        const b = build({ tokenIn: BASE_WETH, tokenOut: BASE_USDC, totalIn: BAL, minAmountOut: BigInt(q.minOut) })
        h.buildMock.mockResolvedValue(b)
        const res = await bg.call(wethMsg({ mode: 'ats', amount: MAX_TEXT, lcxQuote: q }))

        expect(res).toEqual({ success: true, hash: '0xuserop' })
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'swap', quoteId: 'q_dust', recipient: A.address, slippageBps: 50 })
        expect(h.executeAts.mock.calls[0][0].calls).toEqual([
            { to: BASE_WETH, value: 0n, data: approveData(ROUTER_A, BAL) },
            { to: ROUTER_A, value: 0n, data: b.tx.data },
        ])
        expect(h.balance).toHaveBeenCalledWith(BASE_WETH, A.address)
    })

    it('R25d. gercek fazla (gurultuden buyuk) kirpilmaz: teklif o tutarla eslesse de yurutme INSUFFICIENT_BALANCE', async () => {
        const over = BAL + BAL / 1000n // binde bir fazla
        h.balance.mockResolvedValue(BAL)
        await boot()

        const res = await bg.call(wethMsg({ mode: 'ats', amount: formatUnits(over, 18), lcxQuote: wethQuote(over) }))

        expect(res).toEqual({ error: 'INSUFFICIENT_BALANCE', code: 'INSUFFICIENT_BALANCE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('R25d. ATS ucret teklifi de ayni kapidan gecer: { success:false, code: INSUFFICIENT_BALANCE }, quoteAtsTransfer yok', async () => {
        h.balance.mockResolvedValue(AMOUNT_IN - 1n)
        await boot()

        expect(await bg.call(feeMsg())).toEqual({ success: false, error: 'INSUFFICIENT_BALANCE', code: 'INSUFFICIENT_BALANCE' })
        expect(h.quoteAts).not.toHaveBeenCalled()
        expect(h.buildMock).not.toHaveBeenCalled()
    })
})

// Gercek teklif onbellegi iskelesi (R27 ve T9 kirici blogu ortak): GERCEK fetchLcxQuote (ve 18 sn lik onbellegi) calisir, yalniz HTTP
// sahtedir; sunucuya kac kez gidildigi sayilir. `quoteId` teklifleri ayirir; kind 'stable' iken iki token da stable listesindedir (lcxKindFor
// 'stable' verir) ve cevap zorunlu `stablecoin` blogunu tasir (blok kaymasi = istenen: yeniden teklif tetiklenmez, tek sunucu cagrisi).
const realCacheBody = (sent, quoteId, kind) => ({
    quote: {
        quoteId, chainId: sent.chainId,
        input: { token: sent.tokenIn, amount: sent.amountIn, decimals: 6 },
        output: { token: sent.tokenOut, amount: MIN_OUT.toString(), minimumAmount: MIN_OUT.toString(), decimals: 18 },
        slippageBps: sent.slippageBps, expiresAt: nowSec() + 60, spender: ROUTER_A,
    },
    ...(kind === 'stable' ? { stablecoin: { slippageBps: sent.slippageBps, minOut: MIN_OUT.toString() } } : {}),
})
// Ayni parametreli teklif istegi: swapMsg ile ayni istek (lcxQuote olmadan).
const quoteReq = () => {
    const { lcxQuote: _q, ...rest } = swapMsg().message
    return { type: 'SWAP_QUOTE', message: rest }
}
let server
async function bootWithRealCache({ quoteId = 'q_r27', kind = 'swap' } = {}) {
    server = vi.fn(async (url, init) => {
        const sent = JSON.parse(init.body)
        return { status: 200, json: async () => ({ success: true, kind: sent.kind, data: realCacheBody(sent, quoteId, kind) }) }
    })
    h.stablesMock.mockResolvedValue(kind === 'stable' ? new Map([[8453, new Set([BASE_USDC.toLowerCase(), BASE_WETH.toLowerCase()])]]) : new Map())
    h.quoteMock.mockImplementation((sent) => keep.client.fetchLcxQuote(sent, { fetchImpl: server }))
    await boot()
    keep.client._resetLcxCaches()
    const first = await bg.call(quoteReq())
    expect(first.success).toBe(true)
    expect(first.data.lcxQuote.kind).toBe(kind)
    expect(server).toHaveBeenCalledTimes(1)
    // Pozitif kontrol: ayni istek onbellekten gelir, sunucuya gitmez.
    await bg.call(quoteReq())
    expect(server).toHaveBeenCalledTimes(1)
    return first.data.lcxQuote
}

// R27: LCX_REQUOTE alinca ekran yeni SWAP_QUOTE ister; teklif 18 sn'lik istemci onbelleginden (ayni quoteId) gelirse kullanici
// "fiyat degisti" mesajini tekrar tekrar gorur. Bu blokta GERCEK fetchLcxQuote (ve onbellegi) calisir, yalniz HTTP sahtedir;
// sunucuya kac kez gidildigi sayilir.
describe('SWAP: yeniden teklifte teklif onbellegi temizlenir (R27)', () => {
    const REQUOTE_YOLLARI = [
        ['SWAP, build teklif suresi doldu dedi (QUOTE_EXPIRED)', 'swap', (q) => swapMsg({ mode: 'ats', lcxQuote: q }), () => h.buildMock.mockRejectedValue(new LcxRefusalError('QUOTE_EXPIRED')), { error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }],
        ['SWAP, build fiyat kaydi dedi (price_moved)', 'swap', (q) => swapMsg({ mode: 'normal', lcxQuote: q }), () => h.buildMock.mockRejectedValue(new LcxRefusalError('price_moved')), { error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }],
        ['SWAP, mesajdaki teklifin suresi gecmis (build istenmeden)', 'swap', (q) => swapMsg({ mode: 'ats', lcxQuote: { ...q, expiresAt: nowSec() - 1 } }), () => {}, { error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }],
        ['ATS_SWAP_FEE_QUOTE, mesajdaki teklifin suresi gecmis', 'fee', (q) => feeMsg({ lcxQuote: { ...q, expiresAt: nowSec() - 1 } }), () => {}, { success: false, error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }],
    ]
    it.each(REQUOTE_YOLLARI)('%s: sonraki SWAP_QUOTE sunucuya YENIDEN gider (onbellekten gelmez)', async (_ad, _yol, msgOf, arrange, expected) => {
        const q = await bootWithRealCache()
        arrange()

        expect(await bg.call(msgOf(q))).toEqual(expected)
        expectNothingSigned()

        const again = await bg.call(quoteReq())
        expect(again.success).toBe(true)
        expect(server).toHaveBeenCalledTimes(2)
    })

    it('LCX_REQUOTE DISI retler onbellegi temizlemez (LCX_UNAVAILABLE / LCX_QUOTE_MISMATCH): sonraki teklif onbellekten', async () => {
        const q = await bootWithRealCache()

        h.buildMock.mockRejectedValue(new LcxRefusalError('off_peg')) // baska red -> LCX_UNAVAILABLE
        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: q }))).toMatchObject({ code: 'LCX_UNAVAILABLE' })
        // Teklif talep edilenle eslesmiyor -> LCX_QUOTE_MISMATCH (token farki).
        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: { ...q, tokenOut: OTHER } }))).toMatchObject({ code: 'LCX_QUOTE_MISMATCH' })

        await bg.call(quoteReq())
        expect(server).toHaveBeenCalledTimes(1)
    })

    it('onbellek yalniz o istegin anahtarini siler: baska tutarin teklifi onbellekte kalir', async () => {
        const q = await bootWithRealCache()
        const baska = { type: 'SWAP_QUOTE', message: { ...quoteReq().message, amount: '3' } }
        await bg.call(baska)
        expect(server).toHaveBeenCalledTimes(2)

        h.buildMock.mockRejectedValue(new LcxRefusalError('QUOTE_EXPIRED'))
        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: q }))).toMatchObject({ code: 'LCX_REQUOTE' })

        await bg.call(baska)
        expect(server).toHaveBeenCalledTimes(2) // 3 USDC teklifi hala onbellekte
        await bg.call(quoteReq())
        expect(server).toHaveBeenCalledTimes(3) // 2 USDC teklifi silinmisti
    })
})

// T9: slippage_mismatch dongu kirici. LCX build'i teklifin ISTENEN kaymasindan baska bir kaymayla cagrilirsa 400 slippage_mismatch verir
// (oturtma dongusu bunu olmaz kilar). Yine de olursa: ilk olay "fiyat degisti" (LCX_REQUOTE, yeni teklif), AYNI takasta 60 sn icinde
// ikincisi genel ret (LCX_UNAVAILABLE + lcxCode), yani sistematik bir kural degisikligi sonsuz "fiyat degisti" dongusu uretmez.
describe('SWAP: slippage_mismatch dongu kirici (T9)', () => {
    const REQUOTE = { error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }
    const GENERIC = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'slippage_mismatch' }
    const mismatch = () => h.buildMock.mockRejectedValue(new LcxRefusalError('slippage_mismatch'))

    it.each(MODES)('birinci LCX_REQUOTE, ikinci ve ucuncu genel ret (her olay pencereyi tazeler); hicbir sey imzalanmaz (%s)', async (mode) => {
        mismatch()
        await boot()

        expect(await bg.call(swapMsg({ mode }))).toEqual(REQUOTE)
        expect(await bg.call(swapMsg({ mode }))).toEqual(GENERIC)
        expect(await bg.call(swapMsg({ mode }))).toEqual(GENERIC)

        expect(h.buildMock).toHaveBeenCalledTimes(3)
        expectNothingSigned()
    })

    it('sayac modlar arasinda ortaktir (ayni takas: ats, sonra gazsiz, sonra normal)', async () => {
        mismatch()
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(REQUOTE)
        expect(await bg.call(swapMsg({ mode: 'gasless' }))).toEqual(GENERIC)
        expect(await bg.call(swapMsg({ mode: 'normal' }))).toEqual(GENERIC)
        expectNothingSigned()
    })

    // Ucret teklifi (onizleme) build ETMEZ: slippage_mismatch'i ne uretebilir ne de sayaca yazar ya da ondan etkilenir (spec 4.4.1;
    // T11 oncesi iki yonde de AYNI sayaci paylasiyordu). Sayac yalniz SWAP'in build'ine bakar.
    it('ucret teklifi (ATS_SWAP_FEE_QUOTE) sayaca ne yazar ne ondan etkilenir: build yok, slippage_mismatch yok; iki yonde de', async () => {
        mismatch()
        await boot()

        // SWAP'ta ilk olay; onizleme ikinci olay DEGIL: genel ret yerine basarili ve build istenmez.
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(REQUOTE)
        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 10 }) }))).toMatchObject({ success: true, estimated: true })
        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledTimes(1) // yalniz ilk SWAP
        // Onizleme pencereyi ne tazeledi ne tuketti: ayni takasin SWAP'i hala IKINCI olaydir.
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(GENERIC)
        expectNothingSigned()

        // ters yon: onizleme sayaca hic yazmaz; baska bir takasin ilk SWAP'i hala ILK olaydir (REQUOTE).
        const three = lcxQuote({ amountIn: '3000000', usdIn: 10 })
        expect(await bg.call(feeMsg({ amount: '3', lcxQuote: three }))).toMatchObject({ success: true, estimated: true })
        expect(await bg.call(swapMsg({ mode: 'ats', amount: '3', lcxQuote: three }))).toEqual(REQUOTE)
        expectNothingSigned()
    })

    it('anahtar zincir|tokenIn|tokenOut|tutar: her TEK alanin farki kendi ILK olayini (REQUOTE) verir; sonra her biri kendi ikincisinde genel ret alir', async () => {
        mismatch()
        await boot()
        // Her varyant temel takastan (2 USDC, Base, USDC -> WETH) yalniz BIR alanda ayrilir.
        const variants = {
            tutar: swapMsg({ amount: '3', lcxQuote: lcxQuote({ amountIn: '3000000' }) }),
            tokenIn: swapMsg({ inTokenAddress: ETH_USDC, lcxQuote: lcxQuote({ tokenIn: ETH_USDC }) }),
            tokenOut: swapMsg({ outTokenAddress: OTHER, lcxQuote: lcxQuote({ tokenOut: OTHER }) }),
            zincir: swapMsg({ chainId: 1, lcxQuote: lcxQuote({ chainId: 1 }) }),
        }

        expect(await bg.call(swapMsg())).toEqual(REQUOTE)
        for (const [alan, msg] of Object.entries(variants)) expect(await bg.call(msg), alan).toEqual(REQUOTE)

        expect(await bg.call(swapMsg())).toEqual(GENERIC)
        for (const [alan, msg] of Object.entries(variants)) expect(await bg.call(msg), alan).toEqual(GENERIC)
        expectNothingSigned()
    })

    it.each(['price_moved', 'QUOTE_EXPIRED', 'stale', 'store_unavailable'])('%s kirici tarafindan SAYILMAZ: uc kez de LCX_REQUOTE; sonra slippage_mismatch hala ILK olaydir', async (code) => {
        h.buildMock.mockRejectedValue(new LcxRefusalError(code))
        await boot()

        for (let i = 0; i < 3; i += 1) expect(await bg.call(swapMsg({ mode: 'ats' })), `${code} ${i}`).toEqual(REQUOTE)

        mismatch()
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(REQUOTE)
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(GENERIC)
        expectNothingSigned()
    })

    it('mesajdaki teklifin suresi gecmis (build istenmeden LCX_REQUOTE) sayilmaz: uc kez REQUOTE, build cagrilmaz', async () => {
        await boot()

        for (let i = 0; i < 3; i += 1) {
            expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: lcxQuote({ expiresAt: nowSec() - 1 }) }))).toEqual(REQUOTE)
        }
        expect(h.buildMock).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it('baska retler (use_rwa) ve ulasilamazlik (timeout) sayilmaz ve slippage_mismatch un ilk olayini tuketmez', async () => {
        await boot()
        h.buildMock.mockRejectedValue(new LcxRefusalError('use_rwa'))
        for (let i = 0; i < 3; i += 1) expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'use_rwa' })
        h.buildMock.mockRejectedValue(new LcxUnavailableError('timeout'))
        for (let i = 0; i < 3; i += 1) expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })

        mismatch()
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(REQUOTE)
        expectNothingSigned()
    })

    it('zaman: 59999 ms icindeki ikinci olay genel ret; son olaydan 60000 ms sonra yine REQUOTE (kayan pencere); sonraki +1 genel', async () => {
        mismatch()
        await boot()
        const real = Date.now()
        let t = real
        vi.spyOn(Date, 'now').mockImplementation(() => t)
        // 60 sn lik sicrama teklifin suresini asmasin: expiresAt +600 sn
        const msg = () => swapMsg({ mode: 'ats', lcxQuote: lcxQuote({ expiresAt: Math.floor(real / 1000) + 600 }) })

        expect(await bg.call(msg())).toEqual(REQUOTE)
        t = real + 59_999
        expect(await bg.call(msg())).toEqual(GENERIC)
        t = real + 59_999 + 60_000 // onceki olaydan TAM 60000 ms sonra
        expect(await bg.call(msg())).toEqual(REQUOTE)
        t += 1
        expect(await bg.call(msg())).toEqual(GENERIC)
        expectNothingSigned()
    })

    // Gercek fetchLcxQuote (ve 18 sn lik onbellegi), yalniz HTTP sahte (dosya duzeyi bootWithRealCache). Silme anahtari `kind` i da tasir: stable
    // teklifi 'stable' anahtariyla onbellege yazilir ve slippage_mismatch asil bu turde (blok var) olusur; yalniz swap ile olcmek anahtardaki
    // kind in yanlis yazilmasini yakalamaz.
    describe('teklif onbellegi (gercek fetchLcxQuote, sahte sunucu)', () => {
        it.each(['swap', 'stable'])('%s: ilk VE tetiklenmis slippage_mismatch teklif onbellegini siler: sonraki SWAP_QUOTE sunucuya yeniden gider (2 sonra 3 cagri)', async (kind) => {
            const q = await bootWithRealCache({ quoteId: 'q_t9', kind })
            expect(q.kind).toBe(kind)
            mismatch()

            expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: q }))).toEqual(REQUOTE) // ilk olay
            expect((await bg.call(quoteReq())).success).toBe(true)
            expect(server).toHaveBeenCalledTimes(2)

            expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: q }))).toEqual(GENERIC) // tetiklenmis olay
            expect((await bg.call(quoteReq())).success).toBe(true)
            expect(server).toHaveBeenCalledTimes(3)
            expectNothingSigned()
        })
    })
})

describe('ATS_SWAP_FEE_QUOTE: LCX dali', () => {
    it('10. lcxQuote varsa buildSwapCalls cagrilmaz; onizleme build ISTEMEZ: quoteAtsTransfer a [approve, yer tutucu takas { data 0x, lcxGas.standIn }] gider', async () => {
        await boot()

        // usdIn: 10 -> maker olasi degil; boylece beklenen standIn T14 sonrasi da 12 sicrama x 400 bin = 4_800_000n kalir.
        const res = await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 10 }) }))

        // toMatchObject (toEqual DEGIL): beforeEach quoteAts i commissionFee ile de dondurur ve cevap tum teklifi yayar.
        expect(res).toMatchObject({ success: true, transferFee: '1000', estimated: true })
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        const arg = h.quoteAts.mock.calls[0][0]
        expect(arg).toMatchObject({ chainId: 8453, address: A.address, opKind: 'swap' })
        expect(arg.calls).toEqual([
            { to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) },
            { to: ROUTER_A, value: 0n, data: '0x', lcxGas: { standIn: 4_800_000n } },
        ])
        expectNothingSigned()
    })

    it('10b. lcxQuote yoksa bugunku yol (degismedi)', async () => {
        await boot()

        const res = await bg.call(feeMsg({ lcxQuote: undefined }))

        expect(res).toMatchObject({ success: true })
        expect(res).not.toHaveProperty('estimated') // LCX olmayan takasta alan yok
        expect(h.buildSwapCalls).toHaveBeenCalledWith(BASE_USDC, BASE_WETH, '2', 0.5)
        expect(h.quoteAts.mock.calls[0][0].calls).toBe(LEGACY_CALLS)
        expect(h.buildMock).not.toHaveBeenCalled()
    })

    it('10c. build gerektirmeyen retler { success:false, code } bicimiyle; onizleme build ve quoteAtsTransfer cagirmaz', async () => {
        await boot()

        // Teklifin suresi dolmus: build istenmeden LCX_REQUOTE.
        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ expiresAt: nowSec() - 1 }) }))).toEqual({ success: false, error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })

        // Mesajin tutari teklifinkinden farkli.
        expect(await bg.call(feeMsg({ amount: '3' }))).toEqual({ success: false, error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })

        // Teklifin onay hedefi (spender) bu agin router i degil: ret artik basista degil, onizlemede gorunur.
        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ spender: OTHER }) }))).toEqual({ success: false, error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'approval' })

        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).not.toHaveBeenCalled()
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
    })

    it('10d. onizleme build e ve korumaya hic bakmaz: tahrif edilmis build (alicisi baska) onizlemede yok sayilir, build cagrilmaz', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()

        const res = await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 10 }) }))

        // Gercek koruma yer tutucu `data: '0x'`'i `data` alaniyla reddederdi: basari, korumanin cagrilmadigini da kanitlar.
        expect(res).toMatchObject({ success: true, estimated: true })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(h.quoteAts.mock.calls[0][0].calls.at(-1).data).toBe('0x')
    })

    it('10e. lcxQuote.kind rwa ama lcxKind yok: onizlemede de LCX_QUOTE_MISMATCH (kind <=> rwa esitligi iki kipte ayni); quoteAtsTransfer, izin okumasi ve build yok', async () => {
        await boot()

        // Hisse (rwa) teklifi yalniz lcxStockExecRoute'tan gecen yolla yurur: lcxKind'siz mesajda kayit, kapi ve tavan atlanirdi.
        const res = await bg.call(feeMsg({ lcxQuote: lcxQuote({ kind: 'rwa', usdIn: 10 }) }))

        expect(res).toEqual({ success: false, error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(h.quoteAts).not.toHaveBeenCalled()
        expect(h.providerCall).not.toHaveBeenCalled()
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
    })

    it('11b. Gizli Hesap imzacisi: fetchLcxBuild cagrilmaz, { success:false, code: LCX_UNAVAILABLE }', async () => {
        await boot(GIZLI, { privacyFlag: 'false' })

        const res = await bg.call(feeMsg())

        expect(res).toEqual({ success: false, error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).not.toHaveBeenCalled()
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
    })
})

// L5 (spec 4.4): ucret teklifi (onizleme) /lcx/build'e HIC gitmez; build yalniz SWAP'ta ve TEK kez. Onizleme, gonderimin kuracagi listenin
// yer tutuculu karsiligini quoteAtsTransfer'a verir: [approve'lar (gercek), { to: router, value, data: '0x', lcxGas: { standIn, learnedTotal? } }].
// Kosullar: maker olasi OLMASIN diye her onizleme teklifi usdIn: 10 tasir (bilinmeyen tutar "olasi" sayilir: T14 listeyi doldurunca
// usdIn'siz ERC-20 onizlemesi 4_800_000n yerine 7_700_000n olur; ciplak 4_800_000n pini kalmaz). Gercek koruma / build bu blokta
// yalniz SWAP tarafinda calisir.
describe("ATS_SWAP_FEE_QUOTE: build'siz onizleme (L5)", () => {
    const NATIVE_IN = 1_000_000_000_000_000n
    const KEY_USDC_WETH = `8453|${BASE_USDC.toLowerCase()}|${BASE_WETH.toLowerCase()}`
    const preview = (over = {}) => feeMsg({ lcxQuote: lcxQuote({ usdIn: 10, ...over }) })
    const lastSwapCall = () => h.quoteAts.mock.calls.at(-1)[0].calls.at(-1)

    // Her girdi bicimi: [ad, ucret mesaji, beklenen calls, izin okumasi sayisi (ERC-20 girdide zincirden, native'de hic)]
    const BASE_USDT = getAddress(stableQuote.data.quote.output.token)
    const placeholder = (value = 0n) => ({ to: ROUTER_A, value, data: '0x', lcxGas: { standIn: 4_800_000n } })
    const approveCall = { to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) }
    const SHAPES = [
        ['ERC-20 (swap)', () => preview(), [approveCall, placeholder()], 20],
        ['native girdi', () => feeMsg({
            inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001',
            lcxQuote: lcxQuote({ tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: NATIVE_IN.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE, usdIn: 10 }),
        }), [placeholder(NATIVE_IN)], 0],
        ['stable', () => feeMsg({
            outTokenAddress: BASE_USDT, lcxQuote: lcxQuote({ kind: 'stable', tokenOut: BASE_USDT, usdIn: 10 }),
        }), [approveCall, placeholder()], 20],
    ]
    it.each(SHAPES)('20 onizleme sifir build: %s', async (_ad, msgOf, expectedCalls, allowanceReads) => {
        await boot()

        for (let i = 0; i < 20; i += 1) {
            expect(await bg.call(msgOf()), `onizleme ${i}`).toMatchObject({ success: true, transferFee: '1000', estimated: true })
        }

        expect(h.buildMock).not.toHaveBeenCalled()
        expect(h.quoteAts).toHaveBeenCalledTimes(20)
        // quoteAtsTransfer sahtesine tanimlayici ULASTI (bir katman { to, value, data } a cevirseydi sessizce kaybolurdu); learnedTotal anahtari yok.
        for (const [arg] of h.quoteAts.mock.calls) {
            expect(arg.calls).toEqual(expectedCalls)
            expect(Object.keys(arg.calls.at(-1).lcxGas)).toEqual(['standIn'])
        }
        expect(h.providerCall).toHaveBeenCalledTimes(allowanceReads)
        expect(h.quoteMock).not.toHaveBeenCalled()
        expect(h.stablesMock).not.toHaveBeenCalled()
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    // Gercek fetchLcxBuild (ve 18 sn'lik onbellegi, tekillestirmesi): yalniz HTTP sahtedir; sunucuya kac istek gittigi sayilir.
    async function bootWithRealBuild() {
        const upstream = vi.fn(async () => ({ status: 200, json: async () => ({ success: true, ...build() }) }))
        h.buildMock.mockImplementation((params) => keep.client.fetchLcxBuild(params, { fetchImpl: upstream }))
        await boot()
        keep.client._resetLcxCaches() // keep.client ilk boot'tan sonra dolar; onceki testlerden onbellek kalmasin
        return upstream
    }

    it('5 onizleme + 1 SWAP tek build: gercek fetchLcxBuild, /lcx/build ile biten TAM 1 istek', async () => {
        const upstream = await bootWithRealBuild()

        for (let i = 0; i < 5; i += 1) expect(await bg.call(preview()), `onizleme ${i}`).toMatchObject({ success: true, estimated: true })
        expect(h.buildMock).not.toHaveBeenCalled()
        expect(upstream).not.toHaveBeenCalled()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.buildMock).toHaveBeenCalledWith({ kind: 'swap', quoteId: 'q_test_1', recipient: A.address, slippageBps: 50 })
        expect(upstream).toHaveBeenCalledTimes(1)
        const [url, init] = upstream.mock.calls[0]
        expect(String(url)).toMatch(/\/lcx\/build$/)
        expect(JSON.parse(init.body)).toEqual({ kind: 'swap', quoteId: 'q_test_1', recipient: A.address, slippageBps: 50 })
        expect(h.executeAts).toHaveBeenCalledTimes(1)
    })

    it('cift SWAP, ayni teklif 18 sn icinde: iki prepare (her biri kendi korumasini calistirir) ama TEK upstream build', async () => {
        const upstream = await bootWithRealBuild()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.buildMock).toHaveBeenCalledTimes(2) // iki prepareLcxSwap
        expect(h.executeAts).toHaveBeenCalledTimes(2)
        expect(upstream).toHaveBeenCalledTimes(1) // ikincisi 18 sn'lik onbellekten

        // Ikinci prepare onbellekteki build'i yine KENDI korumasindan gecirir: bir birim daha siki alt sinir calldata'yi reddeder.
        const tight = lcxQuote({ minOut: (MIN_OUT + 1n).toString() })
        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: tight }))).toMatchObject({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'minOut' })
        expect(upstream).toHaveBeenCalledTimes(1)
        expect(h.executeAts).toHaveBeenCalledTimes(2)
    })

    it('Gizli Hesap imzacisi + ATS_SWAP_FEE_QUOTE -> LCX_UNAVAILABLE; /lcx/*, quoteAtsTransfer, build ve zincir okumasi hic yok (SWAP ile ayni sira)', async () => {
        await boot(GIZLI, { privacyFlag: 'false' })

        const res = await bg.call(preview())

        expect(res).toEqual({ success: false, error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
        for (const m of [h.quoteAts, h.buildMock, h.providerCall, h.quoteMock, h.stablesMock, h.balance, h.buildSwapCalls]) expect(m).not.toHaveBeenCalled()
    })

    // Sicrama matrisi: standIn = max(1 M, 400 bin x sicrama); gecersiz / eksik sicrama 12 sayilir (4_800_000n). routeHops popup'tan gelir (guvenilmez):
    // yalniz kullanicinin KENDI onizleme gazini boyutlar.
    it.each([
        [1, 1_000_000n], [2, 1_000_000n], [3, 1_200_000n], [5, 2_000_000n],
        [undefined, 4_800_000n], [0, 4_800_000n], [65, 4_800_000n], [2.5, 4_800_000n], ['3', 4_800_000n], [null, 4_800_000n],
    ])('sicrama matrisi: routeHops %o -> standIn %s', async (hops, expected) => {
        await boot()
        const q = lcxQuote({ usdIn: 10 })
        if (hops !== undefined) q.routeHops = hops

        expect(await bg.call(feeMsg({ lcxQuote: q }))).toMatchObject({ success: true, estimated: true })

        expect(lastSwapCall().lcxGas).toEqual({ standIn: expected })
        expect(Object.keys(lastSwapCall().lcxGas)).toEqual(['standIn'])
    })

    it('simgesel tavan: routeHops 64 -> standIn min(lcxGasCap(8453), 64 x 400 bin) (tablodan turetilir, sayi kopyalanmaz)', async () => {
        await boot()

        expect(await bg.call(preview({ routeHops: 64 }))).toMatchObject({ success: true })

        const zarf = 25_600_000n // 64 sicrama x 400_000n
        const cap = lcxGasCap(8453)
        expect(lastSwapCall().lcxGas.standIn).toBe(cap < zarf ? cap : zarf)
        expect(lastSwapCall().lcxGas.standIn <= cap).toBe(true)
    })

    it('ogrenen taban: ilk onizlemeden ONCE tohumlanan ayna (chrome.storage.session) learnedTotal olur; baska cifte uygulanmaz', async () => {
        await boot()
        bg.sessionStore.lcx_gas_learned = { [KEY_USDC_WETH]: { total: '3000000', at: Date.now() } }

        expect(await bg.call(preview({ routeHops: 1 }))).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 1_000_000n, learnedTotal: 3_000_000n })

        // Anahtar zincir|tokenIn|tokenOut: ters yon (WETH -> USDC) ayni tabani almaz ve `learnedTotal` anahtari hic yazilmaz.
        const wethIn = 10n ** 18n
        const reverse = feeMsg({
            inTokenAddress: BASE_WETH, outTokenAddress: BASE_USDC, amount: '1',
            lcxQuote: lcxQuote({ tokenIn: BASE_WETH, tokenOut: BASE_USDC, amountIn: wethIn.toString(), amountOut: '3000000', minOut: '2985000', routeHops: 1, usdIn: 10 }),
        })
        expect(await bg.call(reverse)).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 1_000_000n })
        expect(Object.keys(lastSwapCall().lcxGas)).toEqual(['standIn'])
    })

    it('ogrenen taban zincir tavaniyla sinirlanir: bozuk / bayat ayna toplami (12 hane) onizlemede lcxGasCap(8453) olur (recall zincirle cagrilir)', async () => {
        await boot()
        bg.sessionStore.lcx_gas_learned = { [KEY_USDC_WETH]: { total: '999999999999', at: Date.now() } }

        expect(await bg.call(preview({ routeHops: 1 }))).toMatchObject({ success: true, estimated: true })

        // Zincir verilmezse tavan tablo disi varsayilana (en dar sinif), yanlis ag verilirse o agin satirina duserdi: ayirt edici olmasi icin
        // 8453'un tavani hem varsayilandan hem 24 M satirindan (137) farkli olmali.
        expect(lcxGasCap(undefined)).not.toBe(lcxGasCap(8453))
        expect(lcxGasCap(8453)).toBeLessThan(lcxGasCap(137))
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 1_000_000n, learnedTotal: lcxGasCap(8453) })
    })

    it('ayna okunamazsa onizleme calisir ve learnedTotal anahtari yok (chrome.storage.session.get SILINMEZ: cuzdan kilidi ayni get ten okur; secici sahte)', async () => {
        await boot()
        bg.sessionStore.lcx_gas_learned = { [KEY_USDC_WETH]: { total: '3000000', at: Date.now() } }
        const real = bg.chrome.storage.session.get.getMockImplementation()
        bg.chrome.storage.session.get.mockImplementation(async (k) => {
            if (k === 'lcx_gas_learned') throw new Error('storage kapali')
            return real(k)
        })

        const res = await bg.call(preview({ routeHops: 1 }))

        expect(res).toMatchObject({ success: true, estimated: true })
        expect(bg.chrome.storage.session.get).toHaveBeenCalledWith('lcx_gas_learned') // ayna gercekten denendi
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 1_000_000n })
        expect(Object.keys(lastSwapCall().lcxGas)).toEqual(['standIn'])
    })

    it.each([['baska bir adres', OTHER], ['Permit2', PERMIT2]])('spender bu agin router i degil (%s) -> LCX_TX_MISMATCH{approval}; quoteAtsTransfer ve izin okumasi yok', async (_ad, spender) => {
        await boot()

        const res = await bg.call(preview({ spender }))

        expect(res).toEqual({ success: false, error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'approval' })
        expect(h.quoteAts).not.toHaveBeenCalled()
        expect(h.providerCall).not.toHaveBeenCalled()
        expect(h.buildMock).not.toHaveBeenCalled()
    })

    it('komisyon > 0 quoteAts sahtesi onizlemeyi bozmaz; estimated yayilimdan SONRA yazilir (teklif alani ezemez)', async () => {
        h.quoteAts.mockResolvedValue({ transferFee: '1000', commissionFee: '10', commissionAts: '10000000000000000', commissionAtsHuman: 0.01, estimated: false })
        await boot()

        const res = await bg.call(preview())

        expect(res).toMatchObject({ success: true, transferFee: '1000', commissionFee: '10', commissionAts: '10000000000000000', estimated: true })
        expect(h.buildMock).not.toHaveBeenCalled()
    })

    // T14 (K35.14; T11 saldirisi F4): maker listesi dolunca lcxPreviewGas'a giden `usdIn` ve `tokenIn` onizlemenin maker sayilip sayilmayacagini belirler;
    // ikisinden biri cagridan duserse asagidaki vakalar kirmizi olur. Beklenen sayilar lcxPreviewGas'tan (varsayilan liste) turetilir ve duz degerle
    // ayrica sabitlenir; maker ve swapSplit degerlerinin farkli oldugu da iddia edilir (yoksa vaka bos olurdu).
    const previewOf = (tokenIn, usdIn) => lcxPreviewGas({ chainId: 8453, tokenIn, hops: undefined, usdIn })

    it('maker listesi dolu (i): ERC-20, usdIn yok (bilinmeyen tutar maker OLASI), routeHops yok -> standIn maker degeri 7_700_000n', async () => {
        await boot()
        const maker = previewOf(BASE_USDC, undefined)
        expect(maker).toBe(7_700_000n)
        expect(maker).not.toBe(previewOf(BASE_USDC, 10))

        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote() }))).toMatchObject({ success: true, estimated: true })

        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(lastSwapCall()).toEqual({ to: ROUTER_A, value: 0n, data: '0x', lcxGas: { standIn: maker } })
        expect(lastSwapCall().lcxGas.standIn).toBe(7_700_000n)
        expect(h.buildMock).not.toHaveBeenCalled()
    })

    it('maker listesi dolu (ii): ERC-20, kucuk usdIn (10) -> standIn swapSplit degeri 4_800_000n (usdIn cagridan duserse 7_700_000n olur)', async () => {
        await boot()
        const split = previewOf(BASE_USDC, 10)
        expect(split).toBe(4_800_000n)
        expect(split).not.toBe(previewOf(BASE_USDC, undefined))

        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 10 }) }))).toMatchObject({ success: true, estimated: true })

        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(lastSwapCall()).toEqual({ to: ROUTER_A, value: 0n, data: '0x', lcxGas: { standIn: split } })
        expect(lastSwapCall().lcxGas.standIn).toBe(4_800_000n)
    })

    it("maker listesi dolu (iii): native girdi + buyuk usdIn -> tek cagri, standIn 4_800_000n (maker DEGIL; tokenIn yerine mesajin '0x0'i gecerse 7_700_000n olurdu)", async () => {
        await boot()
        const split = previewOf(NATIVE, 1_000_000)
        expect(split).toBe(4_800_000n)
        // lcxMakerPossible yalniz sifir ADRESI native sayar: mesajin '0x0' dizgesi maker sayilirdi.
        expect(previewOf('0x0', 1_000_000)).toBe(7_700_000n)

        expect(await bg.call(feeMsg({
            inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001',
            lcxQuote: lcxQuote({ tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: NATIVE_IN.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE, usdIn: 1_000_000 }),
        }))).toMatchObject({ success: true, estimated: true })

        expect(h.quoteAts).toHaveBeenCalledTimes(1)
        expect(h.quoteAts.mock.calls[0][0].calls).toEqual([{ to: ROUTER_A, value: NATIVE_IN, data: '0x', lcxGas: { standIn: split } }])
        expect(lastSwapCall().lcxGas.standIn).toBe(4_800_000n)
    })
})

// ---- T12: gonderim tarafi gaz (spec 4.3.4, 4.3.5; K25 esleme; K37) ----------------------------------------------------------
// Zincire bagli her sayi (esikler, maxTotal, P + F sinirlari) KAPI_SONUCU'ndan ya da SAYI zincir kimligiyle cagrilan
// lcxMaxTotalGas / lcxSendFallback'ten turetilir. Her EOA testi h.estimateGas cagri sayisini ve argumanini iddia eder: sahte
// tahmin yoksa ya da TypeError firlatsa kural (c) ("baska hata: gasLimit yok") yanlis nedenle yesil olurdu.
const NATIVE_AMOUNT = 1_000_000_000_000_000n
// 'native girdi (Base ETH -> USDC)' testinin build ve mesaj kalibi (korumadan gecmesi icin value, tokenOut ve alanlar birlikte).
const nativeBuild = (over = {}) => build({
    tokenIn: NATIVE, tokenOut: BASE_USDC, totalIn: NATIVE_AMOUNT, minAmountOut: 1_000n, value: NATIVE_AMOUNT.toString(), approval: null, ...over,
})
const nativeMsg = ({ mode, ...over } = {}) => swapMsg({
    mode, inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001',
    lcxQuote: lcxQuote({ tokenIn: NATIVE, tokenOut: BASE_USDC, amountIn: NATIVE_AMOUNT.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE }),
    ...over,
})
// 8453 disindaki zincir: SAYI zincir kimligi, teklifin chainId'si ve spender'i o agin router'i (yoksa teklif eslemesi reddeder).
const chainMsg = (chainId, { mode, ...over } = {}) => swapMsg({ mode, chainId, lcxQuote: lcxQuote({ chainId, spender: LCX_ROUTERS[chainId] }), ...over })
const TOO_LARGE = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'too_large_for_block' }
// K25 kapisinin kendi hatasi (executeAtsTransfer imzadan ve paymaster istegi yapilmadan once firlatir): kod tasir, txHash / userOpHash yok.
const capError = () => Object.assign(new Error('ATS op gazi islem sinirini asti'), { code: ATS_OP_ABOVE_TX_CAP, permanent: true })
const revertError = () => Object.assign(new Error('execution reverted'), { code: 'CALL_EXCEPTION' })
const atsLastCall = () => h.executeAts.mock.calls.at(-1)[0].calls.at(-1)
// Analitik sayimi: derleme bayragi boot'tan ONCE, kullanici onayi sonra.
async function bootCounting() {
    vi.stubEnv('VITE_ANALYTICS_ENABLED', 'true')
    await boot()
    bg.localStore.analytics_enabled = true
    bg.localStore.analytics_consent_version = 2
}

describe('SWAP: gonderim yolu secimi (lcxSendPath)', () => {
    const GAZSIZ = { gasToken: BASE_USDC, bundlerBase: 'https://bundler.test' }
    // [ad, zincir, mesaj eki, beklenen yol]: swap()'in bugunku dal secimi (ATS, sonra gazsiz, sonra duz hesap) ayni kalir.
    const ROWS = [
        ['atsSwap', 8453, { atsSwap: true }, 'ats'],
        ['atsSwap + gasToken (ATS oncelikli)', 8453, { atsSwap: true, ...GAZSIZ }, 'ats'],
        ['gasToken', 8453, GAZSIZ, 'gasless'],
        ['atsSwap false + gasToken', 8453, { atsSwap: false, ...GAZSIZ }, 'gasless'],
        ['bayraksiz', 8453, {}, 'eoa'],
        ['Gnosis: gasToken (gazsiz ag degil)', 100, GAZSIZ, 'eoa'],
        ['Gnosis: atsSwap', 100, { atsSwap: true }, 'ats'],
    ]
    it.each(ROWS)('%s (zincir %i) -> %s', async (_ad, chainId, extra, path) => {
        h.buildMock.mockResolvedValue(build({ chainId }))
        await boot()

        const res = await bg.call(chainMsg(chainId, extra))

        expect(res).toMatchObject({ success: true })
        const kolar = { ats: h.executeAts, gasless: h.executeSponsored, eoa: h.sendTx }
        for (const [ad, fn] of Object.entries(kolar)) {
            if (ad === path) expect(fn, ad).toHaveBeenCalled()
            else expect(fn, ad).not.toHaveBeenCalled()
        }
        expect(h.buildSwapCalls).not.toHaveBeenCalled()
    })
})

describe('SWAP: swap.gas ipucu ve lcxGas tanimlayicisi (T12)', () => {
    it('native girdi, 1 sicrama, ipucu 627841 (ATS): swap cagrisi lcxGas { fallback 1 M, maxTotal, hint } tasir', async () => {
        const b = nativeBuild({ gas: '627841' })
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(nativeMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(h.executeAts.mock.calls[0][0].calls).toHaveLength(1)
        expect(atsLastCall()).toEqual({
            to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data,
            lcxGas: { fallback: 1_000_000n, maxTotal: lcxMaxTotalGas(8453), hint: 627_841n },
        })
    })

    it.each([['gas: null', { gas: null }], ['gas anahtari yok', {}]])('ERC-20 girdi, %s (ATS): swap cagrisi { to, value, data }, lcxGas anahtari yok', async (_ad, over) => {
        const b = build(over)
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        const call = atsLastCall()
        expect(call).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })
        expect('lcxGas' in call).toBe(false)
    })

    // Reddedilen ipucu: hint ve lcxGas yok (1 sicramali rota: baska sebep tanimlayici uretmez). Iki grup.
    // (1) pencere DISI ya da sayisal degeri olmayan: bicim kurali yaninda pencere de reddeder ya da sayi yoktur.
    it.each(['99999', '30000001', '0', 'abc', ' 12', '0x10', null])('reddedilen ipucu %j (pencere disi / sayi degil) -> hint ve lcxGas yok', async (gas) => {
        expect(parseLcxGasHint(gas)).toBeNull()
        const b = nativeBuild({ gas })
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(nativeMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        const call = atsLastCall()
        expect(call).toEqual({ to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data })
        expect('lcxGas' in call).toBe(false)
    })

    // (2) pencere ICI, yalniz bicim ya da tur kuralinin reddettigi (K33): gevsetilmis bir ayristirici (String, trim, Number, BigInt)
    // bunlari 409 407 ya da 1 000 000 okur ve lcxGas.hint cikarirdi. Pencere icinde olduklari Number() okumasiyla dogrulanir.
    it.each([409407, ' 409407', '409407 ', '0x63F3F', '409407\n', '+409407', '1e6'])('reddedilen ipucu %j (pencere ICI, yalniz bicim / tur) -> hint ve lcxGas yok', async (gas) => {
        expect(parseLcxGasHint(gas)).toBeNull()
        const gevsek = Number(gas)
        expect(gevsek).toBeGreaterThanOrEqual(100_000)
        expect(gevsek).toBeLessThanOrEqual(30_000_000)
        const b = nativeBuild({ gas })
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(nativeMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        const call = atsLastCall()
        expect(call).toEqual({ to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data })
        expect('lcxGas' in call).toBe(false)
    })

    it.each([['100000', 100_000n], ['30000000', 30_000_000n]])('pencere sinirlari kabul: ipucu %s -> hint %s', async (gas, hint) => {
        h.buildMock.mockResolvedValue(nativeBuild({ gas }))
        await boot()

        expect(await bg.call(nativeMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(atsLastCall().lcxGas).toEqual({ fallback: 1_000_000n, maxTotal: lcxMaxTotalGas(8453), hint })
    })

    it('lcxGas yalniz ATS cagrisini tasir: duz hesapta ve gazsiz yolda { to, value, data } (P = 3, ipucusuz; K27.1), estimateGas cagrilmaz', async () => {
        const b = build({ hops: 3 })
        h.buildMock.mockResolvedValue(b)
        const bekle = { fallback: 1_200_000n, maxTotal: lcxMaxTotalGas(8453) }
        await boot()

        await bg.call(swapMsg({ mode: 'ats' }))
        expect(h.executeAts.mock.calls[0][0].calls.at(-1).lcxGas).toEqual(bekle)
        expect(h.executeAts.mock.calls[0][0].calls[0]).not.toHaveProperty('lcxGas') // onay cagrisi tanimlayici tasimaz

        await bg.call(swapMsg({ mode: 'gasless' }))
        for (const c of h.executeSponsored.mock.calls[0][0].calls) expect('lcxGas' in c).toBe(false)
        expect(h.executeSponsored.mock.calls[0][0].calls.at(-1)).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })

        await bg.call(swapMsg())
        for (const [req] of h.sendTx.mock.calls) expect('lcxGas' in req).toBe(false)
        expect(h.sendTx.mock.calls.at(-1)[0]).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })
        expect(h.estimateGas).not.toHaveBeenCalled() // ne ipucu ne maker: ethers kendi tahminini yapar
    })

    it('2 sicramali, ipucusuz rota hicbir yolda lcxGas tasimaz (K27.1: yedek bugunku 1 M)', async () => {
        const b = build({ hops: 2 })
        h.buildMock.mockResolvedValue(b)
        await boot()

        for (const mode of MODES) await bg.call(swapMsg({ mode }))

        expect(atsLastCall()).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })
        expect('lcxGas' in atsLastCall()).toBe(false)
        for (const c of h.executeSponsored.mock.calls[0][0].calls) expect('lcxGas' in c).toBe(false)
        for (const [req] of h.sendTx.mock.calls) expect('lcxGas' in req).toBe(false)
        expect(h.estimateGas).not.toHaveBeenCalled()
    })
})

describe('SWAP: tavan kurali her fn icin (imzadan ve ucretten once)', () => {
    const { swapSplitFirstRefused: first, chain } = KAPI_SONUCU
    // [sinif, zincir, ilk reddedilen sicrama]: 24 M sinifi / 16,48 M sinifi / Gnosis (router B).
    const CLASSES = [['24 M sinifi', chain.c24m, first.c24m], ['16,48 M sinifi', chain.c16m, first.c16m], ['Gnosis', chain.gnosis, first.gnosis]]

    it.each(CLASSES)('%s (zincir %i): swapSplit %i sicrama -> too_large_for_block; imza yok, izin okunmaz', async (_ad, chainId, refused) => {
        expect(lcxSendFallback('swapSplit', refused)).toBeGreaterThan(lcxMaxTotalGas(chainId))
        h.buildMock.mockResolvedValue(build({ chainId, hops: refused }))
        await boot()

        expect(await bg.call(chainMsg(chainId, { mode: 'ats' }))).toEqual(TOO_LARGE)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it.each(CLASSES)('%s (zincir %i): son gecen %i - 1 sicrama gecer ve yedegini tasir', async (_ad, chainId, refused) => {
        const hops = refused - 1
        expect(lcxSendFallback('swapSplit', hops)).toBeLessThanOrEqual(lcxMaxTotalGas(chainId))
        const b = build({ chainId, hops })
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(chainMsg(chainId, { mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(atsLastCall()).toEqual({
            to: LCX_ROUTERS[chainId], value: 0n, data: b.tx.data,
            lcxGas: { fallback: lcxSendFallback('swapSplit', hops), maxTotal: lcxMaxTotalGas(chainId) },
        })
    })

    it('407 sicramali dusman govde (65 508 bayt): koruma 1x butceyle gecirir, tavan kurali reddeder; ogrenen tabana yazilmaz', async () => {
        const b = build({ hops: 407 })
        expect((b.tx.data.length - 2) / 2).toBe(65_508)
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(TOO_LARGE)

        expectNothingSigned()
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
    })

    it('408 sicrama (65 668 bayt): T5 boyut kurali LCX_TX_MISMATCH data ile reddeder', async () => {
        const b = build({ hops: 408 })
        expect((b.tx.data.length - 2) / 2).toBe(65_668)
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'data' })

        expectNothingSigned()
    })
})

// K30.3: tavan kurali, cagri listesi KURULMADAN once kosar. Gozlem yolu: bu donanimda calls.js gercektir ve ERC-20 girdide
// buildLcxCalls'a girmenin tek gozlenebilir dis etkisi allowance okumasidir (h.providerCall); sifir cagri <=> buildLcxCalls'a
// ulasilmadi. Permit2 govdesinde approvalTargetFor her siralamada buildLcxCalls'tan once firlatir: orada ayirt eden yanit govdesidir.
describe('SWAP: tavan kurali cagrilar kurulmadan ONCE (K30.3)', () => {
    const REFUSED = KAPI_SONUCU.swapSplitFirstRefused.c16m

    it.each(MODES)('Permit2 onayli govde, ilk reddedilen sicrama -> too_large_for_block (LCX_TX_MISMATCH approval DEGIL); izin okunmaz (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ hops: REFUSED, approval: { target: PERMIT2 } }))
        await boot()

        expect(await bg.call(swapMsg({ mode }))).toEqual(TOO_LARGE)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
    })

    it.each(MODES)('kontrol satiri: ayni govde bir sicrama eksikle LCX_TX_MISMATCH approval (sira yalniz tavan asiminda one gecer) (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ hops: REFUSED - 1, approval: { target: PERMIT2 } }))
        await boot()

        expect(await bg.call(swapMsg({ mode }))).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'approval' })

        expectNothingSigned()
    })

    it.each(MODES)('router onayli govde, ilk reddedilen sicrama -> too_large_for_block ve h.providerCall SIFIR cagri (cagrilar kurulduktan sonra ret allowance okurdu) (%s)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ hops: REFUSED }))
        await boot()

        expect(await bg.call(swapMsg({ mode }))).toEqual(TOO_LARGE)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
    })
})

describe('SWAP: duz hesap (EOA) gasLimit (T12)', () => {
    // Tahmine verilen nesne gonderilen nesne DEGILDIR (kural a): vitest mock.calls basvuruyu saklar; ayni nesneye sonradan gasLimit
    // yazilsaydi tahmin argumani iddiasi kirmizi olurdu.
    function expectEstimateOf(b, value) {
        expect(h.estimateGas).toHaveBeenCalledTimes(1)
        const arg = h.estimateGas.mock.calls[0][0]
        expect(arg).toEqual({ to: ROUTER_A, value, data: b.tx.data })
        expect('gasLimit' in arg).toBe(false)
    }

    it.each([
        ['yerel 400_000n, ipucu 627841 (ipucu yukseltir)', 400_000n, 627_841n],
        ['yerel 200_000n (ipucu > 2 x yerel atilir)', 200_000n, 200_000n],
    ])('native girdi: %s -> gasLimit %s', async (_ad, local, beklenen) => {
        const b = nativeBuild({ gas: '627841' })
        h.buildMock.mockResolvedValue(b)
        h.estimateGas.mockResolvedValue(local)
        await boot()

        expect(await bg.call(nativeMsg())).toEqual({ success: true, hash: '0xsent1' })

        expectEstimateOf(b, NATIVE_AMOUNT)
        expect(h.sendTx).toHaveBeenCalledTimes(1)
        expect(h.sendTx.mock.calls[0][0]).toEqual({ to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data, gasLimit: beklenen })
    })

    it.each([['bos sonuc', undefined], ['0n', 0n]])('tahmin SAYI donmezse (%s) gasLimit eklenmez: istek { to, value, data }', async (_ad, sonuc) => {
        const b = nativeBuild({ gas: '627841' })
        h.buildMock.mockResolvedValue(b)
        h.estimateGas.mockResolvedValue(sonuc)
        await boot()

        expect(await bg.call(nativeMsg())).toEqual({ success: true, hash: '0xsent1' })

        expectEstimateOf(b, NATIVE_AMOUNT)
        const req = h.sendTx.mock.calls[0][0]
        expect(req).toEqual({ to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data })
        expect('gasLimit' in req).toBe(false)
    })

    it.each([
        ['RPC kopmasi (Error)', () => new Error('rpc down')],
        ['kodlu ama revert OLMAYAN RPC hatasi (TIMEOUT: yalniz CALL_EXCEPTION kural b ye girer)', () => Object.assign(new Error('timeout'), { code: 'TIMEOUT' })],
        ['nesne olmayan ret (null; e?.code kural c ye duser, TypeError firlatmaz)', () => null],
    ])('baska hata: %s -> gasLimit HIC eklenmez, takas gonderilir', async (_ad, hata) => {
        const b = nativeBuild({ gas: '627841' })
        h.buildMock.mockResolvedValue(b)
        h.estimateGas.mockImplementation(async () => { throw hata() })
        await boot()

        expect(await bg.call(nativeMsg())).toEqual({ success: true, hash: '0xsent1' })

        expectEstimateOf(b, NATIVE_AMOUNT)
        const req = h.sendTx.mock.calls[0][0]
        expect(req).toEqual({ to: ROUTER_A, value: NATIVE_AMOUNT, data: b.tx.data })
        expect('gasLimit' in req).toBe(false)
    })

    it('ipucu ve maker yoksa estimateGas hic cagrilmaz ve istek { to, value, data } aynen gider', async () => {
        const b = build()
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(swapMsg())).toEqual({ success: true, hash: '0xsent2' })

        expect(h.estimateGas).not.toHaveBeenCalled()
        expect(h.sendTx.mock.calls.at(-1)[0]).toEqual({ to: ROUTER_A, value: 0n, data: b.tx.data })
    })

    // K37: CALL_EXCEPTION'in sonucu, BU cagrida bir islemin gonderilip gonderilmedigine baglidir. Yeniden denenemeyen kayit: kart ve sayim.
    describe('tahmin CALL_EXCEPTION (revert) ile biter (K37)', () => {
        it.each([
            ['native girdi (onay yok)', () => { h.buildMock.mockResolvedValue(nativeBuild({ gas: '627841' })) }, () => nativeMsg(), NATIVE_AMOUNT],
            ['ERC-20 girdi + yeten izin (onay gonderilmedi)', () => {
                h.providerCall.mockResolvedValue(allowanceReply(AMOUNT_IN))
                h.buildMock.mockResolvedValue(build({ gas: '627841' }))
            }, () => swapMsg(), 0n],
        ])('(b1) hicbir sey gonderilmedi, %s -> route_not_executable; takas imzalanmaz; kart error, hata sayilir', async (_ad, kur, msgOf, value) => {
            kur()
            h.estimateGas.mockRejectedValue(revertError())
            await bootCounting()

            expect(await bg.call(msgOf())).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'route_not_executable' })

            expect(h.sendTx).not.toHaveBeenCalled()
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            const b = await h.buildMock.mock.results[0].value
            expect(h.estimateGas.mock.calls[0][0]).toEqual({ to: ROUTER_A, value, data: b.tx.data })
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: 'LCX_UNAVAILABLE' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
        })

        it('(b2) onay gonderildi (ERC-20, izin 0): kodsuz hata govdesi, takas GONDERILMEZ; kart error ham sebeple, hata sayilir', async () => {
            h.buildMock.mockResolvedValue(build({ gas: '627841' }))
            h.estimateGas.mockImplementation(async () => { order.push('estimate'); throw revertError() })
            await bootCounting()

            const res = await bg.call(swapMsg())

            // Tam esitlik: ne code ne lcxCode anahtari var (iki ekran "hicbir sey gonderilmedi" demez).
            expect(res).toEqual({ error: 'execution reverted' })
            expect(h.sendTx).toHaveBeenCalledTimes(1)
            expect(h.sendTx.mock.calls[0][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) })
            // Tahmin onay makbuzundan SONRA kosar.
            expect(order).toEqual(['send:0xsent1', 'wait:0xsent1', 'estimate'])
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: null, error: 'execution reverted' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
            expect(bg.localStore.analytics_counts).not.toHaveProperty('swap') // basari sayilmadi
        })

        // "Gonderildi" olcutu onay SAYISI degil, en az bir onay gonderilmis olmasidir: 0 < izin < tutar iki onay gonderir
        // (approve(0), approve(tutar)) ve takas listesinde uc cagri vardir. route_not_executable "hicbir sey gonderilmedi" demektir:
        // iki onay mine edilmisken bu cumle YANLIS olurdu.
        it('(b2) kismi izin: IKI onay gonderildi (approve 0, approve tutar), takas GONDERILMEZ; kodsuz hata govdesi, kart error, hata sayilir', async () => {
            h.providerCall.mockResolvedValue(allowanceReply(1n))
            h.buildMock.mockResolvedValue(build({ gas: '627841' }))
            h.estimateGas.mockImplementation(async () => { order.push('estimate'); throw revertError() })
            await bootCounting()

            const res = await bg.call(swapMsg())

            expect(res).toEqual({ error: 'execution reverted' })
            expect(h.sendTx).toHaveBeenCalledTimes(2)
            expect(h.sendTx.mock.calls[0][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, 0n) })
            expect(h.sendTx.mock.calls[1][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(ROUTER_A, AMOUNT_IN) })
            // Tahmin IKINCI onayin makbuzundan sonra kosar; takas hic gonderilmez.
            expect(order).toEqual(['send:0xsent1', 'wait:0xsent1', 'send:0xsent2', 'wait:0xsent2', 'estimate'])
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: null, error: 'execution reverted' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
        })
    })
})

describe('SWAP: K25 esleme: ATS_OP_ABOVE_TX_CAP -> too_large_for_block', () => {
    it('LCX teklifli ATS takasi: yanit too_large_for_block; executeAts tam 1 cagri, baska imza yolu yok', async () => {
        h.executeAts.mockRejectedValueOnce(capError())
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(TOO_LARGE)

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(h.sendTx).not.toHaveBeenCalled()
        expect(h.executeSponsored).not.toHaveBeenCalled()
    })

    it('ayni hata LCX teklifi OLMAYAN takasta eslenmez: ham ileti', async () => {
        h.executeAts.mockRejectedValueOnce(capError())
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: undefined }))).toEqual({ error: 'ATS op gazi islem sinirini asti' })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(h.buildMock).not.toHaveBeenCalled()
    })

    // Eslenmeyen bicimler (LCX teklifli ATS takasi): yanit bugunku gibi { error: <o hatanin iletisi> }.
    it.each([
        ["ucret tavani hatasinin GERCEK bicimi (code yok, atsFeeCeiling isareti; K35.14)", () => Object.assign(new Error('ATS ucreti onaylanan tutari asti'), { permanent: true, atsFeeCeiling: { callGasLimit: '2500000' } })],
        ['hicbir isaret tasimayan hata', () => new Error('sponsor reddi')],
        ['ATS_PREVIEW_ON_SEND (K35.11a: genel hata yolunda kalir)', () => Object.assign(new Error('onizleme tanimlayicisi gonderim yoluna giremez; gonderilmedi'), { permanent: true, code: ATS_PREVIEW_ON_SEND })],
        // K47: kod dizgesi sunucudan da gelebilir (GaslessError.code, atsPaymaster sendOneOp e.code kopyasi); gonderim sonrasi isareti
        // tasiyan hata "hicbir sey gonderilmedi" retine DONUSTURULMEZ: ham iletisi ve gonderim sonrasi yolu (sayilmaz, kart) kalir.
        ['op calismis olabilir (opMayHaveRun) + ATS_OP_ABOVE_TX_CAP kodu', () => Object.assign(new Error('islem sonucu dogrulanamadi: op ZINCIRDE CALISMIS olabilir'), { permanent: true, opMayHaveRun: true, code: ATS_OP_ABOVE_TX_CAP })],
        ['userOpHash tasiyan hata + ATS_OP_ABOVE_TX_CAP kodu', () => Object.assign(new Error('relay cagrisi basarisiz; op zincire inmis olabilir'), { userOpHash: '0xabc', code: ATS_OP_ABOVE_TX_CAP })],
        ['opSuccess false (zincirde revert) + ATS_OP_ABOVE_TX_CAP kodu', () => Object.assign(new Error('op zincirde revert oldu'), { opSuccess: false, code: ATS_OP_ABOVE_TX_CAP })],
    ])('eslenmez: %s', async (_ad, hata) => {
        const e = hata()
        h.executeAts.mockRejectedValueOnce(e)
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: e.message })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error' }) // genel hata yolu: kart bugunku gibi
    })

    // txHash ve opSuccess null ATS yolunda atsSendOutcome ile 'unverified'a gider: esleme orada hic gorunmez. Ayni isaretler gazsiz yolda
    // (ATS yorumlayicisi yok, dis catch dogrudan reddeder) eslemenin kendisini gorunur kilar; kontrol satiri: isaretsiz ayni hata orada eslenir.
    it.each([
        ['txHash tasiyan hata (relay cevap verdi, makbuz dogrulanamadi) + ATS_OP_ABOVE_TX_CAP kodu', () => Object.assign(new Error('makbuz dogrulanamadi'), { txHash: '0xdead', code: ATS_OP_ABOVE_TX_CAP })],
        ['opSuccess null (op sonucu dogrulanamadi) + ATS_OP_ABOVE_TX_CAP kodu', () => Object.assign(new Error('op sonucu dogrulanamadi'), { opSuccess: null, code: ATS_OP_ABOVE_TX_CAP })],
    ])('eslenmez (gazsiz yol, ATS yorumlayicisi olmadan): %s', async (_ad, hata) => {
        const e = hata()
        h.executeSponsored.mockRejectedValueOnce(e)
        await boot()

        expect(await bg.call(swapMsg({ mode: 'gasless' }))).toEqual({ error: e.message })

        expect(h.executeSponsored).toHaveBeenCalledTimes(1)
        expect(h.executeAts).not.toHaveBeenCalled()
        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error' })
    })

    it('kontrol: isaretsiz ayni hata gazsiz yolda da eslenir (yukaridaki satirlar isaret yuzunden eslenmez)', async () => {
        h.executeSponsored.mockRejectedValueOnce(capError())
        await boot()

        expect(await bg.call(swapMsg({ mode: 'gasless' }))).toEqual(TOO_LARGE)

        expect(h.executeSponsored).toHaveBeenCalledTimes(1)
        expect(h.executeAts).not.toHaveBeenCalled()
    })

    it('kaynak: lcxTxCapRefusal tanimi swap() govdesinin disindadir; govde icinde yalniz } catch (error) sonrasinda cagrilir', () => {
        const kaynak = readFileSync(new URL('./background.js', import.meta.url), 'utf8')
        const swapGovdesi = blokGovdesi(kaynak, /async function swap\(/)
        expect(swapGovdesi).not.toBeNull()
        expect(yorumsuz(kaynak)).toMatch(/function lcxTxCapRefusal\(/)
        expect(swapGovdesi).not.toMatch(/function lcxTxCapRefusal\(/)
        const catchAt = swapGovdesi.indexOf('} catch (error) {')
        expect(catchAt).toBeGreaterThan(-1)
        const cagrilar = [...swapGovdesi.matchAll(/lcxTxCapRefusal\(/g)].map((m) => m.index)
        expect(cagrilar).toHaveLength(1)
        expect(cagrilar[0]).toBeGreaterThan(catchAt)
    })
})

describe("ATS_SWAP_FEE_QUOTE ve SWAP: routeHops'suz onizleme (T12)", () => {
    it('routeHops yok: onizleme standIn 4_800_000n (usdIn 10: maker olasi degil), ayni teklifle 1 sicramali build in SWAP i tavandan gecer', async () => {
        await boot()

        const q = lcxQuote({ usdIn: 10 })
        expect(await bg.call(feeMsg({ lcxQuote: q }))).toMatchObject({ success: true, estimated: true })
        const standIn = h.quoteAts.mock.calls.at(-1)[0].calls.at(-1).lcxGas.standIn
        // T14 listeyi doldurunca pin kaymasin: beklenen sayi usdIn 10 ile maker listesinden bagimsiz ([]) turetilir.
        expect(standIn).toBe(lcxPreviewGas({ chainId: 8453, tokenIn: BASE_USDC, hops: undefined, usdIn: 10, chains: [] }))
        expect(standIn).toBe(4_800_000n)

        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: q }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(standIn).toBeGreaterThanOrEqual(lcxSendFallback('swapSplit', 1))
        expect(lcxSendFallback('swapSplit', 1)).toBeLessThanOrEqual(lcxMaxTotalGas(8453))
    })
})

// ---- T13: imzadan once ret hayalet kart birakmaz ve sayilmaz; ogrenen taban yazma tarafi (spec 4.4.4, 4.3.6) ----------------------
// Kural: prepareLcxSwap DONMEDEN once firlayan LcxExecError (ve K25: ATS_OP_ABOVE_TX_CAP) imzadan once retdir: kart silinir, takas hatasi
// sayilmaz. prepareLcxSwap dondukten sonraki her hata (ONCHAIN_FAILED, route_not_executable, K37'nin kodsuz govdesi, ucret tavani,
// ATS_PREVIEW_ON_SEND, LcxExecError olmayan hazirlik hatasi) eski yolda kalir: hata karti + sayim. Sayim atesle-unut yazilir: her sayim
// iddiasindan ONCE `await settle()` (yoksa iddia reddi SAYAN kodda da yesil kalirdi).
const CEILING_MSG = 'ATS ucreti onaylanan tutari asti'
const ceilingError = (callGasLimit = '2500000') => Object.assign(new Error(CEILING_MSG), { permanent: true, atsFeeCeiling: { callGasLimit } })

// prepareLcxSwap ICINDE biten retler: [ad, kurulum, mesaj ekleri, beklenen yanit govdesi (bugunkuyle AYNI)]. maker_unsupported burada YOK:
// gercek koruma makerSwap'i T14'e kadar `selector` ile reddeder (kart iddiasi background.lcxMakerGas.test.js'tedir).
const PRE_SIGN_REFUSALS = [
    ['LCX_REQUOTE (suresi dolmus)', () => {}, () => ({ lcxQuote: lcxQuote({ expiresAt: nowSec() - 1 }) }), { error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }],
    ['LCX_QUOTE_MISMATCH (tutar)', () => {}, () => ({ amount: '3' }), { error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' }],
    ['LCX_TX_MISMATCH (recipient)', () => h.buildMock.mockResolvedValue(build({ recipient: OTHER })), () => ({}), { error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'recipient' }],
    ['INSUFFICIENT_BALANCE', () => h.balance.mockResolvedValue(AMOUNT_IN - 1n), () => ({}), { error: 'INSUFFICIENT_BALANCE', code: 'INSUFFICIENT_BALANCE' }],
    ['build reddi use_rwa', () => h.buildMock.mockRejectedValue(new LcxRefusalError('use_rwa')), () => ({}), { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'use_rwa' }],
    ['LcxUnavailableError(timeout)', () => h.buildMock.mockRejectedValue(new LcxUnavailableError('timeout')), () => ({}), { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' }],
    ['too_large_for_block (ilk reddedilen sicrama sayisinda swapSplit)', () => h.buildMock.mockResolvedValue(build({ hops: KAPI_SONUCU.swapSplitFirstRefused.c16m })), () => ({}), TOO_LARGE],
]
// K25 (YALNIZ ATS modu; gazsiz ve duz yolda bu kod uretilemez): prepareLcxSwap DONMUSTUR, kapi executeAtsTransfer'dedir.
const K25_ROW = ['K25: ATS_OP_ABOVE_TX_CAP (prepareLcxSwap dondu)', () => h.executeAts.mockRejectedValueOnce(capError()), () => ({}), TOO_LARGE]

describe('SWAP: kart silme matrisi (imzadan once ret: kart yok, sayim yok)', () => {
    describe.each(MODES)('%s modu', (mode) => {
        it.each(PRE_SIGN_REFUSALS)('%s', async (_ad, kur, over, beklenen) => {
            kur()
            await boot()

            expect(await bg.call(swapMsg({ mode, ...over() }))).toEqual(beklenen)

            await settle()
            expect(cards()).toEqual([])
            expectNothingSigned()
        })
    })

    it('K25 (ATS): ATS_OP_ABOVE_TX_CAP -> too_large_for_block; prepareLcxSwap dondu (build + izin okumasi var), executeAts tam 1 cagri, kart yok, ogrenilmez', async () => {
        const [, kur, , beklenen] = K25_ROW
        kur()
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(beklenen)

        await settle()
        expect(cards()).toEqual([])
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).toHaveBeenCalledTimes(1) // hazirlik donmustur: onay hedefi icin izin zincirden okundu
        expect(h.executeAts).toHaveBeenCalledTimes(1)
        // expectNothingSigned executeAts'i da sayar: burada yalniz geri kalan imza / gonderim yollari ve bugunku motor.
        for (const m of [h.executeSponsored, h.sendTx, h.bundlerToken, h.buildSwapCalls, h.executeSwap, h.saleExec]) expect(m).not.toHaveBeenCalled()
        // Ogrenme yalniz tavan isaretli hatada (atsFeeCeilingOf dolu): kapinin kendi hatasi isaret tasimaz.
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
    })

    it('komsu: reddedilen SWAP ardindan basarili SWAP tek kart birakir (basari)', async () => {
        h.buildMock.mockResolvedValueOnce(build({ recipient: OTHER }))
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toMatchObject({ error: 'LCX_TX_MISMATCH' })
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        await settle()
        expect(cards()).toHaveLength(1)
        expect(cards()[0].status).toBe('success')
    })

    it('komsu: art arda iki ret kart birakmaz', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toMatchObject({ error: 'LCX_TX_MISMATCH' })
        expect(await bg.call(swapMsg({ mode: 'ats' }))).toMatchObject({ error: 'LCX_TX_MISMATCH' })

        await settle()
        expect(cards()).toEqual([])
    })

    // Silme YALNIZ ret edilen basisin kendi kartini siler: baska islemlerin kartlari (txHash'li 'processing': kurtarma yalniz ondan cozer;
    // 'queued'; gecmisteki 'error') aynen kalir. "Takili kartlari temizle" tipi bir yazim (durum suzgeci, hepsini sil) burada kirilir.
    const YABANCI_KARTLAR = () => [
        { id: 'yabanci-1', status: 'processing', meta: { txHash: '0xabc', type: 'Swap', chainId: 8453 }, timestamp: 1, accountKey: 'a-1' },
        { id: 'yabanci-2', status: 'queued', meta: { type: 'Send' }, timestamp: 2, accountKey: 'a-1' },
        { id: 'yabanci-3', status: 'error', meta: {}, timestamp: 3, accountKey: 'a-1' },
    ]

    it.each(MODES)('yabanci kartlar aynen kalir: LCX_TX_MISMATCH reddi (%s modu)', async (mode) => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()
        bg.localStore.current_transactions = YABANCI_KARTLAR()

        expect(await bg.call(swapMsg({ mode }))).toMatchObject({ error: 'LCX_TX_MISMATCH' })

        await settle()
        expect(cards()).toEqual(YABANCI_KARTLAR())
    })

    it('yabanci kartlar aynen kalir: K25 reddi (prepareLcxSwap dondu)', async () => {
        h.executeAts.mockRejectedValueOnce(capError())
        await boot()
        bg.localStore.current_transactions = YABANCI_KARTLAR()

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual(TOO_LARGE)

        await settle()
        expect(cards()).toEqual(YABANCI_KARTLAR())
    })

    // Silme try/catch'siz olsaydi depo hatasi reject'i atlatir ve acilir pencere hic yanit almazdi (processQueue yalniz gunluge yazar).
    // Kart iddiasi YOK: silme yazilamadi, kalan kart `processing` durumundadir (iz iddiasi asagida).
    it('silme korumasi: kartin silinmesi (bos liste yazimi) reddedilse de yanit gelir', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()
        const real = bg.chrome.storage.local.set.getMockImplementation()
        bg.chrome.storage.local.set.mockImplementation(async (o) => {
            if (Object.hasOwn(o, 'current_transactions') && o.current_transactions.length === 0) throw new Error('storage kapali')
            return real(o)
        })

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'recipient' })

        expectNothingSigned()
        // Iz (K49): depo hatasi bir kez ve SABIT etiketle gunluge gecer (adres, tutar, anahtar ya da hata iletisi YOK): kalan kartin
        // nedeni gorunur olur.
        await settle()
        expect(console.warn.mock.calls.filter(([m]) => String(m).startsWith('LCX ret'))).toEqual([['LCX ret: kart silinemedi']])
        expect(JSON.stringify([...console.warn.mock.calls, ...console.error.mock.calls])).not.toContain('storage kapali')
    })
})

// ---- T13 tur 1 (K49): ret yaniti kart silmeyi SINIRSIZ beklemez ---------------------------------------------------------------------
// Silme depoya yazar. chrome.storage.local.set hic donmezse yanit gelmez ve transactionQueue gorevi bitmedigi icin sonraki her islem de
// tikanir (T13 oncesi ret yaniti depoya bagli degildi). Bekleme en cok 500 ms (ogrenen tabanin ayna sinirlariyla ayni); silme sinirdan
// sonra da surer (depo dondugunde kart silinir).
describe('SWAP: imzadan once ret: kart silme yaniti ve kuyrugu tutmaz', () => {
    const TIMEOUT = Symbol('TIMEOUT')
    const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, TIMEOUT))])
    // current_transactions yazimlari release() cagrilana dek doner; diger yazimlar (analitik, oturum) gercek uygulamaya gider.
    function hangCardWrites() {
        const real = bg.chrome.storage.local.set.getMockImplementation()
        let release
        const gate = new Promise((r) => { release = r })
        bg.chrome.storage.local.set.mockImplementation((o) => (Object.hasOwn(o, 'current_transactions') ? gate.then(() => real(o)) : real(o)))
        return release
    }

    it('kart yazimi hic donmese de ret yaniti gelir', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()
        hangCardWrites()

        expect(await within(bg.call(swapMsg({ mode: 'ats' })), 4000)).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'recipient' })
    }, 15000)

    it('asili silmeden sonra siradaki gecerli SWAP kuyrukta tikanmaz: yanit gelir, executeAts calisir', async () => {
        h.buildMock.mockResolvedValueOnce(build({ recipient: OTHER }))
        await boot()
        hangCardWrites()

        const first = within(bg.call(swapMsg({ mode: 'ats' })), 4000)
        const second = within(bg.call(swapMsg({ mode: 'ats' })), 4000)

        expect(await first).toMatchObject({ error: 'LCX_TX_MISMATCH' })
        expect(await second).toEqual({ success: true, hash: '0xuserop' })
        expect(h.executeAts).toHaveBeenCalledTimes(1)
    }, 15000)

    it('silme sinirdan sonra da surer: depo dondugunde kart silinir', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()
        const release = hangCardWrites()

        expect(await within(bg.call(swapMsg({ mode: 'ats' })), 4000)).toMatchObject({ error: 'LCX_TX_MISMATCH' })
        release()
        await settle()

        expect(cards()).toEqual([])
    }, 15000)

    // Sinir beklemeyi KALDIRMAZ: yavas ama saglikli depoda (silme yazimi 150 ms) yanit silmeden SONRA gelir (silme beklenmeden yanitlansa
    // arayuz bir an hayalet karti gorurdu). Iddia `settle()`siz: kart yanit geldiginde zaten silinmistir.
    it('yavas ama saglikli depoda yanit kart silindikten SONRA gelir ve iz birakmaz', async () => {
        h.buildMock.mockResolvedValue(build({ recipient: OTHER }))
        await boot()
        const real = bg.chrome.storage.local.set.getMockImplementation()
        bg.chrome.storage.local.set.mockImplementation((o) => (
            Object.hasOwn(o, 'current_transactions') && o.current_transactions.length === 0
                ? new Promise((r) => setTimeout(r, 150)).then(() => real(o))
                : real(o)
        ))

        expect(await bg.call(swapMsg({ mode: 'ats' }))).toMatchObject({ error: 'LCX_TX_MISMATCH' })

        expect(cards()).toEqual([]) // settle YOK
        expect(console.warn.mock.calls.filter(([m]) => String(m).startsWith('LCX ret'))).toEqual([])
    })
})

describe('SWAP: imzadan once ret sayilmaz, onay revert i sayilir (analitik)', () => {
    // Her satir kendi boot'unda: pozitif kontrol ONCE (3c tipi onay revert'u: sayim 1 ve kart error), sonra ret sayimi DEGISTIRMEZ.
    it.each([...PRE_SIGN_REFUSALS, K25_ROW])('%s', async (_ad, kur, over, beklenen) => {
        h.sendTx.mockImplementation(async () => txResponse('0xapprove', { status: 0 }))
        await bootCounting()
        expect(await bg.call(swapMsg())).toEqual({ error: 'ONCHAIN_FAILED', code: 'ONCHAIN_FAILED' })
        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: 'ONCHAIN_FAILED' } })
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })

        kur()
        expect(await bg.call(swapMsg({ mode: 'ats', ...over() }))).toEqual(beklenen)

        await settle()
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })
        expect(cards()).toHaveLength(1) // yalniz pozitif kontrolun karti
    })
})

describe('SWAP: hazirlik sonrasi hatalar kart ve sayim korur', () => {
    // prepareLcxSwap DONDU (ya da LCX olmayan takas): hata karti ve takas hatasi sayimi bugunku gibi.
    const ROWS = [
        ['executeAts reddi (kodsuz)', () => h.executeAts.mockRejectedValueOnce(new Error('sponsor reddi')), () => swapMsg({ mode: 'ats' }), { error: 'sponsor reddi' }],
        // xc-fee-pending DEGIL: isUncountedGateFailure onu bilerek saymaz.
        ['executeAts reddi (ATS_OP_ABOVE_TX_CAP DISI kod: paymaster-paused)', () => h.executeAts.mockRejectedValueOnce(Object.assign(new Error('paymaster duraklatildi'), { code: 'paymaster-paused', permanent: true })), () => swapMsg({ mode: 'ats' }), { error: 'paymaster duraklatildi' }],
        // K35.11(a): hicbir sey gonderilmedi ama bir programlama hatasidir ve gorunur kalmalidir.
        ['ATS_PREVIEW_ON_SEND', () => h.executeAts.mockRejectedValueOnce(Object.assign(new Error('onizleme tanimlayicisi gonderim yoluna giremez; gonderilmedi'), { code: ATS_PREVIEW_ON_SEND, permanent: true })), () => swapMsg({ mode: 'ats' }), { error: 'onizleme tanimlayicisi gonderim yoluna giremez; gonderilmedi' }],
        ['ucret tavani asimi (atsFeeCeiling isareti, kod yok)', () => h.executeAts.mockRejectedValueOnce(ceilingError()), () => swapMsg({ mode: 'ats' }), { error: CEILING_MSG }],
        // K37 iki durum (T12'nin iki testinin kurulumu): duz hesapta CALL_EXCEPTION; ayri bir ucuncu 'EOA' satiri yoktur.
        ['K37 (b1) hicbir sey gonderilmedi: native girdi', () => { h.buildMock.mockResolvedValue(nativeBuild({ gas: '627841' })); h.estimateGas.mockRejectedValue(revertError()) }, () => nativeMsg(), { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'route_not_executable' }],
        ['K37 (b1) hicbir sey gonderilmedi: ERC-20 + yeten izin', () => { h.providerCall.mockResolvedValue(allowanceReply(AMOUNT_IN)); h.buildMock.mockResolvedValue(build({ gas: '627841' })); h.estimateGas.mockRejectedValue(revertError()) }, () => swapMsg(), { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'route_not_executable' }],
        ['K37 (b2) onay gonderildi: ERC-20, izin 0 (kodsuz govde)', () => { h.buildMock.mockResolvedValue(build({ gas: '627841' })); h.estimateGas.mockRejectedValue(revertError()) }, () => swapMsg(), { error: 'execution reverted' }],
        ['LcxExecError olmayan hazirlik hatasi (izin okunamadi)', () => h.providerCall.mockRejectedValue(new Error('rpc down')), () => swapMsg({ mode: 'ats' }), { error: 'rpc down' }],
        ['LCX olmayan takas (lcxQuote yok): executeSwap reddi', () => h.executeSwap.mockRejectedValue(new Error('swap down')), () => swapMsg({ lcxQuote: undefined }), { error: 'swap down' }],
    ]

    it.each(ROWS)('%s -> kart error, takas hatasi +1', async (_ad, kur, msgOf, beklenen) => {
        kur()
        await bootCounting()

        expect(await bg.call(msgOf())).toEqual(beklenen)

        await settle()
        expect(cards()).toHaveLength(1)
        expect(cards()[0].status).toBe('error')
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })
    })
})

describe('SWAP: ogrenen taban servis isi yeniden baslamasindan sag cikar', () => {
    const KEY_USDC_WETH = `8453|${BASE_USDC.toLowerCase()}|${BASE_WETH.toLowerCase()}`
    const KEY_WETH_USDC = `8453|${BASE_WETH.toLowerCase()}|${BASE_USDC.toLowerCase()}`
    const KEY_NATIVE_USDC = `8453|${NATIVE}|${BASE_USDC.toLowerCase()}`
    // routeHops 1 + usdIn 10: standIn 1_000_000n ve maker olasi degil (T14 listeyi doldurunca da ayni).
    const quote = () => lcxQuote({ routeHops: 1, usdIn: 10 })
    const previewMsg = () => feeMsg({ lcxQuote: quote() })
    const swapAts = () => swapMsg({ mode: 'ats', lcxQuote: quote() })
    const lastSwapCall = () => h.quoteAts.mock.calls.at(-1)[0].calls.at(-1)
    // Bir tavan asimi: executeAts bir kez isaretli hatayla reddeder; donus SWAP yanitidir.
    const breach = (callGasLimit = '2500000', msg = swapAts()) => {
        h.executeAts.mockRejectedValueOnce(ceilingError(callGasLimit))
        return bg.call(msg)
    }
    const expectPreview = async (lcxGas) => {
        expect(await bg.call(previewMsg())).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual(lcxGas)
    }
    // Ters yon (WETH -> USDC): kendi anahtari; build ve teklif ayni cifte gore kurulur.
    const WETH_IN = 10n ** 18n
    const reverseMsg = () => swapMsg({
        mode: 'ats', inTokenAddress: BASE_WETH, outTokenAddress: BASE_USDC, amount: '1',
        lcxQuote: lcxQuote({ tokenIn: BASE_WETH, tokenOut: BASE_USDC, amountIn: WETH_IN.toString(), amountOut: '3000000', minOut: '2985000', routeHops: 1, usdIn: 10 }),
    })
    const reverseBuild = () => build({ tokenIn: BASE_WETH, tokenOut: BASE_USDC, totalIn: WETH_IN, minAmountOut: 2_985_000n })

    it('tavan asimi -> ayna yazilir (toplam = min(cgl x 105 / 125, tavan)), sonraki onizleme learnedTotal >= 1,05 x gercek; ayni teklifle SWAP gecer (cikmaz sokak yok)', async () => {
        await boot()

        expect(await breach('2500000')).toEqual({ error: CEILING_MSG })

        expect(bg.sessionStore.lcx_gas_learned[KEY_USDC_WETH]).toEqual({ total: '2100000', at: expect.any(Number) })
        await expectPreview({ standIn: 1_000_000n, learnedTotal: 2_100_000n })
        // Ogrenilen >= 1,05 x gercek batch cagri gazi (cgl / 1,25): 2_100_000 x 100 >= (2_500_000 x 100 / 125) x 105.
        expect(2_100_000n * 100n >= ((2_500_000n * 100n) / 125n) * 105n).toBe(true)

        expect(await bg.call(swapAts())).toEqual({ success: true, hash: '0xuserop' })
        expect(h.executeAts).toHaveBeenCalledTimes(2)
    })

    it('servis isi yeniden baslar (ayna session kopyasiyla tasinir, bellek bos dogar): onizleme yine learnedTotal', async () => {
        await boot()
        expect(await breach('2500000')).toEqual({ error: CEILING_MSG })
        const session = structuredClone(bg.sessionStore) // chrome.storage.session servis iscisinin olumunden sag cikar

        await boot(A, { session })

        await expectPreview({ standIn: 1_000_000n, learnedTotal: 2_100_000n })
    })

    // Yeniden baslamis iscinin ILK taban islemi YAZIMDIR (araya onizleme girerse ayna okumayla yuklenmis olur ve satir, aynayi
    // yuklemeden yazan bir tabanda da yesil kalirdi): hydrate-once-yaz eski girdiyi korur.
    it('yeniden baslamis iscide HIC onizleme yapilmadan ilk yazim aynadaki eski girdiyi korur (ters yon WETH -> USDC)', async () => {
        await boot()
        expect(await breach('2500000')).toEqual({ error: CEILING_MSG })
        const session = structuredClone(bg.sessionStore)
        await boot(A, { session })
        h.buildMock.mockResolvedValue(reverseBuild())

        expect(await breach('3000000', reverseMsg())).toEqual({ error: CEILING_MSG })

        expect(bg.sessionStore.lcx_gas_learned).toEqual({
            [KEY_USDC_WETH]: { total: '2100000', at: expect.any(Number) },
            [KEY_WETH_USDC]: { total: '2520000', at: expect.any(Number) },
        })
    })

    it('kiskac: callGasLimit 99999999999 -> toplam lcxGasCap(8453) (bozuk bir rota sonraki 20 dakikanin onizlemesini simartmaz)', async () => {
        await boot()

        expect(await breach('99999999999')).toEqual({ error: CEILING_MSG })

        expect(bg.sessionStore.lcx_gas_learned[KEY_USDC_WETH].total).toBe(String(lcxGasCap(8453)))
        expect(String(lcxGasCap(8453))).toBe('16477216')
    })

    it('chrome.storage.session.set lcx_gas_learned yazimini reddederse: yanit gelir, ayna yazilmaz, deger ayni iscide bellekten sunulur', async () => {
        await boot()
        const real = bg.chrome.storage.session.set.getMockImplementation()
        bg.chrome.storage.session.set.mockImplementation(async (o) => {
            if (Object.hasOwn(o, 'lcx_gas_learned')) throw new Error('storage kapali')
            return real(o)
        })

        expect(await breach('2500000')).toEqual({ error: CEILING_MSG })

        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
        await expectPreview({ standIn: 1_000_000n, learnedTotal: 2_100_000n })
    })

    // T20 yazim siniri: bitmeyen storage.set remember'i asili birakmaz (en cok 500 ms okuma + 500 ms yazim); yanit gelir, bellek girdisi kalir.
    it('chrome.storage.session.set HIC donmezse: yanit yine gelir, kart error, deger bellekten sunulur', async () => {
        await boot()
        const real = bg.chrome.storage.session.set.getMockImplementation()
        bg.chrome.storage.session.set.mockImplementation((o) => (Object.hasOwn(o, 'lcx_gas_learned') ? new Promise(() => {}) : real(o)))

        expect(await breach('2500000')).toEqual({ error: CEILING_MSG })

        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error' })
        await expectPreview({ standIn: 1_000_000n, learnedTotal: 2_100_000n })
    })

    // YENIDEN BASLAMIS iscide: ayni iscide ogrenilen deger bellekten sunulur ve satir dogru kodda da yesil kalirdi. Ayna dogrudan tohumlanir.
    it('ayna okuma hatasi (yeniden baslamis iscide; get SILINMEZ, secici sahte): onizleme calisir, learnedTotal yok', async () => {
        await boot(A, { session: { lcx_gas_learned: { [KEY_USDC_WETH]: { total: '2100000', at: Date.now() } } } })
        const real = bg.chrome.storage.session.get.getMockImplementation()
        bg.chrome.storage.session.get.mockImplementation(async (k) => {
            if (k === 'lcx_gas_learned') throw new Error('storage kapali')
            return real(k)
        })

        await expectPreview({ standIn: 1_000_000n })

        expect(bg.chrome.storage.session.get).toHaveBeenCalledWith('lcx_gas_learned') // ayna gercekten denendi
        expect(Object.keys(lastSwapCall().lcxGas)).toEqual(['standIn'])
    })

    it('LCX olmayan takasta ayni tavan isaretli hata lcx_gas_learned yazmaz (kart error, sayilir)', async () => {
        h.executeAts.mockRejectedValueOnce(ceilingError())
        await bootCounting()

        expect(await bg.call(swapMsg({ mode: 'ats', lcxQuote: undefined }))).toEqual({ error: CEILING_MSG })

        await settle()
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
        expect(cards()[0]).toMatchObject({ status: 'error' })
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })
    })

    // Son uc satir Number() tuzaginin pinidir: Number(cgl) onlari 2 500 000 okur ve taban yazardi; lcxLearnedTotal yalniz ondalik rakam dizesi kabul eder.
    it.each([
        ['alan yok: atsFeeCeiling {}', {}],
        ["'abc'", { callGasLimit: 'abc' }],
        ["'0'", { callGasLimit: '0' }],
        ["'0x2625A0' (onaltilik)", { callGasLimit: '0x2625A0' }],
        ["' 2500000' (bosluklu)", { callGasLimit: ' 2500000' }],
        ["'25e5' (ussel)", { callGasLimit: '25e5' }],
    ])('bozuk callGasLimit yazilmaz, sonraki onizleme standIn: %s', async (_ad, mark) => {
        h.executeAts.mockRejectedValueOnce(Object.assign(new Error(CEILING_MSG), { permanent: true, atsFeeCeiling: mark }))
        await boot()

        expect(await bg.call(swapAts())).toEqual({ error: CEILING_MSG })

        await settle()
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
        await expectPreview({ standIn: 1_000_000n })
    })

    // ESKI (T7) bicim: kod dize degeri ve ust duzey callGasLimit, isaret YOK. ATS_FEE_ABOVE_APPROVAL sabiti artik yoktur: kodsuz her hata
    // `error.code === undefined` ile ogrenmeye giderdi. Genel yol: kart error, sayilir.
    it('ESKI bicim (code ATS_FEE_ABOVE_APPROVAL + ust duzey callGasLimit, isaret yok) ogrenilmez; kart error, sayilir', async () => {
        h.executeAts.mockRejectedValueOnce(Object.assign(new Error(CEILING_MSG), { code: 'ATS_FEE_ABOVE_APPROVAL', permanent: true, callGasLimit: '2500000' }))
        await bootCounting()

        expect(await bg.call(swapAts())).toEqual({ error: CEILING_MSG })

        await settle()
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
        await expectPreview({ standIn: 1_000_000n })
        expect(cards()[0]).toMatchObject({ status: 'error' })
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })
    })

    // K35.14: anahtar onizlemenin okuyucusuyla AYNI parcalardan kurulur (teklifin KENDI alanlari). Mesajin adresi native girdide '0x0'dir:
    // kanonik olmayan anahtar, remember null donerdi ve taban native girdide hic uygulanmazdi. Buyuk harfli tokenOut kucuk harfe cevrilir.
    it('anahtar teklifin KENDI alanlarindan kurulur: native girdi + buyuk harfli tokenOut -> tek kanonik anahtar, ayni teklifin onizlemesi learnedTotal', async () => {
        const upperOut = `0x${BASE_USDC.slice(2).toUpperCase()}`
        const q = lcxQuote({ tokenIn: NATIVE, tokenOut: upperOut, amountIn: NATIVE_AMOUNT.toString(), amountOut: '1005', minOut: '1000', spender: NATIVE, routeHops: 1, usdIn: 10 })
        h.buildMock.mockResolvedValue(nativeBuild())
        await boot()
        h.executeAts.mockRejectedValueOnce(ceilingError('2500000'))

        expect(await bg.call(nativeMsg({ mode: 'ats', lcxQuote: q }))).toEqual({ error: CEILING_MSG })

        expect(Object.keys(bg.sessionStore.lcx_gas_learned)).toEqual([KEY_NATIVE_USDC])
        expect(bg.sessionStore.lcx_gas_learned[KEY_NATIVE_USDC]).toEqual({ total: '2100000', at: expect.any(Number) })
        expect(await bg.call(feeMsg({ inTokenAddress: '0x0', outTokenAddress: BASE_USDC, amount: '0.001', lcxQuote: q }))).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 1_000_000n, learnedTotal: 2_100_000n })
    })

    // T20'nin tagCeiling'i isareti okunamayan hatayi bilerek oldugu gibi gecirir (K38.4): callGasLimit YALNIZ yardimcinin try'inda okunur.
    // Cagri yerinde okunsaydi dis catch'te firlar, reject hic cagrilmaz ve acilir pencere yanitsiz kalirdi (kart processing).
    it('isareti okunamayan tavan hatasi: yanit yine gelir, kart error, sayilir, yazilmaz', async () => {
        const mark = Object.defineProperty({}, 'callGasLimit', { get() { throw new Error('erisimci') }, enumerable: true })
        h.executeAts.mockRejectedValueOnce(Object.assign(new Error(CEILING_MSG), { permanent: true, atsFeeCeiling: mark }))
        await bootCounting()

        expect(await bg.call(swapAts())).toEqual({ error: CEILING_MSG })

        await settle()
        expect(cards()[0]).toMatchObject({ status: 'error' })
        expect(bg.localStore.analytics_counts).toEqual({ swapFailed: 1 })
        expect(bg.sessionStore.lcx_gas_learned).toBeUndefined()
    })
})

// ---- T14: makerSwap satiri, GERCEK fikstur ve GERCEK koruma (spec 4.1, 4.3.4, 4.3.5; K37, K41) ------------------------------------------------
// T12'nin maker senaryolari (gazsiz maker_unsupported, ATS tavani, EOA gasLimit, CALL_EXCEPTION) background.lcxMakerGas.test.js'te SAHTE korumayla
// kosar; burada ayni senaryolar Arbitrum'un GERCEK makerSwap build'leriyle ve gercek inspectLcxSwapTx ile tekrarlanir. Fikstur 2026-12-01 kayitlidir
// (LCX'e yeni istek yok): alici 0x1111...; govdenin alicisi A ile yeniden kodlanir (K7: m.* icerigi degismez). Build'in deadline'i kayit gunundedir,
// bu yuzden sistem saati deadline'dan 299 sn once sabitlenir (guard `now < deadline <= now + 3600` ister) ve her testten sonra gercege doner.
// Imzadan onceki retler (maker_unsupported, too_large_for_block) hayalet kart birakmaz (K41); route_not_executable ve K37'nin kodsuz govdesi kart ve sayimi korur.
const MAKER_SWAP_ABI =
    'function makerSwap((address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline) a, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] poolLegs, (address target, address spender, uint256 amountIn, uint256 minOut, bytes data) m, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] fallbackLegs) payable returns (uint256 amountOut)'
const makerRouter = new Interface([MAKER_SWAP_ABI])
// [id, havuz sicramasi P, yedek sicramasi F, gonderim yedegi]: (P, F) gercek govdeden korumanin okudugu sayilardir (routerGuard.test.js ayni degerleri pinler).
const MAKER_BUILDS = [
    ['usdc-weth', 27, 27, 16_700_000n],
    ['usdc-wbtc', 30, 28, 17_900_000n],
    ['usdt-weth', 21, 21, 13_100_000n],
    ['rebuild-0', 21, 21, 13_100_000n],
    ['rebuild-2', 24, 24, 14_900_000n],
]
const ARB_SIX_DECIMALS = new Set(makerFx.builds.map((b) => b.quote.input.token.toLowerCase()))

// chainId: gercek govde ayni kalir, teklif ve mesaj o agin kimligini ve router'ini tasir (router A olan ag: 1, 8453, 42161).
function makerCase(id, chainId = 42161) {
    const f = makerFx.builds.find((b) => b.id === id)
    const q = f.quote
    const d = makerRouter.decodeFunctionData('makerSwap', f.build.swap.data)
    const a = { tokenIn: d.a.tokenIn, tokenOut: d.a.tokenOut, amountIn: d.a.amountIn, minAmountOut: d.a.minAmountOut, recipient: A.address, deadline: d.a.deadline }
    const data = makerRouter.encodeFunctionData('makerSwap', [a, d.poolLegs, d.m, d.fallbackLegs])
    const quote = lcxQuote({
        chainId, tokenIn: q.input.token, tokenOut: q.output.token, amountIn: q.input.amount, amountOut: q.output.amount, minOut: q.output.minimumAmount,
        spender: LCX_ROUTERS[chainId], quoteId: q.quoteId, routeHops: q.routeHops, usdIn: q.usdValueIn, expiresAt: q.expiresAt,
    })
    return {
        q,
        data,
        now: new Date((Number(f.build.deadline) - 299) * 1000),
        // `to` kucuk harfle: swap cagrisinin adresi build'den degil SABIT router'dan gelir (tx.to yansitilsa bu satirlarda kirmizi olurdu).
        build: { tx: { to: f.build.swap.to.toLowerCase(), data, value: '0' }, approval: { target: LCX_ROUTERS[chainId] } },
        msg: ({ mode, ...over } = {}) => swapMsg({ mode, chainId, inTokenAddress: q.input.token, outTokenAddress: q.output.token, amount: '1000000', lcxQuote: quote, ...over }),
    }
}

describe('SWAP: makerSwap gercek fiksturler ve gercek koruma (T14)', () => {
    const ARB = 42161
    const ROUTER = LCX_ROUTERS[ARB]
    const MAKER_UNSUPPORTED = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'maker_unsupported' }
    const ROUTE_NOT_EXECUTABLE = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'route_not_executable' }

    beforeEach(() => {
        // Donanimin varsayilanlari Base'dir: Arbitrum USDC / USDT 6 ondalik, WETH 18 (usdc-wbtc'nin cikti ondaligi 8: yurutme yolu cikti ondaligini kullanmaz).
        h.decimals.mockImplementation(async (address) => (ARB_SIX_DECIMALS.has(String(address).toLowerCase()) ? 6 : 18))
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    // Gercek build'i ve sistem saatini kurar (boot'tan ONCE: acilis sirasinda okunan saat deadline'in icinde kalsin).
    async function setup(id, { chainId = ARB, counting = false } = {}) {
        const c = makerCase(id, chainId)
        vi.setSystemTime(c.now)
        h.buildMock.mockResolvedValue(c.build)
        if (counting) await bootCounting()
        else await boot()
        return c
    }
    const approveOf = (c, chainId = ARB) => ({ to: getAddress(c.q.input.token), value: 0n, data: approveData(LCX_ROUTERS[chainId], BigInt(c.q.input.amount)) })

    it('makerSwap ABI si insan okur dizgeyle: secici 0xa565fdcc', () => {
        expect(makerRouter.getFunction('makerSwap').selector).toBe('0xa565fdcc')
        expect(makerFx.builds.filter((b) => b.build.swap.data.startsWith('0xa565fdcc')).map((b) => b.id)).toEqual(MAKER_BUILDS.map(([id]) => id))
    })

    // 42161 gazsiz aglardandir; ATS yolu yine de maker'i tasir: tanimlayici { fallback, maxTotal, maker: true } (yedek lcxSendFallback'ten, esik lcxMaxTotalGas'tan).
    it.each(MAKER_BUILDS)('%s (P %i, F %i): ATS yolunda gercek govde korumadan ve tavan kuralindan gecer; swap cagrisi SABIT router a gider ve maker tanimlayicisini tasir', async (id, P, F, fallback) => {
        const c = await setup(id)

        expect(await bg.call(c.msg({ mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(c.build.tx.to).toBe(ROUTER.toLowerCase())
        expect(c.build.tx.to).not.toBe(ROUTER)
        expect(h.executeAts).toHaveBeenCalledTimes(1)
        const calls = h.executeAts.mock.calls[0][0].calls
        expect(calls).toHaveLength(2)
        expect(calls[0]).toEqual(approveOf(c))
        expect(calls.at(-1).to).toBe(ROUTER)
        expect(lcxSendFallback('makerSwap', P, F)).toBe(fallback)
        expect(atsLastCall()).toEqual({
            to: ROUTER, value: 0n, data: c.data,
            lcxGas: { fallback: lcxSendFallback('makerSwap', P, F), maxTotal: lcxMaxTotalGas(ARB), maker: true },
        })
        expect(atsLastCall().lcxGas.maker).toBe(true)
        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.sendTx).not.toHaveBeenCalled()
    })

    it('gazsiz yol (42161 GASLESS_CHAINS, gasToken + bundlerBase, atsSwap yok): gercek makerSwap -> maker_unsupported; allowance okunmaz, hicbir sey imzalanmaz, kart yok', async () => {
        const c = await setup('usdc-weth')

        expect(await bg.call(c.msg({ mode: 'gasless' }))).toEqual(MAKER_UNSUPPORTED)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
        // prepareLcxSwap ICINDE firlar (lcxPrepared false): imzadan onceki ret hayalet kart birakmaz (T13, K41).
        await settle()
        expect(cards()).toEqual([])
    })

    // En kucuk gercek yedek 13_100_000n (usdt-weth) 16,48 M sinifinin maxTotal'ini (12_381_772n) asar: ayni gercek govde Ethereum ve Base'de reddedilir.
    it.each([[1], [8453]])('16,48 M sinifi maker agi %i: gercek govde (yedek 13_100_000n) too_large_for_block; allowance okunmaz, hicbir sey imzalanmaz, kart yok', async (chainId) => {
        const c = await setup('usdt-weth', { chainId })
        expect(lcxSendFallback('makerSwap', 21, 21)).toBeGreaterThan(lcxMaxTotalGas(chainId))

        expect(await bg.call(c.msg({ mode: 'ats' }))).toEqual(TOO_LARGE)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled() // ret izin okumasindan ve cagri listesinden once (K30.3)
        expectNothingSigned()
        await settle()
        expect(cards()).toEqual([])
    })

    describe('duz hesap (EOA) gasLimit: gercek govde', () => {
        // Birim TX gazi: maker limiti yerelin iki kati ile yedek + 21.000 arasindan secilir, maxTotal + 21.000'i gecmez; yerel hicbir zaman sikistirilmaz.
        // Fikstur ipucu tasimaz (swap.gas null): K30.2'nin maker olmayan ipucu kurali devreye girmez.
        const ROWS = [
            ['usdc-weth', 27, 27, 16_700_000n, [[5_000_000n, 16_721_000n], [9_000_000n, 18_000_000n], [15_000_000n, 18_421_000n], [20_000_000n, 20_000_000n]]],
            ['usdt-weth', 21, 21, 13_100_000n, [[5_000_000n, 13_121_000n], [9_000_000n, 18_000_000n], [15_000_000n, 18_421_000n], [20_000_000n, 20_000_000n]]],
            ['rebuild-0', 21, 21, 13_100_000n, [[5_000_000n, 13_121_000n], [9_000_000n, 18_000_000n], [15_000_000n, 18_421_000n], [20_000_000n, 20_000_000n]]],
        ]
        const CASES = ROWS.flatMap(([id, P, F, fallback, locals]) => locals.map(([local, gasLimit]) => [id, P, F, fallback, local, gasLimit]))

        it.each(CASES)('%s (P %i, F %i, yedek %s): yerel tahmin %s -> gasLimit %s', async (id, P, F, fallback, local, gasLimit) => {
            const c = await setup(id)
            h.estimateGas.mockResolvedValue(local)
            expect(lcxSendFallback('makerSwap', P, F)).toBe(fallback)
            expect(lcxMaxTotalGas(ARB)).toBe(18_400_000n)

            expect(await bg.call(c.msg())).toMatchObject({ success: true })

            // Tahmine verilen nesne gonderilen nesne DEGILDIR: { to, value, data } kalir.
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            const tahmin = h.estimateGas.mock.calls[0][0]
            expect(tahmin).toEqual({ to: ROUTER, value: 0n, data: c.data })
            expect('gasLimit' in tahmin).toBe(false)
            // Izin 0: once onay (gasLimit yok), takas en son ve gasLimit'li.
            expect(h.sendTx).toHaveBeenCalledTimes(2)
            expect(h.sendTx.mock.calls[0][0]).toEqual(approveOf(c))
            expect(h.sendTx.mock.calls.at(-1)[0]).toEqual({ to: ROUTER, value: 0n, data: c.data, gasLimit })
        })
    })

    // K37 (T12): CALL_EXCEPTION'in sonucu, bu cagrida bir islemin gonderilip gonderilmedigine baglidir. Gercek govdeler ERC-20 girdilidir.
    describe('tahmin CALL_EXCEPTION (revert) ile biter (K37): gercek govde', () => {
        it('izin yetiyor (hicbir sey gonderilmedi) -> route_not_executable; takas imzalanmaz; kart error, hata sayilir', async () => {
            const c = await setup('usdc-weth', { counting: true })
            h.providerCall.mockResolvedValue(allowanceReply(BigInt(c.q.input.amount)))
            h.estimateGas.mockRejectedValue(revertError())

            expect(await bg.call(c.msg())).toEqual(ROUTE_NOT_EXECUTABLE)

            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            expect(h.estimateGas.mock.calls[0][0]).toEqual({ to: ROUTER, value: 0n, data: c.data })
            expect(h.sendTx).not.toHaveBeenCalled()
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: 'LCX_UNAVAILABLE' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
        })

        it('izin 0 (onay gonderildi) -> kodsuz { error }; yalniz onay gonderilir, takas GONDERILMEZ; kart error ham sebeple, hata sayilir', async () => {
            const c = await setup('usdc-weth', { counting: true })
            h.estimateGas.mockImplementation(async () => { order.push('estimate'); throw revertError() })

            const res = await bg.call(c.msg())

            // Tam esitlik: ne code ne lcxCode anahtari var (ekranlar "hicbir sey gonderilmedi" demez).
            expect(res).toEqual({ error: 'execution reverted' })
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            expect(h.sendTx).toHaveBeenCalledTimes(1)
            expect(h.sendTx.mock.calls[0][0]).toEqual(approveOf(c))
            expect(order).toEqual(['send:0xsent1', 'wait:0xsent1', 'estimate'])
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: null, error: 'execution reverted' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
        })

        // K47: "gonderildi" olcutu onay SAYISI degil, en az bir onay gonderilmis olmasidir: 0 < izin < tutar iki onay gonderir (approve(0), approve(tutar)).
        it('kismi izin: IKI onay gonderildi (approve 0, approve tutar), takas GONDERILMEZ; kodsuz hata govdesi, kart error, hata sayilir', async () => {
            const c = await setup('usdc-weth', { counting: true })
            h.providerCall.mockResolvedValue(allowanceReply(1n))
            h.estimateGas.mockImplementation(async () => { order.push('estimate'); throw revertError() })

            const res = await bg.call(c.msg())

            expect(res).toEqual({ error: 'execution reverted' })
            expect(h.estimateGas).toHaveBeenCalledTimes(1)
            expect(h.sendTx).toHaveBeenCalledTimes(2)
            expect(h.sendTx.mock.calls[0][0]).toEqual({ to: getAddress(c.q.input.token), value: 0n, data: approveData(ROUTER, 0n) })
            expect(h.sendTx.mock.calls[1][0]).toEqual(approveOf(c))
            expect(order).toEqual(['send:0xsent1', 'wait:0xsent1', 'send:0xsent2', 'wait:0xsent2', 'estimate'])
            await settle()
            expect(cards()[0]).toMatchObject({ status: 'error', meta: { errorCode: null, error: 'execution reverted' } })
            expect(bg.localStore.analytics_counts?.swapFailed).toBe(1)
        })
    })
})

describe('ATS_SWAP_FEE_QUOTE: varsayilan maker listesi uretim yoluna ulasir (T14)', () => {
    const lastSwapCall = () => h.quoteAts.mock.calls.at(-1)[0].calls.at(-1)

    // Base (8453), ERC-20, routeHops yok: onizlemenin maker dali yalniz liste ve usdIn'le acilir. `chains` hic verilmez: arka planin kullandigi varsayilan liste.
    it('usdIn 1_000_000 -> standIn 7_700_000n (maker olasi); ayni teklif usdIn 249_999 -> 4_800_000n', async () => {
        await boot()

        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 1_000_000 }) }))).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 7_700_000n })

        expect(await bg.call(feeMsg({ lcxQuote: lcxQuote({ usdIn: 249_999 }) }))).toMatchObject({ success: true, estimated: true })
        expect(lastSwapCall().lcxGas).toEqual({ standIn: 4_800_000n })
        expect(h.buildMock).not.toHaveBeenCalled()
    })
})
