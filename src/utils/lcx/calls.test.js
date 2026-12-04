import { describe, it, expect, vi } from 'vitest'
import { Interface, AbiCoder, MaxUint256, getAddress } from 'ethers'
import {
    assertLcxQuoteMatches,
    buildLcxCalls,
    plainCalls,
    toLcxExecError,
    lcxErrorBody,
    LcxExecError,
    LCX_EXEC_CODES,
    LCX_SHARED_CODES,
    LCX_STOCK_CODES,
    MISMATCH_BREAKER_TTL_MS,
    MISMATCH_BREAKER_MAX,
    mismatchKey,
    createMismatchBreaker,
} from './calls.js'
import { LcxTxMismatchError, LCX_NATIVE, LCX_ROUTERS } from './routerGuard.js'
import { LcxRefusalError, LcxUnavailableError } from './client.js'
import { TX_ERRORS, resolveTxError } from '../txErrors.js'

// Bagimsiz kopya: modul yanlis ABI kullanirsa onay verisi degisir ve testler duser.
const erc20 = new Interface([
    'function approve(address spender, uint256 amount) returns (bool)',
    'function allowance(address owner, address spender) view returns (uint256)',
])
const coder = AbiCoder.defaultAbiCoder()

const ROUTER = LCX_ROUTERS[8453]
const USDC = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')
const WETH = getAddress('0x4200000000000000000000000000000000000006')
const OWNER = getAddress('0x3333333333333333333333333333333333333333')
const SWAP_DATA = '0xfc54261d' + '00'.repeat(32)
const MAX_HEX = MaxUint256.toString(16) // 64 x 'f'

// Sahte saglayici: yalniz `call` (allowance okumasi). Her cagri kaydedilir.
function fakeProvider(allowance) {
    const call = vi.fn(async () => coder.encode(['uint256'], [allowance]))
    return { call }
}

const swapTx = (value = '0') => ({ to: ROUTER, data: SWAP_DATA, value })

describe('buildLcxCalls', () => {
    it('native girdi: tek cagri (takas), value === amountIn, zincirden izin OKUNMAZ', async () => {
        const provider = fakeProvider(0n)
        const calls = await buildLcxCalls({
            provider, owner: OWNER, tokenIn: LCX_NATIVE, amountIn: 1000n, target: ROUTER, tx: swapTx('1000'),
        })
        expect(calls).toEqual([{ to: ROUTER, value: 1000n, data: SWAP_DATA }])
        expect(calls[0].value).toBe(1000n)
        expect(provider.call).not.toHaveBeenCalled()
    })

    it('izin yeterli (>= amountIn): onay yok, tek cagri; izin zincirden allowance(owner, target) ile okunur', async () => {
        const provider = fakeProvider(5n)
        const calls = await buildLcxCalls({
            provider, owner: OWNER, tokenIn: USDC, amountIn: 5n, target: ROUTER, tx: swapTx(),
        })
        expect(calls).toEqual([{ to: ROUTER, value: 0n, data: SWAP_DATA }])
        expect(provider.call).toHaveBeenCalledTimes(1)
        const [req] = provider.call.mock.calls[0]
        expect(getAddress(req.to)).toBe(USDC)
        expect(req.data).toBe(erc20.encodeFunctionData('allowance', [OWNER, ROUTER]))
    })

    it('izin 0: approve(target, amountIn) + takas', async () => {
        const calls = await buildLcxCalls({
            provider: fakeProvider(0n), owner: OWNER, tokenIn: USDC, amountIn: 2_000_000n, target: ROUTER, tx: swapTx(),
        })
        expect(calls).toEqual([
            { to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 2_000_000n]) },
            { to: ROUTER, value: 0n, data: SWAP_DATA },
        ])
    })

    it('izin 1n, amountIn 5n: approve(target, 0), approve(target, 5n), takas', async () => {
        const calls = await buildLcxCalls({
            provider: fakeProvider(1n), owner: OWNER, tokenIn: USDC, amountIn: 5n, target: ROUTER, tx: swapTx(),
        })
        expect(calls).toEqual([
            { to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 0n]) },
            { to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 5n]) },
            { to: ROUTER, value: 0n, data: SWAP_DATA },
        ])
    })

    it('hicbir cagrida MaxUint256 yok (her izin durumunda)', async () => {
        for (const allowance of [0n, 1n, 4n, 5n, MaxUint256]) {
            const calls = await buildLcxCalls({
                provider: fakeProvider(allowance), owner: OWNER, tokenIn: USDC, amountIn: 5n, target: ROUTER, tx: swapTx(),
            })
            for (const c of calls) expect(c.data.toLowerCase()).not.toContain(MAX_HEX)
        }
    })

    it('onay hedefi checksum li; kucuk harfli token/hedef verilse de veri ayni', async () => {
        const calls = await buildLcxCalls({
            provider: fakeProvider(0n), owner: OWNER.toLowerCase(), tokenIn: USDC.toLowerCase(), amountIn: 7n,
            target: ROUTER.toLowerCase(), tx: swapTx(),
        })
        expect(calls[0]).toEqual({ to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 7n]) })
    })

    it('izin okunamadi (bos yanit / RPC hatasi): firlatir, hic cagri uretilmez', async () => {
        await expect(buildLcxCalls({
            provider: { call: async () => '0x' }, owner: OWNER, tokenIn: USDC, amountIn: 5n, target: ROUTER, tx: swapTx(),
        })).rejects.toThrow()
        await expect(buildLcxCalls({
            provider: { call: async () => { throw new Error('rpc down') } }, owner: OWNER, tokenIn: USDC, amountIn: 5n, target: ROUTER, tx: swapTx(),
        })).rejects.toThrow('rpc down')
    })

    it('amountIn bigint ve > 0 olmali; bozuk tx.value reddedilir', async () => {
        const base = { provider: fakeProvider(0n), owner: OWNER, tokenIn: USDC, target: ROUTER, tx: swapTx() }
        for (const amountIn of [0n, -1n, '5', 5, undefined]) {
            await expect(buildLcxCalls({ ...base, amountIn })).rejects.toThrow(TypeError)
        }
        for (const value of ['', ' 1', '1.5', '-1', null, undefined]) {
            await expect(buildLcxCalls({ ...base, amountIn: 5n, tx: { ...swapTx(), value } })).rejects.toThrow(TypeError)
        }
    })
})

