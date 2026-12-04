import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { HDNodeWallet, Interface, AbiCoder, getAddress } from 'ethers'
import { bootBackground, teardownBackground } from './test-utils/backgroundHarness'
import { createVault, deriveMasterKey, randBytes } from './utils/crypto-utils'
import { derivePrivateAccount } from './utils/privacy/privateAccount'
import { heavyBackgroundTimeouts } from './test-utils/heavyBackgroundTimeouts.js'
import { LCX_ROUTERS } from './utils/lcx/routerGuard'
import { lcxMaxTotalGas, lcxSendFallback } from './utils/lcx/gas'
import { KAPI_SONUCU } from './test-utils/kapiSonucu.js'

// Tum background.js'i ayaga kaldiran dosya: yukluyken 15 sn yetmiyor (T28, test-utils/heavyBackgroundTimeouts.js).
heavyBackgroundTimeouts()

// makerSwap GONDERIM KURALLARI (T12; spec 4.3.4, 4.3.5): gazsiz yolda maker_unsupported, makerSwap icin tavan kurali (P + F), ATS
// tanimlayicisi ve duz hesap (EOA) gasLimit. makerSwap satiri korumada T14'te geldi (gercek govdeler background.lcxSwap.test.js'tedir); burada
// YALNIZ koruma sahtelenir: istenen (P, F) sayilarini sentetik govdelerle kurmak icin (inspectLcxSwapTx -> { fn: 'makerSwap', poolHops, fallbackHops, minAmountOut }),
// routerGuard'in geri kalani (LCX_ROUTERS, approvalTargetFor) gerceklerdir. Imza yolu: her ret yolunda HICBIR imza ya da gonderim
// fonksiyonu cagrilmaz ve bugunku motor YEDEK olarak calismaz.
//
// Donanim background.lcxSwap.test.js'in basindan expectNothingSigned() kapanisina kadar olan bolumunun kopyasidir (T12 eklemeleriyle:
// h.estimateGas, build({ chainId, gas }), swapCalldata({ hops })); h.inspect yalniz burada vardir. `cards` (kart listesi) T13'ten:
// imzadan onceki ret (maker_unsupported) hayalet kart birakmaz.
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
    inspect: vi.fn(),          // utils/lcx/routerGuard inspectLcxSwapTx (yalniz bu dosyada sahte: makerSwap satiri T14'te geldi; sahte, istenen (P, F) sayilarini kurar)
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
// Koruma kismen sahte: yalniz inspectLcxSwapTx (makerSwap bildirimi); LCX_ROUTERS ve approvalTargetFor gercek.
vi.mock('./utils/lcx/routerGuard', async (importOriginal) => ({
    ...(await importOriginal()),
    inspectLcxSwapTx: (...a) => h.inspect(...a),
}))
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
async function boot(signer = A, { privacyFlag } = {}) {
    // privacyFlag 'false': arka plan acilista Gizli Hesap'i genel hesaba geri alir; imzaci acilistan SONRA yazilir
    // (bkz. background.lcxQuote.test.js).
    const acilis = privacyFlag === 'false' ? A : signer
    vi.stubEnv('VITE_LCX_ENABLED', flag.on ? 'true' : 'false')
    bg = await bootBackground({
        privacyFlag,
        localStore: { active_account: acilis, vaults: [structuredClone(vault)], dapps: {}, solana_dapps: {} },
        sessionStore: { sessionMasterKeyJwk: jwk },
    })
    if (acilis !== signer) {
        for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r))
        bg.localStore.active_account = structuredClone(signer)
    }
}
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)) }

// --- Sabitler ve sentetik LCX verisi --------------------------------------------------------------------------------
const ROUTER_A = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'
const BASE_USDC = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')
const BASE_WETH = getAddress('0x4200000000000000000000000000000000000006')
const ETH_USDT = getAddress('0xdac17f958d2ee523a2206206994597c13d831ec7')
const ETH_USDC = getAddress('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')
const BSC_USDT = '0x55d398326f99059fF775485246999027B3197955'
const POOL = getAddress('0x2222222222222222222222222222222222222222')
const OTHER = getAddress('0x4444444444444444444444444444444444444444')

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