describe('buildLcxCalls: lcxGas tanimlayicisi', () => {
    const DESC = Object.freeze({ fallback: 2_000_000n, maxTotal: 18_400_000n, maker: true })
    const base = { owner: OWNER, target: ROUTER }

    it('lcxGas verilmez / null / undefined: takas cagrisinda lcxGas anahtari YOK, eski bicimler ayni', async () => {
        for (const extra of [{}, { lcxGas: null }, { lcxGas: undefined }]) {
            const native = await buildLcxCalls({ ...base, provider: fakeProvider(0n), tokenIn: LCX_NATIVE, amountIn: 1000n, tx: swapTx('1000'), ...extra })
            expect(native).toEqual([{ to: ROUTER, value: 1000n, data: SWAP_DATA }])
            expect('lcxGas' in native.at(-1)).toBe(false)

            const zero = await buildLcxCalls({ ...base, provider: fakeProvider(0n), tokenIn: USDC, amountIn: 2_000_000n, tx: swapTx(), ...extra })
            expect(zero).toEqual([
                { to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 2_000_000n]) },
                { to: ROUTER, value: 0n, data: SWAP_DATA },
            ])
            expect(zero.some((c) => 'lcxGas' in c)).toBe(false)

            const enough = await buildLcxCalls({ ...base, provider: fakeProvider(5n), tokenIn: USDC, amountIn: 5n, tx: swapTx(), ...extra })
            expect(enough).toEqual([{ to: ROUTER, value: 0n, data: SWAP_DATA }])
            expect('lcxGas' in enough[0]).toBe(false)
        }
    })

    it('tanimlayici, native girdi: [takas] ve takas tanimlayicinin KOPYASINI tasir (ayni nesne degil)', async () => {
        const provider = fakeProvider(0n)
        const calls = await buildLcxCalls({ ...base, provider, tokenIn: LCX_NATIVE, amountIn: 1000n, tx: swapTx('1000'), lcxGas: DESC })
        expect(calls).toHaveLength(1)
        expect(calls[0]).toEqual({ to: ROUTER, value: 1000n, data: SWAP_DATA, lcxGas: DESC })
        expect(calls[0].lcxGas).toEqual(DESC)
        expect(calls[0].lcxGas).not.toBe(DESC)
        expect(provider.call).not.toHaveBeenCalled()
    })

    it('tanimlayici, ERC-20 izin 0: [approve, takas]; YALNIZ takas tasir', async () => {
        const calls = await buildLcxCalls({ ...base, provider: fakeProvider(0n), tokenIn: USDC, amountIn: 2_000_000n, tx: swapTx(), lcxGas: DESC })
        expect(calls).toHaveLength(2)
        expect(calls[0]).toStrictEqual({ to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 2_000_000n]) })
        expect('lcxGas' in calls[0]).toBe(false)
        expect(calls[1]).toEqual({ to: ROUTER, value: 0n, data: SWAP_DATA, lcxGas: DESC })
        expect(calls[1].lcxGas).not.toBe(DESC)
    })

    it('tanimlayici, ERC-20 izin 1n: [approve(0), approve, takas]; YALNIZ takas tasir', async () => {
        const calls = await buildLcxCalls({ ...base, provider: fakeProvider(1n), tokenIn: USDC, amountIn: 5n, tx: swapTx(), lcxGas: DESC })
        expect(calls).toHaveLength(3)
        expect('lcxGas' in calls[0]).toBe(false)
        expect('lcxGas' in calls[1]).toBe(false)
        expect(calls[2]).toEqual({ to: ROUTER, value: 0n, data: SWAP_DATA, lcxGas: DESC })
    })

    it('tanimlayici, izin yeterli: [takas] ve takas tasir', async () => {
        const calls = await buildLcxCalls({ ...base, provider: fakeProvider(5n), tokenIn: USDC, amountIn: 5n, tx: swapTx(), lcxGas: DESC })
        expect(calls).toEqual([{ to: ROUTER, value: 0n, data: SWAP_DATA, lcxGas: DESC }])
    })

    it('tanimlayici girdisi degismez; donen kopyayi degistirmek girdiyi degistirmez', async () => {
        const input = { fallback: 2_000_000n, maxTotal: 18_400_000n, hint: 500_000n }
        const calls = await buildLcxCalls({ ...base, provider: fakeProvider(0n), tokenIn: LCX_NATIVE, amountIn: 1000n, tx: swapTx('1000'), lcxGas: input })
        calls[0].lcxGas.fallback = 1n
        expect(input).toEqual({ fallback: 2_000_000n, maxTotal: 18_400_000n, hint: 500_000n })
    })

    it('nesne olmayan lcxGas (5, "x", [], true, 0, "", false, 5n) TypeError; hicbir sey okunmaz', async () => {
        for (const lcxGas of [5, 'x', [], true, 0, '', false, 5n]) {
            for (const tokenIn of [LCX_NATIVE, USDC]) {
                const provider = fakeProvider(0n)
                await expect(buildLcxCalls({ ...base, provider, tokenIn, amountIn: 5n, tx: swapTx(), lcxGas })).rejects.toThrow(TypeError)
                expect(provider.call).not.toHaveBeenCalled()
            }
        }
    })

    it('hicbir sey anlatmayan tanimlayici ({}, Map, Date, miras alinan ya da numaralanamayan anahtar, standIn/fallback yok) TypeError; hicbir sey okunmaz', async () => {
        const hidden = {}
        Object.defineProperty(hidden, 'fallback', { value: 2_000_000n, enumerable: false })
        const descriptors = [
            {},
            new Map([['fallback', 1n]]),
            new Date(0),
            Object.create({ fallback: 9n }),
            Object.create({ standIn: 9n }),
            hidden,
            { maxTotal: 18_400_000n, maker: true },
            { hint: 500_000n },
            { learnedTotal: 2_142_000n },
        ]
        for (const lcxGas of descriptors) {
            for (const tokenIn of [LCX_NATIVE, USDC]) {
                const provider = fakeProvider(0n)
                await expect(buildLcxCalls({ ...base, provider, tokenIn, amountIn: 5n, tx: swapTx(), lcxGas })).rejects.toThrow(TypeError)
                expect(provider.call).not.toHaveBeenCalled()
            }
        }
    })

    it('hem standIn hem fallback tasiyan (onizleme + gonderim karisik) tanimlayici TypeError; hicbir sey okunmaz', async () => {
        const descriptors = [
            { standIn: 4_800_000n, fallback: 2_000_000n, maxTotal: 18_400_000n },
            { standIn: 1n, fallback: 1n },
            { standIn: undefined, fallback: undefined },
        ]
        for (const lcxGas of descriptors) {
            for (const tokenIn of [LCX_NATIVE, USDC]) {
                const provider = fakeProvider(0n)
                await expect(buildLcxCalls({ ...base, provider, tokenIn, amountIn: 5n, tx: swapTx(), lcxGas })).rejects.toThrow(TypeError)
                expect(provider.call).not.toHaveBeenCalled()
            }
        }
    })

    it('onizleme { standIn, learnedTotal? } ve gonderim { fallback, maxTotal, hint?, maker? } tanimlayicilari kabul edilir ve kopyalanir', async () => {
        const descriptors = [
            { standIn: 4_800_000n },
            { standIn: 4_800_000n, learnedTotal: 2_142_000n },
            { fallback: 1_000_000n, maxTotal: 12_381_772n },
            { fallback: 2_000_000n, maxTotal: 18_400_000n, hint: 627_841n, maker: true },
        ]
        for (const lcxGas of descriptors) {
            const calls = await buildLcxCalls({ ...base, provider: fakeProvider(0n), tokenIn: LCX_NATIVE, amountIn: 1000n, tx: swapTx('1000'), lcxGas })
            expect(calls).toHaveLength(1)
            expect(calls[0].lcxGas).toStrictEqual(lcxGas)
            expect(calls[0].lcxGas).not.toBe(lcxGas)
        }
    })
})

describe('plainCalls', () => {
    const SWAP = { to: ROUTER, value: 1000n, data: SWAP_DATA }

    it('lcxGas siyirir: yalniz { to, value, data } (toStrictEqual)', () => {
        const calls = [{ ...SWAP, lcxGas: { fallback: 2_000_000n, maxTotal: 18_400_000n, maker: true } }]
        expect(plainCalls(calls)).toStrictEqual([{ to: ROUTER, value: 1000n, data: SWAP_DATA }])
    })

    it('bigint value korunur; onay ve takas sirasi korunur', async () => {
        const built = await buildLcxCalls({
            owner: OWNER, target: ROUTER, provider: fakeProvider(0n), tokenIn: USDC, amountIn: 2_000_000n, tx: swapTx('7'),
            lcxGas: { fallback: 2_000_000n, maxTotal: 18_400_000n },
        })
        const plain = plainCalls(built)
        expect(plain).toStrictEqual([
            { to: USDC, value: 0n, data: erc20.encodeFunctionData('approve', [ROUTER, 2_000_000n]) },
            { to: ROUTER, value: 7n, data: SWAP_DATA },
        ])
        expect(typeof plain[1].value).toBe('bigint')
    })

    it('girdiyi DEGISTIRMEZ ve yeni nesneler dondurur', () => {
        const swap = Object.freeze({ ...SWAP, lcxGas: Object.freeze({ fallback: 2_000_000n, maxTotal: 18_400_000n }) })
        const calls = Object.freeze([swap])
        const plain = plainCalls(calls)
        expect(plain).not.toBe(calls)
        expect(plain[0]).not.toBe(swap)
        expect(swap.lcxGas).toEqual({ fallback: 2_000_000n, maxTotal: 18_400_000n })
        expect('lcxGas' in plain[0]).toBe(false)
        plain[0].value = 5n
        expect(swap.value).toBe(1000n)
    })

    it('zaten duz cagrilar: esit kopya; bos liste: bos liste; ek alanlar da atilir', () => {
        const plain = [{ to: ROUTER, value: 0n, data: SWAP_DATA }]
        const copy = plainCalls(plain)
        expect(copy).toStrictEqual(plain)
        expect(copy[0]).not.toBe(plain[0])
        expect(plainCalls([])).toStrictEqual([])
        expect(plainCalls([{ ...SWAP, ekstra: 1 }])).toStrictEqual([SWAP])
    })
})