// ---- makerSwap gonderim kurallari (T12; spec 4.3.4, 4.3.5) ----------------------------------------------------------------------
// Koruma sahtedir (h.inspect): inspectLcxSwapTx makerSwap'i { fn, poolHops, fallbackHops, minAmountOut } diye bildirir. Geri kalani
// (teklif eslemesi, approvalTargetFor, buildLcxCalls, gas.js, arka plan akisi) GERCEKTIR. T14 ayni senaryolari gercek fiksturlerle
// background.lcxSwap.test.js'te tekrarlar.
const { makerFirstRefused: FIRST, chain } = KAPI_SONUCU
const inspected = (poolHops, fallbackHops) => ({ fn: 'makerSwap', poolHops, fallbackHops, minAmountOut: MIN_OUT })
// Ilk reddedilen P + F toplami S icin (S - 1 gecer, S reddedilir) toplami iki bacaga boler.
const split = (sum) => [Math.floor(sum / 2), Math.ceil(sum / 2)]
const chainMsg = (chainId, { mode, ...over } = {}) => swapMsg({ mode, chainId, lcxQuote: lcxQuote({ chainId, spender: LCX_ROUTERS[chainId] }), ...over })
const TOO_LARGE = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'too_large_for_block' }
const revertError = () => Object.assign(new Error('execution reverted'), { code: 'CALL_EXCEPTION' })
const atsLastCall = () => h.executeAts.mock.calls.at(-1)[0].calls.at(-1)