const NOW = 1_795_086_000_000
const QUOTE = Object.freeze({
    kind: 'swap',
    quoteId: 'q_abc',
    chainId: 8453,
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: '2000000',
    // Fikstur (quote-base-usdc-weth): minOut = floor(amountOut * 0.995), yani 50 bps'te tam sinir.
    amountOut: '1109639748685926',
    minOut: '1104091549942496',
    slippageBps: 50,
    expiresAt: NOW / 1000 + 60,
    spender: ROUTER,
})
const SENT = Object.freeze({ chainId: 8453, tokenIn: USDC, tokenOut: WETH, amountIn: '2000000', slippageBps: 50 })

function codeOf(fn) {
    try {
        fn()
    } catch (e) {
        expect(e).toBeInstanceOf(LcxExecError)
        return e.code
    }
    return null
}

describe('assertLcxQuoteMatches', () => {
    it('eslesen teklif: hata yok (amountIn bigint de olabilir)', () => {
        expect(() => assertLcxQuoteMatches(QUOTE, SENT, NOW)).not.toThrow()
        expect(() => assertLcxQuoteMatches(QUOTE, { ...SENT, amountIn: 2_000_000n }, NOW)).not.toThrow()
        // Adres yazimi (kucuk harf) uyusmazlik sayilmaz; deger farki sayilir.
        expect(() => assertLcxQuoteMatches(QUOTE, { ...SENT, tokenIn: USDC.toLowerCase() }, NOW)).not.toThrow()
    })

    it('istek tarafinda her alan tek tek degisince LCX_QUOTE_MISMATCH', () => {
        const changes = {
            chainId: 1,
            tokenIn: WETH,
            tokenOut: USDC,
            amountIn: '2000001',
            // Kullanici teklifin uyguladigindan (50) SIKI bir kayma istiyor: teklif onun onayladigindan gevsek.
            slippageBps: 49,
        }
        for (const [field, value] of Object.entries(changes)) {
            expect(codeOf(() => assertLcxQuoteMatches(QUOTE, { ...SENT, [field]: value }, NOW)), field).toBe('LCX_QUOTE_MISMATCH')
        }
    })

    it('teklif tarafinda her alan tek tek degisince (ya da bozulunca) LCX_QUOTE_MISMATCH', () => {
        const changes = {
            chainId: 56,
            tokenIn: WETH,
            tokenOut: USDC,
            amountIn: '1999999',
            // Teklifin kaymasi kullanicininkinden (50) GENIS.
            slippageBps: 51,
            kind: 'otc',
            quoteId: '',
            minOut: '0',
            amountOut: '0',
        }
        for (const [field, value] of Object.entries(changes)) {
            expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, [field]: value }, SENT, NOW)), field).toBe('LCX_QUOTE_MISMATCH')
        }
        for (const field of ['kind', 'quoteId', 'chainId', 'tokenIn', 'tokenOut', 'amountIn', 'amountOut', 'minOut', 'slippageBps', 'expiresAt']) {
            const broken = { ...QUOTE }
            delete broken[field]
            expect(codeOf(() => assertLcxQuoteMatches(broken, SENT, NOW)), `${field} yok`).toBe('LCX_QUOTE_MISMATCH')
        }
        for (const bad of [null, undefined, 'q', 42, []]) {
            expect(codeOf(() => assertLcxQuoteMatches(bad, SENT, NOW))).toBe('LCX_QUOTE_MISMATCH')
        }
        // chainId dizge olarak gelirse esit sayilmaz.
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, chainId: '8453' }, SENT, NOW))).toBe('LCX_QUOTE_MISMATCH')
        // Sifir tutar hicbir zaman eslesmez.
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, amountIn: '0' }, { ...SENT, amountIn: '0' }, NOW))).toBe('LCX_QUOTE_MISMATCH')
    })

    it('kayma (I1, teklifle AYNI kural): HER turde teklifin kaymasi <= kullanicinin kaymasi ve >= 1', () => {
        for (const kind of ['swap', 'stable', 'rwa']) {
            // LCX stable varsayilani 30 (F3): kullanici 50 istedi -> daha siki, kabul (stable artik "fiyat degisti" dongusune girmez).
            expect(() => assertLcxQuoteMatches({ ...QUOTE, kind, slippageBps: 30 }, SENT, NOW), kind).not.toThrow()
            expect(() => assertLcxQuoteMatches({ ...QUOTE, kind, slippageBps: 50 }, SENT, NOW), kind).not.toThrow()
            expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, kind, slippageBps: 51 }, SENT, NOW)), kind).toBe('LCX_QUOTE_MISMATCH')
            expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, kind, slippageBps: 0 }, SENT, NOW)), kind).toBe('LCX_QUOTE_MISMATCH')
        }
        // Kullanicinin kaymasi gecersizse (tam sayi degil) eslesme yok.
        expect(codeOf(() => assertLcxQuoteMatches(QUOTE, { ...SENT, slippageBps: null }, NOW))).toBe('LCX_QUOTE_MISMATCH')
        expect(codeOf(() => assertLcxQuoteMatches(QUOTE, { ...SENT, slippageBps: 50.5 }, NOW))).toBe('LCX_QUOTE_MISMATCH')
    })

    it('alt sinir (C1): minOut >= floor(amountOut * (10000 - KULLANICININ bps i) / 10000); gevsek minOut imzaya gitmez', () => {
        const field = (fn) => {
            try {
                fn()
            } catch (e) {
                return e.field
            }
            return null
        }
        // minOut 1: kurcalanmis / eski bir teklif gevsek alt sinir tasiyamaz.
        for (const kind of ['swap', 'stable', 'rwa']) {
            expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, kind, minOut: '1' }, SENT, NOW)), kind).toBe('LCX_QUOTE_MISMATCH')
            expect(field(() => assertLcxQuoteMatches({ ...QUOTE, kind, minOut: '1' }, SENT, NOW)), kind).toBe('minOut')
        }
        // Tam sinir gecer, bir alti gecmez (fikstur 50 bps'te tam sinirda).
        expect(() => assertLcxQuoteMatches(QUOTE, SENT, NOW)).not.toThrow()
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, minOut: '1104091549942495' }, SENT, NOW))).toBe('LCX_QUOTE_MISMATCH')
        // Sinir YURUTME ANINDAKI kullanici kaymasiyla kurulur: 100 bps'te floor(amountOut * 0.99) = 1098543351199066 yeter.
        expect(() => assertLcxQuoteMatches({ ...QUOTE, minOut: '1098543351199066' }, { ...SENT, slippageBps: 100 }, NOW)).not.toThrow()
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, minOut: '1098543351199065' }, { ...SENT, slippageBps: 100 }, NOW))).toBe('LCX_QUOTE_MISMATCH')
        // Ayni minOut, kullanici 50 bps'e donunce gevsek kalir.
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, minOut: '1098543351199066' }, SENT, NOW))).toBe('LCX_QUOTE_MISMATCH')
        // amountOut yok / sifir / bozuk: sinir kurulamaz.
        for (const amountOut of [undefined, '0', '', '1.5', -1, 1109639748685926]) {
            expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, amountOut }, SENT, NOW)), String(amountOut)).toBe('LCX_QUOTE_MISMATCH')
        }
    })

    it('expiresAt gecmis ya da tam simdi: LCX_REQUOTE; bir saniye sonrasi gecerli', () => {
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, expiresAt: NOW / 1000 - 1 }, SENT, NOW))).toBe('LCX_REQUOTE')
        expect(codeOf(() => assertLcxQuoteMatches({ ...QUOTE, expiresAt: NOW / 1000 }, SENT, NOW))).toBe('LCX_REQUOTE')
        expect(() => assertLcxQuoteMatches({ ...QUOTE, expiresAt: NOW / 1000 + 1 }, SENT, NOW)).not.toThrow()
    })

    it('now verilmezse cagiran hatasi (TypeError): sessizce gecmez', () => {
        expect(() => assertLcxQuoteMatches(QUOTE, SENT)).toThrow(TypeError)
    })
})

describe('toLcxExecError / lcxErrorBody', () => {
    it('yeniden teklif gerektiren redler LCX_REQUOTE', () => {
        for (const code of ['QUOTE_EXPIRED', 'price_moved', 'stale', 'store_unavailable', 'slippage_mismatch']) {
            const e = toLcxExecError(new LcxRefusalError(code))
            expect(e.code, code).toBe('LCX_REQUOTE')
            expect(lcxErrorBody(e)).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })
        }
    })

    it('diger redler LCX_UNAVAILABLE + lcxCode; ulasilamazlik LCX_UNAVAILABLE', () => {
        const refused = toLcxExecError(new LcxRefusalError('use_rwa'))
        expect(lcxErrorBody(refused)).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE', lcxCode: 'use_rwa' })
        const down = toLcxExecError(new LcxUnavailableError('timeout'))
        expect(lcxErrorBody(down)).toEqual({ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' })
    })

    it('dogrulayici uyusmazligi LCX_TX_MISMATCH + field', () => {
        const e = toLcxExecError(new LcxTxMismatchError('recipient'))
        expect(lcxErrorBody(e)).toEqual({ error: 'LCX_TX_MISMATCH', code: 'LCX_TX_MISMATCH', field: 'recipient' })
    })

    it('teklif uyusmazliginin yaniti field TASIMAZ; LcxExecError oldugu gibi gecer; baska hata null', () => {
        let caught
        try { assertLcxQuoteMatches({ ...QUOTE, amountIn: '1' }, SENT, NOW) } catch (e) { caught = e }
        expect(toLcxExecError(caught)).toBe(caught)
        expect(lcxErrorBody(caught)).toEqual({ error: 'LCX_QUOTE_MISMATCH', code: 'LCX_QUOTE_MISMATCH' })
        expect(toLcxExecError(new Error('boom'))).toBeNull()
        expect(toLcxExecError(undefined)).toBeNull()
    })

    it('dort kod da islem karti tablosunda (jenerik metne dusmez)', () => {
        expect(LCX_EXEC_CODES).toEqual(['LCX_REQUOTE', 'LCX_QUOTE_MISMATCH', 'LCX_TX_MISMATCH', 'LCX_UNAVAILABLE'])
        for (const code of LCX_EXEC_CODES) {
            expect(Object.prototype.hasOwnProperty.call(TX_ERRORS, code), code).toBe(true)
            expect(resolveTxError(code), code).not.toBe('transactionStatus.errors.generic')
        }
        expect(() => new LcxExecError('BASKA')).toThrow(TypeError)
    })

    it('ortak (mevcut) kodlar INSUFFICIENT_BALANCE ve ONCHAIN_FAILED kabul edilir, tabloda var, yanit { error, code }', () => {
        expect(LCX_SHARED_CODES).toEqual(['INSUFFICIENT_BALANCE', 'ONCHAIN_FAILED'])
        for (const code of LCX_SHARED_CODES) {
            const e = new LcxExecError(code)
            expect(lcxErrorBody(e)).toEqual({ error: code, code })
            expect(toLcxExecError(e)).toBe(e)
            expect(Object.prototype.hasOwnProperty.call(TX_ERRORS, code), code).toBe(true)
        }
    })

    it('hisse yoluna ozgu LCX_SLIPPAGE_LIMIT kabul edilir, yanit { error, code }; ekran kodlari (LCX_EXEC_CODES) ve kart tablosu degismez', () => {
        expect(LCX_STOCK_CODES).toEqual(['LCX_SLIPPAGE_LIMIT', 'LCX_UNREF_CAP', 'LCX_UNREF_ACK'])
        const e = new LcxExecError('LCX_SLIPPAGE_LIMIT')
        expect(e.code).toBe('LCX_SLIPPAGE_LIMIT')
        expect(lcxErrorBody(e)).toEqual({ error: 'LCX_SLIPPAGE_LIMIT', code: 'LCX_SLIPPAGE_LIMIT' })
        expect(toLcxExecError(e)).toBe(e)
        // Hisse yolu bu kodu islem karti acilmadan dondurur ve ekranda motor hata anahtariyla (stockTrade.error.SLIPPAGE_LIMIT) gosterilir:
        // genel Takas ekraninin alti kodu ve islem karti tablosu bu kodu tasimaz.
        expect(LCX_EXEC_CODES).not.toContain('LCX_SLIPPAGE_LIMIT')
        expect(LCX_SHARED_CODES).not.toContain('LCX_SLIPPAGE_LIMIT')
        expect(Object.prototype.hasOwnProperty.call(TX_ERRORS, 'LCX_SLIPPAGE_LIMIT')).toBe(false)
    })

    it('referanssiz hisse kodlari LCX_UNREF_CAP ve LCX_UNREF_ACK: kabul edilir, yanit { error, code }; LCX_EXEC_CODES, LCX_SHARED_CODES ve TX_ERRORS\'ta yok', () => {
        for (const code of ['LCX_UNREF_CAP', 'LCX_UNREF_ACK']) {
            expect(LCX_STOCK_CODES, code).toContain(code)
            const e = new LcxExecError(code)
            expect(e.code, code).toBe(code)
            expect(lcxErrorBody(e), code).toEqual({ error: code, code })
            expect(toLcxExecError(e), code).toBe(e)
            expect(LCX_EXEC_CODES, code).not.toContain(code)
            expect(LCX_SHARED_CODES, code).not.toContain(code)
            expect(Object.prototype.hasOwnProperty.call(TX_ERRORS, code), code).toBe(false)
        }
        expect(lcxErrorBody(new LcxExecError('LCX_UNREF_CAP'))).toEqual({ error: 'LCX_UNREF_CAP', code: 'LCX_UNREF_CAP' })
        expect(Object.isFrozen(LCX_STOCK_CODES)).toBe(true)
    })
})