describe('makerSwap + gazsiz yol: maker_unsupported (imzadan once)', () => {
    const MAKER_UNSUPPORTED = { error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'maker_unsupported' }
    // (30, 30) hem gazsiz yolda desteklenmez hem tavan kuralina takilir (8453: P + F = 60 >= 40): (a) kazanir. (5, 5) yalniz (a)'ya takilir.
    it.each([['tavani da asan (30, 30)', 30, 30], ['kucuk (5, 5)', 5, 5]])('%s -> maker_unsupported; hicbir sey imzalanmaz, allowance okunmaz', async (_ad, p, f) => {
        h.inspect.mockReturnValue(inspected(p, f))
        await boot()

        expect(await bg.call(swapMsg({ mode: 'gasless' }))).toEqual(MAKER_UNSUPPORTED)

        expect(h.buildMock).toHaveBeenCalledTimes(1)
        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
        // prepareLcxSwap ICINDE firlar (lcxPrepared false): imzadan onceki ret hayalet kart birakmaz (T13, spec 4.4.4).
        await settle()
        expect(cards()).toEqual([])
    })

    it('atsSwap + gasToken: yol ATS (oncelikli), makerSwap reddedilmez', async () => {
        h.inspect.mockReturnValue(inspected(5, 5))
        await boot()

        expect(await bg.call(swapMsg({ mode: 'ats', gasToken: BASE_USDC, bundlerBase: 'https://bundler.test' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(h.executeAts).toHaveBeenCalledTimes(1)
        expect(h.executeSponsored).not.toHaveBeenCalled()
    })

    it('Gnosis (gazsiz ag degil) + gasToken: yol duz hesap, makerSwap reddedilmez; tahmin 1 kez, gazsiz yurutucu cagrilmaz', async () => {
        h.inspect.mockReturnValue(inspected(5, 5))
        h.buildMock.mockResolvedValue(build({ chainId: chain.gnosis }))
        h.estimateGas.mockResolvedValue(1_000_000n)
        await boot()

        expect(await bg.call(chainMsg(chain.gnosis, { gasToken: BASE_USDC, bundlerBase: 'https://bundler.test' }))).toMatchObject({ success: true })

        expect(h.executeSponsored).not.toHaveBeenCalled()
        expect(h.bundlerToken).not.toHaveBeenCalled()
        expect(h.estimateGas).toHaveBeenCalledTimes(1)
    })
})

describe('makerSwap + ATS: tavan kurali (P + F) ve tanimlayici', () => {
    // [sinif, zincir, ilk reddedilen P + F]: 16,48 M sinifi icin Ethereum (1); 24 M sinifi KAPI_SONUCU.chain.c24m (137, SAYI).
    const CLASSES = [['24 M sinifi', chain.c24m, FIRST.c24m], ['16,48 M sinifi', 1, FIRST.c16m], ['Gnosis', chain.gnosis, FIRST.gnosis]]

    it.each(CLASSES)('%s (zincir %i): P + F = %i - 1 gecer; tanimlayici { fallback, maxTotal, maker: true }', async (_ad, chainId, refused) => {
        const [p, f] = split(refused - 1)
        h.inspect.mockReturnValue(inspected(p, f))
        const b = build({ chainId })
        h.buildMock.mockResolvedValue(b)
        await boot()

        expect(await bg.call(chainMsg(chainId, { mode: 'ats' }))).toEqual({ success: true, hash: '0xuserop' })

        expect(lcxSendFallback('makerSwap', p, f)).toBeLessThanOrEqual(lcxMaxTotalGas(chainId))
        expect(atsLastCall()).toEqual({
            to: LCX_ROUTERS[chainId], value: 0n, data: b.tx.data,
            lcxGas: { fallback: lcxSendFallback('makerSwap', p, f), maxTotal: lcxMaxTotalGas(chainId), maker: true },
        })
    })

    it.each(CLASSES)('%s (zincir %i): P + F = %i -> too_large_for_block; imza yok, allowance okunmaz', async (_ad, chainId, refused) => {
        const [p, f] = split(refused)
        h.inspect.mockReturnValue(inspected(p, f))
        h.buildMock.mockResolvedValue(build({ chainId }))
        await boot()

        expect(lcxSendFallback('makerSwap', p, f)).toBeGreaterThan(lcxMaxTotalGas(chainId))
        expect(await bg.call(chainMsg(chainId, { mode: 'ats' }))).toEqual(TOO_LARGE)

        expect(h.providerCall).not.toHaveBeenCalled()
        expectNothingSigned()
    })
})

describe('makerSwap + duz hesap (EOA): gasLimit', () => {
    // 24 M sinifi (137): (21, 21) -> fallback 13_100_000n, maxTotal 18_400_000n. Birim TX gazi: maker limiti yerelin iki kati ve
    // fallback + 21.000 arasindan secilir, maxTotal + 21.000'i gecmez; yerel hicbir zaman sikistirilmaz.
    const ZINCIR = chain.c24m
    it.each([
        ['yerel 5_000_000n -> fallback + 21.000', 5_000_000n, 13_121_000n],
        ['yerel 9_000_000n -> 2 x yerel', 9_000_000n, 18_000_000n],
        ['yerel 15_000_000n -> maxTotal + 21.000 (ust sinir)', 15_000_000n, lcxMaxTotalGas(ZINCIR) + 21_000n],
        ['yerel 20_000_000n -> yerel (sikistirilmaz)', 20_000_000n, 20_000_000n],
    ])('%s', async (_ad, local, gasLimit) => {
        h.inspect.mockReturnValue(inspected(21, 21))
        const b = build({ chainId: ZINCIR })
        h.buildMock.mockResolvedValue(b)
        h.estimateGas.mockResolvedValue(local)
        await boot()

        expect(lcxSendFallback('makerSwap', 21, 21)).toBe(13_100_000n)
        expect(lcxMaxTotalGas(ZINCIR)).toBe(18_400_000n)
        expect(await bg.call(chainMsg(ZINCIR))).toMatchObject({ success: true })

        // Tahmine verilen nesne gonderilen nesne DEGILDIR: { to, value, data } kalir.
        expect(h.estimateGas).toHaveBeenCalledTimes(1)
        const tahmin = h.estimateGas.mock.calls[0][0]
        expect(tahmin).toEqual({ to: LCX_ROUTERS[ZINCIR], value: 0n, data: b.tx.data })
        expect('gasLimit' in tahmin).toBe(false)
        // Izin 0: once onay (gasLimit yok), takas en son.
        expect(h.sendTx).toHaveBeenCalledTimes(2)
        expect(h.sendTx.mock.calls[0][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(LCX_ROUTERS[ZINCIR], AMOUNT_IN) })
        expect(h.sendTx.mock.calls.at(-1)[0]).toEqual({ to: LCX_ROUTERS[ZINCIR], value: 0n, data: b.tx.data, gasLimit })
    })

    // K37: iki durum. Izin yetiyor: hicbir sey gonderilmedi -> route_not_executable. Izin 0: onay GONDERILDI -> kodsuz hata govdesi.
    it('tahmin CALL_EXCEPTION, izin yetiyor (hicbir sey gonderilmedi) -> route_not_executable; takas imzalanmaz', async () => {
        h.inspect.mockReturnValue(inspected(21, 21))
        h.buildMock.mockResolvedValue(build({ chainId: ZINCIR }))
        h.providerCall.mockResolvedValue(allowanceReply(AMOUNT_IN))
        h.estimateGas.mockRejectedValue(revertError())
        await boot()

        expect(await bg.call(chainMsg(ZINCIR))).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'route_not_executable' })

        expect(h.estimateGas).toHaveBeenCalledTimes(1)
        expect(h.sendTx).not.toHaveBeenCalled()
    })

    it('tahmin CALL_EXCEPTION, izin 0 (onay gonderildi) -> kodsuz { error }; yalniz onay gonderilir, takas GONDERILMEZ', async () => {
        h.inspect.mockReturnValue(inspected(21, 21))
        const b = build({ chainId: ZINCIR })
        h.buildMock.mockResolvedValue(b)
        h.estimateGas.mockRejectedValue(revertError())
        await boot()

        const res = await bg.call(chainMsg(ZINCIR))

        expect(res).toEqual({ error: 'execution reverted' })
        expect(h.estimateGas).toHaveBeenCalledTimes(1)
        expect(h.sendTx).toHaveBeenCalledTimes(1)
        expect(h.sendTx.mock.calls[0][0]).toEqual({ to: BASE_USDC, value: 0n, data: approveData(LCX_ROUTERS[ZINCIR], AMOUNT_IN) })
    })
})