// T9 dongu kirici: AYNI takas icin TTL (60 sn) icinde IKINCI slippage_mismatch, "fiyat degisti" yerine genel ret olur. Saf yardimci;
// arka plan (background.js) tek bir ornegi tutar ve yalniz LcxRefusalError('slippage_mismatch') icin sorar.
describe('slippage_mismatch -> LCX_REQUOTE ve dongu kirici (T9)', () => {
    it('slippage_mismatch yeniden teklif gerektiren redlerdendir: LCX_REQUOTE, govde { error, code }', () => {
        const e = toLcxExecError(new LcxRefusalError('slippage_mismatch'))
        expect(e).toBeInstanceOf(LcxExecError)
        expect(e.code).toBe('LCX_REQUOTE')
        expect(lcxErrorBody(e)).toEqual({ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' })
        // LcxUnavailableError ayni adli bir sebeple REQUOTE olmaz (yalniz LCX in reddi sayilir)
        expect(toLcxExecError(new LcxUnavailableError('slippage_mismatch')).code).toBe('LCX_UNAVAILABLE')
    })

    it('sabitler: TTL 60000 ms, en cok 16 girdi', () => {
        expect(MISMATCH_BREAKER_TTL_MS).toBe(60_000)
        expect(MISMATCH_BREAKER_MAX).toBe(16)
    })

    describe('mismatchKey', () => {
        it('chainId|tokenIn|tokenOut|amountIn; adresler kucuk harf; bigint ve dize esit', () => {
            const key = mismatchKey({ chainId: 8453, tokenIn: '0xAbC', tokenOut: '0xDEF', amountIn: 2000000n })
            expect(key).toBe('8453|0xabc|0xdef|2000000')
            expect(mismatchKey({ chainId: 8453, tokenIn: '0xabc', tokenOut: '0xdef', amountIn: '2000000' })).toBe(key)
        })

        it('zincir, token ve tutar farki farkli anahtar uretir', () => {
            const base = { chainId: 8453, tokenIn: '0xabc', tokenOut: '0xdef', amountIn: '2000000' }
            const key = mismatchKey(base)
            for (const over of [{ chainId: 1 }, { tokenIn: '0xabd' }, { tokenOut: '0xdee' }, { amountIn: '2000001' }]) {
                expect(mismatchKey({ ...base, ...over }), JSON.stringify(over)).not.toBe(key)
            }
            // yer degistirme (in <-> out) ayni takas degildir
            expect(mismatchKey({ ...base, tokenIn: '0xdef', tokenOut: '0xabc' })).not.toBe(key)
        })
    })

    describe('createMismatchBreaker', () => {
        const K = '8453|0xabc|0xdef|2000000'

        it('varsayilanlar: ilk olay false; 59999 ms sonra true; 60000 ms sonra false (kayan pencere); sonraki +1 true', () => {
            const breaker = createMismatchBreaker()
            const t0 = 1_000
            expect(breaker.repeated(K, t0)).toBe(false)
            expect(breaker.repeated(K, t0 + 59_999)).toBe(true)
            // pencere SON olaydan kayar: onceki olay t0 + 59999 idi, simdi tam 60000 sonra
            expect(breaker.repeated(K, t0 + 59_999 + 60_000)).toBe(false)
            expect(breaker.repeated(K, t0 + 59_999 + 60_000 + 1)).toBe(true)
        })

        it('sinir tam 60000: onceki olaydan 60000 ms sonra "ikinci" sayilmaz, 59999 sayilir', () => {
            const a = createMismatchBreaker()
            expect(a.repeated(K, 0)).toBe(false)
            expect(a.repeated(K, 60_000)).toBe(false)
            const b = createMismatchBreaker()
            expect(b.repeated(K, 0)).toBe(false)
            expect(b.repeated(K, 59_999)).toBe(true)
        })

        it('her olay zaman damgasini tazeler: surekli tekrar eden olay hep true kalir', () => {
            const breaker = createMismatchBreaker()
            expect(breaker.repeated(K, 0)).toBe(false)
            let t = 0
            for (let i = 0; i < 6; i += 1) {
                t += 50_000 // her adim TTL nin altinda, toplam TTL yi cok asar
                expect(breaker.repeated(K, t), `adim ${i}`).toBe(true)
            }
        })

        it('bagimsiz anahtarlar birbirini tetiklemez', () => {
            const breaker = createMismatchBreaker()
            expect(breaker.repeated('a', 0)).toBe(false)
            expect(breaker.repeated('b', 1)).toBe(false)
            expect(breaker.repeated('a', 2)).toBe(true)
            expect(breaker.repeated('c', 3)).toBe(false)
            expect(breaker.repeated('b', 4)).toBe(true)
        })

        it('size girdi sayisidir; clear hepsini siler ve sonraki olay yine ilk olur', () => {
            const breaker = createMismatchBreaker()
            expect(breaker.size).toBe(0)
            breaker.repeated('a', 0)
            breaker.repeated('b', 0)
            expect(breaker.size).toBe(2)
            breaker.repeated('a', 1)
            expect(breaker.size).toBe(2) // ayni anahtar ikinci girdi acmaz
            breaker.clear()
            expect(breaker.size).toBe(0)
            expect(breaker.repeated('a', 2)).toBe(false)
        })

        it('17. farkli anahtar EN ESKIYI atar: size 16 kalir, atilan anahtar yine ilk olay olur', () => {
            const breaker = createMismatchBreaker()
            for (let i = 0; i < 16; i += 1) expect(breaker.repeated(`k${i}`, i)).toBe(false)
            expect(breaker.size).toBe(16)
            expect(breaker.repeated('k16', 16)).toBe(false)
            expect(breaker.size).toBe(16)
            // k0 atildi: yeniden gorulunce ilk olay (false); k1 hala bilinir (true)
            expect(breaker.repeated('k1', 17)).toBe(true)
            expect(breaker.repeated('k0', 18)).toBe(false)
        })

        it('tekrar eden olay anahtari EN YENI yapar: max 2 iken a, b, a, c -> b atilir, a kalir', () => {
            const breaker = createMismatchBreaker({ max: 2 })
            expect(breaker.repeated('a', 0)).toBe(false)
            expect(breaker.repeated('b', 1)).toBe(false)
            expect(breaker.repeated('a', 2)).toBe(true)
            expect(breaker.repeated('c', 3)).toBe(false)
            expect(breaker.size).toBe(2)
            expect(breaker.repeated('a', 4)).toBe(true) // a atilmadi
            expect(breaker.repeated('b', 5)).toBe(false) // b atilmisti
        })

        it('ttlMs ve max ozellestirilebilir', () => {
            const breaker = createMismatchBreaker({ ttlMs: 100, max: 3 })
            expect(breaker.repeated('a', 0)).toBe(false)
            expect(breaker.repeated('a', 99)).toBe(true)
            expect(breaker.repeated('a', 198)).toBe(true) // 99 ms sonra
            expect(breaker.repeated('a', 298)).toBe(false) // tam 100 ms sonra: sinir DAHIL DEGIL
        })

        it('sonlu olmayan saat (NaN, Infinity, undefined, null, dize) KAPALI-BASARISIZ: true doner ve durumu bozmaz (damga yazilmaz)', () => {
            const breaker = createMismatchBreaker()
            for (const bad of [NaN, Infinity, -Infinity, undefined, null, '1000']) {
                expect(breaker.repeated(K, bad), String(bad)).toBe(true)
            }
            expect(breaker.size).toBe(0) // bos anahtar icin hic girdi acilmadi
            // NaN damgasi birakilmadi: sonraki gecerli olaylar normal calisir
            expect(breaker.repeated(K, 1000)).toBe(false)
            expect(breaker.repeated(K, 1001)).toBe(true)
            // bilinen anahtarda da damga bozulmaz: son gecerli olay 1001 kalir (NaN yazilsaydi asagidaki true false olurdu)
            expect(breaker.repeated(K, NaN)).toBe(true)
            expect(breaker.repeated(K, 1001 + 59_999)).toBe(true)
            expect(breaker.size).toBe(1)
        })

        it('iki ornek birbirinden bagimsizdir (modul durumu yok)', () => {
            const one = createMismatchBreaker()
            const two = createMismatchBreaker()
            expect(one.repeated(K, 0)).toBe(false)
            expect(two.repeated(K, 1)).toBe(false)
            expect(one.repeated(K, 2)).toBe(true)
        })
    })
})
