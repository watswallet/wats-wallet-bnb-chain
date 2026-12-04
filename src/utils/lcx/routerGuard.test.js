import { describe, it, expect, vi, afterAll } from 'vitest'
import { Interface, getAddress } from 'ethers'
import { readFileSync } from 'node:fs'
import {
    LCX_ROUTERS,
    LCX_NATIVE,
    SWAP_SPLIT_SELECTOR,
    MAKER_SWAP_SELECTOR,
    LcxTxMismatchError,
    verifyLcxSwapTx,
    approvalTargetFor,
    ENTRYPOINTS,
    LCX_MAX_CALLDATA_BYTES,
    lcxEntrypointFor,
    inspectLcxSwapTx,
} from './routerGuard.js'
import { LCX_MAKER_CHAIN_IDS } from './makerChains.js'
import buildEthUsdc from './fixtures/build-base-eth-usdc.json'
import buildUsdcWeth from './fixtures/build-base-usdc-weth.json'
import buildStable from './fixtures/stable-build-base-usdc-usdt.json'
import quoteEthUsdc from './fixtures/quote-base-eth-usdc.json'
import quoteUsdcWeth from './fixtures/quote-base-usdc-weth.json'
import quoteStable from './fixtures/stable-quote-base-usdc-usdt.json'

// Bagimsiz kopya: modul ABI'sini yanlis yazarsa secici degisir ve testler duser.
const SWAP_SPLIT_ABI =
    'function swapSplit(address tokenIn, address tokenOut, uint256 totalIn, uint256 minAmountOut, address recipient, uint256 deadline, (uint256 amountIn, (uint8 family, address pool, address tokenIn, address tokenOut, uint256 aux)[] hops)[] legs) payable returns (uint256 amountOut)'
const iface = new Interface([SWAP_SPLIT_ABI])

const ROUTER_A = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'
const ROUTER_B = '0x0000000000654902B6Ed6cC240cc81CB4c4a3dff'
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3'

const addr = (hex) => getAddress(hex.toLowerCase())
const USDC = addr('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')
const WETH = addr('0x4200000000000000000000000000000000000006')
const OTHER_TOKEN = addr('0x1111111111111111111111111111111111111111')
const POOL = addr('0x2222222222222222222222222222222222222222')
const RECIPIENT = addr('0x3333333333333333333333333333333333333333')
const OTHER_RECIPIENT = addr('0x4444444444444444444444444444444444444444')

const NOW_SEC = 1_795_086_000
const NOW = NOW_SEC * 1000
const AMOUNT_IN = 2_000_000n
const MIN_OUT = 1_000n

function calldata(over = {}) {
    const a = {
        tokenIn: USDC,
        tokenOut: WETH,
        totalIn: AMOUNT_IN,
        minAmountOut: MIN_OUT,
        recipient: RECIPIENT,
        deadline: BigInt(NOW_SEC + 300),
        ...over,
    }
    const legs = a.legs ?? [
        {
            amountIn: a.totalIn,
            hops: [{ family: 2, pool: POOL, tokenIn: a.tokenIn, tokenOut: a.tokenOut, aux: 0n }],
        },
    ]
    return iface.encodeFunctionData('swapSplit', [
        a.tokenIn,
        a.tokenOut,
        a.totalIn,
        a.minAmountOut,
        a.recipient,
        a.deadline,
        legs,
    ])
}

function makeTx(opts = {}) {
    const { value = '0', data, over } = opts
    // 'to' acikca undefined verilebilsin diye varsayilan 'in' operatoruyle uygulanir.
    const to = 'to' in opts ? opts.to : ROUTER_A
    return { to, data: data ?? calldata(over), value }
}

const EXPECT = {
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: AMOUNT_IN,
    minOut: MIN_OUT,
    recipient: RECIPIENT,
}

function run(patch = {}) {
    // Anahtar varsa (undefined/null dahil) oldugu gibi gecer; yoksa varsayilan.
    const pick = (k, dflt) => (k in patch ? patch[k] : dflt)
    return verifyLcxSwapTx({
        chainId: pick('chainId', 8453),
        tx: pick('tx', makeTx()),
        expect: pick('expect', EXPECT),
        now: pick('now', NOW),
    })
}

function expectMismatch(fn, field) {
    let caught
    try {
        fn()
    } catch (e) {
        caught = e
    }
    expect(caught, `"${field}" icin hata beklendi`).toBeInstanceOf(LcxTxMismatchError)
    expect(caught).toBeInstanceOf(Error)
    expect(caught.code).toBe('LCX_TX_MISMATCH')
    expect(caught.field).toBe(field)
}

describe('sabitler', () => {
    it('router eslemesi: Global Constraints ile birebir, checksum li', () => {
        for (const id of [1, 8453, 42161, 10]) expect(LCX_ROUTERS[id]).toBe(ROUTER_A)
        for (const id of [56, 137, 100, 25]) expect(LCX_ROUTERS[id]).toBe(ROUTER_B)
        expect(Object.keys(LCX_ROUTERS).map(Number).sort((a, b) => a - b)).toEqual(
            [1, 56, 10, 137, 42161, 8453, 100, 25].sort((a, b) => a - b)
        )
        for (const v of Object.values(LCX_ROUTERS)) expect(getAddress(v)).toBe(v)
    })

    it('eslem donduruldu (calisma zamaninda degistirilemez)', () => {
        expect(Object.isFrozen(LCX_ROUTERS)).toBe(true)
    })

    it('native ve secici', () => {
        expect(LCX_NATIVE).toBe('0x0000000000000000000000000000000000000000')
        expect(SWAP_SPLIT_SELECTOR).toBe('0xfc54261d')
        expect(iface.getFunction('swapSplit').selector).toBe(SWAP_SPLIT_SELECTOR)
    })

    it('hata sinifi', () => {
        const e = new LcxTxMismatchError('to')
        expect(e).toBeInstanceOf(Error)
        expect(e.code).toBe('LCX_TX_MISMATCH')
        expect(e.field).toBe('to')
    })
})

describe('verifyLcxSwapTx: gecerli', () => {
    it('tum alanlar eslesir -> minAmountOut doner', () => {
        expect(run()).toEqual({ minAmountOut: MIN_OUT })
    })

    it('minAmountOut beklenenden buyukse de gecer ve gercek degeri doner', () => {
        const tx = makeTx({ over: { minAmountOut: MIN_OUT + 5n } })
        expect(run({ tx })).toEqual({ minAmountOut: MIN_OUT + 5n })
    })

    it('adresler kucuk harfle gelse de (LCX biçimi) eslesir', () => {
        const lower = {
            ...EXPECT,
            tokenIn: EXPECT.tokenIn.toLowerCase(),
            tokenOut: EXPECT.tokenOut.toLowerCase(),
            recipient: EXPECT.recipient.toLowerCase(),
        }
        const tx = makeTx({ to: ROUTER_A.toLowerCase() })
        expect(run({ tx, expect: lower })).toEqual({ minAmountOut: MIN_OUT })
    })

    it('her ag kendi router i ile gecer', () => {
        for (const [id, router] of Object.entries(LCX_ROUTERS)) {
            expect(run({ chainId: Number(id), tx: makeTx({ to: router }) })).toEqual({
                minAmountOut: MIN_OUT,
            })
        }
    })

    it('native girdi: value === amountIn gecer', () => {
        const over = { tokenIn: LCX_NATIVE }
        const exp = { ...EXPECT, tokenIn: LCX_NATIVE }
        const tx = makeTx({ over, value: AMOUNT_IN.toString() })
        expect(run({ tx, expect: exp })).toEqual({ minAmountOut: MIN_OUT })
    })

    it('ERC-20 girdi: value "0" gecer', () => {
        expect(run({ tx: makeTx({ value: '0' }) })).toEqual({ minAmountOut: MIN_OUT })
    })
})

describe('verifyLcxSwapTx: reddedilenler (her biri kendi field i ile)', () => {
    it('chainId 42220 -> chainId', () => {
        expectMismatch(() => run({ chainId: 42220 }), 'chainId')
    })

    it('to baska agin router i -> to', () => {
        expectMismatch(() => run({ tx: makeTx({ to: ROUTER_B }) }), 'to')
    })

    it('to rastgele adres / Permit2 / gecersiz -> to', () => {
        expectMismatch(() => run({ tx: makeTx({ to: OTHER_TOKEN }) }), 'to')
        expectMismatch(() => run({ tx: makeTx({ to: PERMIT2 }) }), 'to')
        expectMismatch(() => run({ tx: makeTx({ to: 'router' }) }), 'to')
        expectMismatch(() => run({ tx: makeTx({ to: undefined }) }), 'to')
    })

    it('secici swapSplitAllowance 0xfd0f402c -> selector', () => {
        const data = '0xfd0f402c' + '00'.repeat(32 * 8)
        expectMismatch(() => run({ tx: makeTx({ data }) }), 'selector')
    })

    it('secici permitBatchAndSwap 0x6ae1838b -> selector', () => {
        const data = '0x6ae1838b' + '00'.repeat(32 * 8)
        expectMismatch(() => run({ tx: makeTx({ data }) }), 'selector')
    })

    it('recipient farkli -> recipient', () => {
        const tx = makeTx({ over: { recipient: OTHER_RECIPIENT } })
        expectMismatch(() => run({ tx }), 'recipient')
    })

    it('tokenIn farkli -> tokenIn', () => {
        const tx = makeTx({ over: { tokenIn: OTHER_TOKEN } })
        expectMismatch(() => run({ tx }), 'tokenIn')
    })

    it('tokenOut farkli -> tokenOut', () => {
        const tx = makeTx({ over: { tokenOut: OTHER_TOKEN } })
        expectMismatch(() => run({ tx }), 'tokenOut')
    })

    it('tokenOut sifir adres beklenmezken -> tokenOut (ozel durum yok)', () => {
        const tx = makeTx({ over: { tokenOut: LCX_NATIVE } })
        expectMismatch(() => run({ tx }), 'tokenOut')
    })

    it('totalIn !== amountIn -> amountIn (fazla ve eksik)', () => {
        expectMismatch(() => run({ tx: makeTx({ over: { totalIn: AMOUNT_IN + 1n } }) }), 'amountIn')
        expectMismatch(() => run({ tx: makeTx({ over: { totalIn: AMOUNT_IN - 1n } }) }), 'amountIn')
    })

    it('minAmountOut < expect.minOut -> minOut', () => {
        const tx = makeTx({ over: { minAmountOut: MIN_OUT - 1n } })
        expectMismatch(() => run({ tx }), 'minOut')
    })

    it('deadline gecmis ya da simdiye esit -> deadline', () => {
        expectMismatch(
            () => run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC) } }) }),
            'deadline'
        )
        expectMismatch(
            () => run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC - 1) } }) }),
            'deadline'
        )
    })

    it('deadline now + 3600 sn den uzak -> deadline', () => {
        expectMismatch(
            () => run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC + 3601) } }) }),
            'deadline'
        )
    })

    it('deadline sinirlari: (now, now + 3600] araligi gecer', () => {
        expect(() => run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC + 1) } }) })).not.toThrow()
        expect(() =>
            run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC + 3600) } }) })
        ).not.toThrow()
    })

    it('deadline: now ms kesirli olsa da saniye karsilastirmasi bozulmaz', () => {
        // now = 1795086000.999 sn: deadline = 1795086000 hala gecmis.
        expectMismatch(
            () => run({ now: NOW + 999, tx: makeTx({ over: { deadline: BigInt(NOW_SEC) } }) }),
            'deadline'
        )
        // 1795086001 > 1795086000.999 -> gecer.
        expect(() =>
            run({ now: NOW + 999, tx: makeTx({ over: { deadline: BigInt(NOW_SEC + 1) } }) })
        ).not.toThrow()
    })

    it('deadline 300 sn e bagli degil: 1800 sn de gecer (F5)', () => {
        expect(() =>
            run({ tx: makeTx({ over: { deadline: BigInt(NOW_SEC + 1800) } }) })
        ).not.toThrow()
    })

    it('now sayi degilse kapali basarisiz -> deadline', () => {
        expectMismatch(() => run({ now: Number.NaN }), 'deadline')
    })

    it('native girdide value !== amountIn -> value (eksik, fazla, sifir)', () => {
        const over = { tokenIn: LCX_NATIVE }
        const exp = { ...EXPECT, tokenIn: LCX_NATIVE }
        for (const value of [(AMOUNT_IN - 1n).toString(), (AMOUNT_IN + 1n).toString(), '0']) {
            expectMismatch(() => run({ tx: makeTx({ over, value }), expect: exp }), 'value')
        }
    })

    it('ERC-20 girdide value sifir degil -> value', () => {
        expectMismatch(() => run({ tx: makeTx({ value: '1' }) }), 'value')
        expectMismatch(() => run({ tx: makeTx({ value: AMOUNT_IN.toString() }) }), 'value')
    })

    it('value sayiya cevrilemiyorsa -> value', () => {
        expectMismatch(() => run({ tx: makeTx({ value: 'abc' }) }), 'value')
        expectMismatch(() => run({ tx: makeTx({ value: '1.5' }) }), 'value')
    })

    it('data cozulemiyor -> data', () => {
        const trunc = SWAP_SPLIT_SELECTOR + 'ab'.repeat(10)
        expectMismatch(() => run({ tx: makeTx({ data: trunc }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ data: SWAP_SPLIT_SELECTOR }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ data: '0x' }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ data: 'zz-not-hex' }) }), 'data')
        expectMismatch(() => run({ tx: { to: ROUTER_A, data: undefined, value: '0' } }), 'data')
    })

    it('tx yok -> hata (sessizce gecmez)', () => {
        expect(() => run({ tx: null })).toThrow(LcxTxMismatchError)
        expect(() => run({ tx: undefined })).toThrow(LcxTxMismatchError)
    })

    it('expect adresi gecersizse kapali basarisiz', () => {
        expectMismatch(() => run({ expect: { ...EXPECT, recipient: 'nope' } }), 'recipient')
        expectMismatch(() => run({ expect: { ...EXPECT, tokenIn: undefined } }), 'tokenIn')
    })

    // Bozuk beklenti kapali basarisiz olmali: `x < undefined` / `x < 'abc'` / `x < -1n` karsilastirmasi
    // sessizce gecerdi (gercek USDC->WETH fiksturunde dogrulandi).
    it('expect.minOut bigint degilse ya da negatifse -> minOut', () => {
        for (const bad of [undefined, null, 'abc', '1000', 1000, -1n, {}]) {
            expectMismatch(() => run({ expect: { ...EXPECT, minOut: bad } }), 'minOut')
        }
        // 0n gecerli bir alt sinir (sinir degeri).
        expect(run({ expect: { ...EXPECT, minOut: 0n } })).toEqual({ minAmountOut: MIN_OUT })
    })

    it('expect.amountIn bigint degilse ya da pozitif degilse -> amountIn', () => {
        for (const bad of [undefined, null, 'abc', '2000000', 2_000_000, 0n, -1n, {}]) {
            expectMismatch(() => run({ expect: { ...EXPECT, amountIn: bad } }), 'amountIn')
        }
    })

    it('expect.minOut/amountIn eksik (alan hic yok) -> kapali basarisiz', () => {
        const { minOut, ...noMinOut } = EXPECT
        const { amountIn, ...noAmountIn } = EXPECT
        expectMismatch(() => run({ expect: noMinOut }), 'minOut')
        expectMismatch(() => run({ expect: noAmountIn }), 'amountIn')
    })
})

describe('verifyLcxSwapTx: kanonik calldata ve bacak toplami', () => {
    const goodData = () => calldata()

    it('calldata sonuna bayt eklenirse -> data', () => {
        expectMismatch(() => run({ tx: makeTx({ data: goodData() + 'deadbeef' }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ data: goodData() + '00'.repeat(32) }) }), 'data')
    })

    it('ofset boslugu (cozum ayni, bayt dizisi farkli) -> data', () => {
        // legs'in ofsetini (7. kelime) 32 artirip basliktan sonra 32 sifir bayt ekle: Solidity ve
        // ethers ayni degerleri cozer, ama kanonik kodlama degildir.
        const body = goodData().slice(10)
        const head = body.slice(0, 7 * 64)
        const tail = body.slice(7 * 64)
        const off = BigInt('0x' + head.slice(6 * 64, 7 * 64))
        const data =
            SWAP_SPLIT_SELECTOR +
            head.slice(0, 6 * 64) +
            (off + 32n).toString(16).padStart(64, '0') +
            '00'.repeat(32) +
            tail
        // Test anlamli olsun: bu bayt dizisi gercekten cozuluyor ve degerler ayni.
        const decoded = iface.decodeFunctionData('swapSplit', data)
        expect(decoded.totalIn).toBe(AMOUNT_IN)
        expect(decoded.recipient).toBe(RECIPIENT)
        expectMismatch(() => run({ tx: makeTx({ data }) }), 'data')
    })

    it('onaltilik harf boyutu fark etmez: buyuk harfli calldata gecer', () => {
        const upper = '0x' + goodData().slice(2).toUpperCase()
        expect(run({ tx: makeTx({ data: upper }) })).toEqual({ minAmountOut: MIN_OUT })
    })

    it('bacak toplami totalIn - 1 -> data', () => {
        const legs = [
            {
                amountIn: AMOUNT_IN - 1n,
                hops: [{ family: 2, pool: POOL, tokenIn: USDC, tokenOut: WETH, aux: 0n }],
            },
        ]
        expectMismatch(() => run({ tx: makeTx({ over: { legs } }) }), 'data')
    })

    it('bacak toplami totalIn + 1 ve bacaksiz -> data', () => {
        const hops = [{ family: 2, pool: POOL, tokenIn: USDC, tokenOut: WETH, aux: 0n }]
        expectMismatch(
            () => run({ tx: makeTx({ over: { legs: [{ amountIn: AMOUNT_IN + 1n, hops }] } }) }),
            'data'
        )
        expectMismatch(() => run({ tx: makeTx({ over: { legs: [] } }) }), 'data')
    })

    it('birden cok bacak toplami totalIn ise gecer', () => {
        const hops = [{ family: 2, pool: POOL, tokenIn: USDC, tokenOut: WETH, aux: 0n }]
        const legs = [
            { amountIn: AMOUNT_IN - 500n, hops },
            { amountIn: 500n, hops },
        ]
        expect(run({ tx: makeTx({ over: { legs } }) })).toEqual({ minAmountOut: MIN_OUT })
    })
})

describe('verifyLcxSwapTx: gercek LCX build fikstürleri (F5)', () => {
    const cases = [
        ['ETH -> USDC (native girdi)', buildEthUsdc, quoteEthUsdc],
        ['USDC -> WETH', buildUsdcWeth, quoteUsdcWeth],
        ['USDC -> USDT (stablecoin)', buildStable, quoteStable],
    ]

    for (const [name, build, quote] of cases) {
        it(name, () => {
            const swap = build.data.swap
            const q = quote.data.quote
            const decoded = iface.decodeFunctionData('swapSplit', swap.data)
            const exp = {
                tokenIn: q.input.token,
                tokenOut: q.output.token,
                amountIn: BigInt(q.input.amount),
                minOut: BigInt(q.output.minimumAmount),
                recipient: decoded.recipient,
            }
            const now = (Number(decoded.deadline) - 300) * 1000
            const res = verifyLcxSwapTx({ chainId: swap.chainId, tx: swap, expect: exp, now })
            expect(res).toEqual({ minAmountOut: BigInt(q.output.minimumAmount) })
            expect(approvalTargetFor({ chainId: swap.chainId, build: {}, quote: q })).toBe(
                LCX_ROUTERS[8453]
            )
        })
    }

    it('gercek fikstur + sona eklenen bayt reddedilir (deadbeef, 32 sifir bayt)', () => {
        const swap = buildUsdcWeth.data.swap
        const q = quoteUsdcWeth.data.quote
        const decoded = iface.decodeFunctionData('swapSplit', swap.data)
        const exp = {
            tokenIn: q.input.token,
            tokenOut: q.output.token,
            amountIn: BigInt(q.input.amount),
            minOut: BigInt(q.output.minimumAmount),
            recipient: decoded.recipient,
        }
        const now = (Number(decoded.deadline) - 300) * 1000
        for (const extra of ['deadbeef', '00'.repeat(32)]) {
            const tx = { ...swap, data: swap.data + extra }
            expectMismatch(
                () => verifyLcxSwapTx({ chainId: swap.chainId, tx, expect: exp, now }),
                'data'
            )
        }
    })

    it('ayni fikstur bir alan bozulunca reddedilir', () => {
        const swap = buildUsdcWeth.data.swap
        const q = quoteUsdcWeth.data.quote
        const decoded = iface.decodeFunctionData('swapSplit', swap.data)
        const exp = {
            tokenIn: q.input.token,
            tokenOut: q.output.token,
            amountIn: BigInt(q.input.amount),
            minOut: BigInt(q.output.minimumAmount),
            recipient: OTHER_RECIPIENT,
        }
        const now = (Number(decoded.deadline) - 300) * 1000
        expectMismatch(
            () => verifyLcxSwapTx({ chainId: swap.chainId, tx: swap, expect: exp, now }),
            'recipient'
        )
    })
})

describe('approvalTargetFor', () => {
    it('build.approval.target router ise doner', () => {
        const build = { approval: { target: ROUTER_A } }
        expect(approvalTargetFor({ chainId: 8453, build, quote: { spender: PERMIT2 } })).toBe(ROUTER_A)
    })

    it('approval yok, quote.spender router ise doner', () => {
        expect(approvalTargetFor({ chainId: 8453, build: { approval: null }, quote: { spender: ROUTER_A } })).toBe(
            ROUTER_A
        )
        expect(approvalTargetFor({ chainId: 56, build: {}, quote: { spender: ROUTER_B } })).toBe(ROUTER_B)
    })

    it('kucuk harfli router adresi kabul edilir, checksum li doner', () => {
        const quote = { spender: ROUTER_A.toLowerCase() }
        expect(approvalTargetFor({ chainId: 8453, build: null, quote })).toBe(ROUTER_A)
    })

    it('hedef Permit2 -> approval', () => {
        expectMismatch(
            () => approvalTargetFor({ chainId: 8453, build: { approval: { target: PERMIT2 } }, quote: { spender: ROUTER_A } }),
            'approval'
        )
        expectMismatch(
            () => approvalTargetFor({ chainId: 8453, build: null, quote: { spender: PERMIT2 } }),
            'approval'
        )
    })

    it('hedef rastgele adres -> approval', () => {
        expectMismatch(
            () => approvalTargetFor({ chainId: 8453, build: null, quote: { spender: OTHER_TOKEN } }),
            'approval'
        )
    })

    it('hedef baska agin router i -> approval', () => {
        expectMismatch(
            () => approvalTargetFor({ chainId: 8453, build: null, quote: { spender: ROUTER_B } }),
            'approval'
        )
    })

    it('hedef yok ya da gecersiz -> approval', () => {
        expectMismatch(() => approvalTargetFor({ chainId: 8453, build: {}, quote: {} }), 'approval')
        expectMismatch(
            () => approvalTargetFor({ chainId: 8453, build: null, quote: { spender: 'x' } }),
            'approval'
        )
    })

    it('desteklenmeyen ag -> chainId', () => {
        expectMismatch(
            () => approvalTargetFor({ chainId: 42220, build: null, quote: { spender: ROUTER_A } }),
            'chainId'
        )
    })
})

// ---- T5: secici tablosu, inspectLcxSwapTx, 64 KiB siniri, L8 ----

const HOP_ONE = { family: 2, pool: POOL, tokenIn: USDC, tokenOut: WETH, aux: 0n }

// `run`'in ikizi: ayni varsayilanlar, ama inspectLcxSwapTx'i cagirir.
function inspect(patch = {}) {
    const pick = (k, dflt) => (k in patch ? patch[k] : dflt)
    return inspectLcxSwapTx({
        chainId: pick('chainId', 8453),
        tx: pick('tx', makeTx()),
        expect: pick('expect', EXPECT),
        now: pick('now', NOW),
    })
}

// Gercek fikstur icin beklenti: teklifin kendi alanlari, alici ve zaman calldata'dan.
function fixtureArgs(build, quote) {
    const swap = build.data.swap
    const q = quote.data.quote
    const decoded = iface.decodeFunctionData('swapSplit', swap.data)
    return {
        chainId: swap.chainId,
        tx: swap,
        expect: {
            tokenIn: q.input.token,
            tokenOut: q.output.token,
            amountIn: BigInt(q.input.amount),
            minOut: BigInt(q.output.minimumAmount),
            recipient: decoded.recipient,
        },
        now: (Number(decoded.deadline) - 300) * 1000,
    }
}

describe('ENTRYPOINTS (L8, K16)', () => {
    it('anahtarlar: iki secici (ucuncu satir bilincli degisiklik olmali)', () => {
        expect(Object.keys(ENTRYPOINTS)).toEqual(['0xfc54261d', '0xa565fdcc'])
        expect(Object.keys(ENTRYPOINTS)).toEqual([SWAP_SPLIT_SELECTOR, MAKER_SWAP_SELECTOR])
    })

    it('tablo ve satirlar donduruldu', () => {
        expect(Object.isFrozen(ENTRYPOINTS)).toBe(true)
        for (const row of Object.values(ENTRYPOINTS)) expect(Object.isFrozen(row)).toBe(true)
    })

    it('her satirda enabled ve read fonksiyon', () => {
        for (const row of Object.values(ENTRYPOINTS)) {
            expect(typeof row.enabled).toBe('function')
            expect(typeof row.read).toBe('function')
        }
    })

    it('swapSplit satiri sekiz LCX agininin hepsinde acik', () => {
        const ids = Object.keys(LCX_ROUTERS).map(Number)
        expect(ids).toHaveLength(8)
        const row = ENTRYPOINTS[SWAP_SPLIT_SELECTOR]
        expect(row.fn).toBe('swapSplit')
        for (const id of ids) {
            expect(row.enabled(id)).toBe(true)
            expect(lcxEntrypointFor(SWAP_SPLIT_SELECTOR, id)).toBe(row)
        }
    })

    it('lcxEntrypointFor: sentetik tabloyla agda acik/kapali, olmayan secici, prototip anahtarlari', () => {
        const row = { fn: 'x', enabled: (c) => c === 1, read() {} }
        const table = { '0xaaaaaaaa': row }
        expect(lcxEntrypointFor('0xaaaaaaaa', 1, table)).toBe(row)
        expect(lcxEntrypointFor('0xaaaaaaaa', 8453, table)).toBeNull()
        expect(lcxEntrypointFor('0xbbbbbbbb', 1, table)).toBeNull()
        expect(lcxEntrypointFor('__proto__', 1, table)).toBeNull()
        expect(lcxEntrypointFor('toString', 1, table)).toBeNull()
        // Prototip zincirindeki satir bulunmaz: yalniz tablonun KENDI anahtarlari satirdir (row.enabled(1)
        // true oldugundan bu satiri yalniz kendi-anahtar kurali null yapar).
        expect(lcxEntrypointFor('0xcccccccc', 1, Object.create({ '0xcccccccc': row }))).toBeNull()
        // Satir yalniz enabled(chainId) === true iken acilir: truthy deger (1, -1, 'evet', {}, []) acmaz
        // (ornegin enabled: (c) => LISTE.indexOf(c) listede olmayan agda -1 doner).
        for (const truthy of [1, -1, 'evet', {}, []]) {
            const loose = { '0xdddddddd': { fn: 'x', enabled: () => truthy, read() {} } }
            expect(lcxEntrypointFor('0xdddddddd', 1, loose)).toBeNull()
        }
        const strict = { '0xdddddddd': { fn: 'x', enabled: () => true, read() {} } }
        expect(lcxEntrypointFor('0xdddddddd', 1, strict)).toBe(strict['0xdddddddd'])
        // Varsayilan tablo da ayni korumayi tasir.
        expect(lcxEntrypointFor('__proto__', 8453)).toBeNull()
        expect(lcxEntrypointFor('constructor', 8453)).toBeNull()
    })
})

describe('inspectLcxSwapTx', () => {
    it('sentetik tek bacak, tek sicrama', () => {
        expect(inspect()).toEqual({
            minAmountOut: MIN_OUT,
            fn: 'swapSplit',
            poolHops: 1,
            fallbackHops: 0,
        })
    })

    it('iki bacak (2 ve 3 sicrama) -> poolHops 5', () => {
        const legs = [
            { amountIn: AMOUNT_IN - 500n, hops: [HOP_ONE, HOP_ONE] },
            { amountIn: 500n, hops: [HOP_ONE, HOP_ONE, HOP_ONE] },
        ]
        const res = inspect({ tx: makeTx({ over: { legs } }) })
        expect(res).toEqual({ minAmountOut: MIN_OUT, fn: 'swapSplit', poolHops: 5, fallbackHops: 0 })
    })

    const cases = [
        ['build-base-eth-usdc', buildEthUsdc, quoteEthUsdc, 2],
        ['build-base-usdc-weth', buildUsdcWeth, quoteUsdcWeth, 1],
        ['stable-build-base-usdc-usdt', buildStable, quoteStable, 1],
    ]
    for (const [name, build, quote, hops] of cases) {
        it(`gercek fikstur ${name}: poolHops ${hops}`, () => {
            const res = inspect(fixtureArgs(build, quote))
            expect(res).toEqual({
                minAmountOut: BigInt(quote.data.quote.output.minimumAmount),
                fn: 'swapSplit',
                poolHops: hops,
                fallbackHops: 0,
            })
        })
    }

    it('verifyLcxSwapTx donusu degismedi: yalniz minAmountOut', () => {
        const res = run()
        expect(Object.keys(res)).toEqual(['minAmountOut'])
        expect(res).toEqual({ minAmountOut: MIN_OUT })
        const args = fixtureArgs(buildUsdcWeth, quoteUsdcWeth)
        expect(Object.keys(verifyLcxSwapTx(args))).toEqual(['minAmountOut'])
    })
})

describe('64 KiB (kural 3)', () => {
    // Kanonik tek bacakli swapSplit: 388 bayt sabit + sicrama basina 160 bayt (sicrama = 5 kelime).
    const BASE_BYTES = 388
    const HOP_BYTES = 160
    const maxHops = Math.floor((LCX_MAX_CALLDATA_BYTES - BASE_BYTES) / HOP_BYTES)
    const byteLen = (data) => (data.length - 2) / 2
    const bodyWithHops = (h) =>
        calldata({ legs: [{ amountIn: AMOUNT_IN, hops: Array.from({ length: h }, () => HOP_ONE) }] })
    // Bilinmeyen secici + sifir dolgu: boyut kurali secici kuralindan once calisir mi diye.
    const junk = (bytes) => '0xdeadbeef' + '00'.repeat(bytes - 4)

    it('sabit 65 536 bayt', () => {
        expect(LCX_MAX_CALLDATA_BYTES).toBe(65_536)
    })

    it('boyut formulu: 388 + 160 x sicrama (gercek fikstur 548 bayt = 1 sicrama)', () => {
        expect(byteLen(bodyWithHops(1))).toBe(BASE_BYTES + HOP_BYTES)
        expect(byteLen(buildUsdcWeth.data.swap.data)).toBe(BASE_BYTES + HOP_BYTES)
        expect(byteLen(bodyWithHops(maxHops))).toBe(BASE_BYTES + HOP_BYTES * maxHops)
    })

    it('maxHops sicrama (sinira sigan en buyuk kanonik govde) kabul edilir', () => {
        const data = bodyWithHops(maxHops)
        expect(byteLen(data)).toBeLessThanOrEqual(LCX_MAX_CALLDATA_BYTES)
        const res = inspect({ tx: makeTx({ data }) })
        expect(res).toEqual({
            minAmountOut: MIN_OUT,
            fn: 'swapSplit',
            poolHops: maxHops,
            fallbackHops: 0,
        })
    })

    it('maxHops + 1 sicrama: gecerli kanonik govde ama sinirin ustunde -> data', () => {
        const data = bodyWithHops(maxHops + 1)
        expect(byteLen(data)).toBeGreaterThan(LCX_MAX_CALLDATA_BYTES)
        // Boyut disinda her sey gecerli (eski guard bunu kabul ederdi): coz + kanonik yeniden kodla esit.
        const d = iface.decodeFunctionData('swapSplit', data)
        expect(iface.encodeFunctionData('swapSplit', d)).toBe(data)
        expect(d.legs[0].hops).toHaveLength(maxHops + 1)
        expectMismatch(() => inspect({ tx: makeTx({ data }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ data }) }), 'data')
    })

    it('gecerli secici + 70 000 bayt sifir dolgu -> data', () => {
        const data = SWAP_SPLIT_SELECTOR + '00'.repeat(70_000 - 4)
        expect(byteLen(data)).toBe(70_000)
        expectMismatch(() => inspect({ tx: makeTx({ data }) }), 'data')
    })

    it('sinirda: tam LCX_MAX_CALLDATA_BYTES bayt boyut kuralini gecer (secici reddeder)', () => {
        expect(byteLen(junk(LCX_MAX_CALLDATA_BYTES))).toBe(LCX_MAX_CALLDATA_BYTES)
        expectMismatch(() => inspect({ tx: makeTx({ data: junk(LCX_MAX_CALLDATA_BYTES) }) }), 'selector')
    })

    it('sinirin bir bayt ustu -> data (boyut secici kuralindan once)', () => {
        expectMismatch(() => inspect({ tx: makeTx({ data: junk(LCX_MAX_CALLDATA_BYTES + 1) }) }), 'data')
    })

    it('tek haneli hex: sinirin yarim bayt ustu -> data, yarim bayt alti -> secici', () => {
        expectMismatch(() => inspect({ tx: makeTx({ data: junk(LCX_MAX_CALLDATA_BYTES) + '0' }) }), 'data')
        expectMismatch(
            () => inspect({ tx: makeTx({ data: junk(LCX_MAX_CALLDATA_BYTES).slice(0, -1) }) }),
            'selector'
        )
    })
})

describe('L8: swapSplitWithFee ve tablo disi seciciler', () => {
    // LCX'in kendi ABI dosyasindaki (abi/liberty-entrypoints.abi.json) swapSplitWithFee girdisi, bagimsiz kopya:
    // `.superpowers/` git disi oldugundan commit'li test dosyayi okuyamaz.
    const SWAP_SPLIT_WITH_FEE_ENTRY = JSON.parse(
        '{"type":"function","name":"swapSplitWithFee","constant":false,"stateMutability":"payable","payable":true,' +
            '"inputs":[{"type":"tuple","name":"a","components":[{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"},' +
            '{"type":"uint256","name":"totalIn"},{"type":"uint256","name":"minAmountOut"},{"type":"address","name":"recipient"},' +
            '{"type":"uint256","name":"deadline"},{"type":"address","name":"integrator"}]},' +
            '{"type":"tuple[]","name":"legs","components":[{"type":"uint256","name":"amountIn"},' +
            '{"type":"tuple[]","name":"hops","components":[{"type":"uint8","name":"family"},{"type":"address","name":"pool"},' +
            '{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"},{"type":"uint256","name":"aux"}]}]}],' +
            '"outputs":[{"type":"uint256","name":"userAmountOut"}]}'
    )
    const feeIface = new Interface([SWAP_SPLIT_WITH_FEE_ENTRY])

    function feeCalldata() {
        const a = [USDC, WETH, AMOUNT_IN, MIN_OUT, RECIPIENT, BigInt(NOW_SEC + 300), OTHER_TOKEN]
        const legs = [{ amountIn: AMOUNT_IN, hops: [HOP_ONE] }]
        return feeIface.encodeFunctionData('swapSplitWithFee', [a, legs])
    }

    it('LCX ABI sinden secici 0x5e98574a ve tabloda yok', () => {
        expect(feeIface.getFunction('swapSplitWithFee').selector).toBe('0x5e98574a')
        expect(Object.keys(ENTRYPOINTS)).not.toContain('0x5e98574a')
        expect(lcxEntrypointFor('0x5e98574a', 8453)).toBeNull()
    })

    it('gercek swapSplitWithFee govdesi (to = router) her agda -> selector', () => {
        const data = feeCalldata()
        expect(data.slice(0, 10)).toBe('0x5e98574a')
        for (const [id, router] of Object.entries(LCX_ROUTERS)) {
            expectMismatch(() => inspect({ chainId: Number(id), tx: makeTx({ to: router, data }) }), 'selector')
        }
        expectMismatch(() => run({ tx: makeTx({ data }) }), 'selector')
    })

    it('0xfd0f402c, 0x6ae1838b ve 0xdeadbeef + govde -> selector', () => {
        for (const sel of ['0xfd0f402c', '0x6ae1838b', '0xdeadbeef']) {
            const data = sel + '00'.repeat(32 * 8)
            expectMismatch(() => inspect({ tx: makeTx({ data }) }), 'selector')
        }
    })
})

// ---- T5 inceleme turu 1 ----

describe('chainId aramasi yalniz LCX_ROUTERS in kendi anahtarlariyla', () => {
    it('prototip adlari chainId olarak -> chainId (to / approval degil)', () => {
        for (const chainId of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
            // Varsayilan tx gecerli bir swapSplit, to = ROUTER_A: yalniz chainId aramasi hatali olabilir.
            expectMismatch(() => inspect({ chainId }), 'chainId')
            expectMismatch(() => run({ chainId }), 'chainId')
            expectMismatch(
                () => approvalTargetFor({ chainId, build: null, quote: { spender: ROUTER_A } }),
                'chainId'
            )
        }
    })
})

describe('bos sicrama dizili bacak (router BadRoute ile geri doner)', () => {
    // Router her bacak icin `_assertRouteChains` calistirir ve `nh == 0` ise BadRoute ile geri doner
    // (LibertyRouterCore, Base ve Celo kaynaklarinda ayni). Kesin geri donecek govde imzalanmaz.
    it('tek bacak, sicramasiz -> data', () => {
        const legs = [{ amountIn: AMOUNT_IN, hops: [] }]
        expectMismatch(() => inspect({ tx: makeTx({ over: { legs } }) }), 'data')
        expectMismatch(() => run({ tx: makeTx({ over: { legs } }) }), 'data')
    })

    it('govde kanonik, toplam dogru, bir bacak sicramasiz -> data', () => {
        const legs = [
            { amountIn: AMOUNT_IN, hops: [HOP_ONE] },
            { amountIn: 0n, hops: [] },
        ]
        const data = calldata({ legs })
        // Test anlamli olsun: govde cozuluyor, kanonik ve bacak toplami totalIn; yalniz bos bacak reddedilir.
        const d = iface.decodeFunctionData('swapSplit', data)
        expect(iface.encodeFunctionData('swapSplit', d)).toBe(data)
        expect(d.legs.reduce((sum, leg) => sum + leg.amountIn, 0n)).toBe(AMOUNT_IN)
        expectMismatch(() => inspect({ tx: makeTx({ data }) }), 'data')
    })

    it('sifir tutarli ama sicramali bacak bu kuralla reddedilmez', () => {
        const legs = [
            { amountIn: AMOUNT_IN, hops: [HOP_ONE] },
            { amountIn: 0n, hops: [HOP_ONE] },
        ]
        const res = inspect({ tx: makeTx({ over: { legs } }) })
        expect(res).toEqual({ minAmountOut: MIN_OUT, fn: 'swapSplit', poolHops: 2, fallbackHops: 0 })
    })
})

describe('okuma butcesi: ayni baytlara isaret eden ofsetler', () => {
    const w = (v) => BigInt(v).toString(16).padStart(64, '0')
    const aw = (a) => a.toLowerCase().slice(2).padStart(64, '0')
    const byteLen = (data) => (data.length - 2) / 2
    const HOP_WORDS = w(2n) + aw(POOL) + aw(USDC) + aw(WETH) + w(0n)

    // n bacak ofsetinin hepsi AYNI bacaga (h sicramali, amountIn 1) isaret eder; totalIn = n, yani
    // bacak toplami dogru: ret yalniz kanonik olmayan yerlesimden gelir.
    function aliased(n, h) {
        const head =
            aw(USDC) + aw(WETH) + w(n) + w(MIN_OUT) + aw(RECIPIENT) + w(NOW_SEC + 300) + w(7 * 32)
        const leg = w(1n) + w(64n) + w(h) + HOP_WORDS.repeat(h)
        return SWAP_SPLIT_SELECTOR + head + w(n) + w(32 * n).repeat(n) + leg
    }
    const args = (n, h) => ({
        tx: makeTx({ data: aliased(n, h) }),
        expect: { ...EXPECT, amountIn: BigInt(n) },
    })
    // Taze Interface, ethers varsayilan okuma butcesiyle: kucuk takma adli govdeyi cozebilmeli.
    const freshDecodeCount = (data) => new Interface([SWAP_SPLIT_ABI]).decodeFunctionData('swapSplit', data).legs.length

    it('4 964 bayt (N 64, H 16): ethers cozer, guard data ile reddeder', () => {
        const data = aliased(64, 16)
        expect(byteLen(data)).toBe(4_964)
        expect(freshDecodeCount(data)).toBe(64)
        expectMismatch(() => inspect(args(64, 16)), 'data')
    })

    it('sinirdaki takma adli govde (N 1018, H 203, 65 412 bayt) -> data, 2 sn icinde', () => {
        const data = aliased(1018, 203)
        expect(byteLen(data)).toBeLessThanOrEqual(LCX_MAX_CALLDATA_BYTES)
        expect(byteLen(data)).toBeGreaterThan(LCX_MAX_CALLDATA_BYTES - 1_000)
        const t0 = performance.now()
        expectMismatch(() => inspect(args(1018, 203)), 'data')
        // Okuma butcesi olmadan bu govde ~74 sn ve ~3 GB harcar (ethers 1024x izin verir).
        expect(performance.now() - t0).toBeLessThan(2_000)
    })

    it('butce geri alinir: ret, bozuk govde ve kabul sonrasi taze Interface takma adli govdeyi cozer', () => {
        const alias2 = aliased(2, 1)
        expect(byteLen(alias2)).toBe(580)
        // Iki takma adli govde: 2 bacakli (okuma orani ~1,4) ve 64 bacakli (~34): butce 1'de ya da
        // 1'e yakin bir degerde kalirsa ikisi de ya da en az biri cozulemez.
        const alias64 = aliased(64, 16)
        const restored = () => {
            expect(freshDecodeCount(alias2)).toBe(2)
            expect(freshDecodeCount(alias64)).toBe(64)
        }
        restored()

        expectMismatch(() => inspect(args(2, 1)), 'data') // butce asildi (ret)
        restored()

        // Cozum baska bir hatayla patlar (kesik govde): butce yine geri alinir.
        expectMismatch(() => inspect({ tx: makeTx({ data: calldata().slice(0, -64) }) }), 'data')
        restored()

        expect(inspect().poolHops).toBe(1) // kabul
        restored()
    })
})

// ---- T14: makerSwap satiri (K16, K33, K39.1; spec 4.1) ----------------------------------------------------------------------------
// Gercek LCX build'leri: Arbitrum (42161), 2026-12-01 kayitli cevaplarindan kesilmis fikstur (LCX'e yeni istek yok): bes makerSwap govdesi
// (15.492 - 17.924 bayt) ve ayni teklifin swapSplit kardesi (8.420 bayt). Beklenti her yerde teklifin kendi alanlari; zaman: calldata'daki
// deadline'dan 299 sn once (guard `now < deadline <= now + 3600` ister). Kurcalama govdeleri BAGIMSIZ ABI ile kodlanir (modulun ABI'si
// yanlis olursa secici ya da cozum duser). K7: `m.target`, `m.spender`, `m.data` ve sicrama icerikleri INCELENMEZ.

const MAKER_FIXTURE_TEXT = readFileSync(new URL('./fixtures/maker-builds-arbitrum.json', import.meta.url), 'utf8')
const MAKER_FIXTURE = JSON.parse(MAKER_FIXTURE_TEXT)
const MAKER_CHAIN = 42161

// Bagimsiz ABI: kaynak ve gomme kurali T5'tekiyle ayni (anla/abi/liberty-entrypoints.abi.json'dan swapSplit, makerSwap ve
// swapSplitWithFee girdileri; `.superpowers/` git disi oldugundan commit'li test dosyayi okuyamaz). Hicbir girdi dusurulmez (2.738 karakter).
const LCX_ABI_JSON =
    '[{"type":"function","name":"swapSplit","constant":false,"stateMutability":"payable","payable":true,"inputs":[{"type":"address","name":"tokenIn"}' +
    ',{"type":"address","name":"tokenOut"},{"type":"uint256","name":"totalIn"},{"type":"uint256","name":"minAmountOut"}' +
    ',{"type":"address","name":"recipient"},{"type":"uint256","name":"deadline"}' +
    ',{"type":"tuple[]","name":"legs","components":[{"type":"uint256","name":"amountIn"}' +
    ',{"type":"tuple[]","name":"hops","components":[{"type":"uint8","name":"family"},{"type":"address","name":"pool"}' +
    ',{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"}' +
    ',{"type":"uint256","name":"aux"}]}]}],"outputs":[{"type":"uint256","name":"amountOut"}]}' +
    ',{"type":"function","name":"makerSwap","constant":false,"stateMutability":"payable","payable":true,"inputs":[{"type":"tuple","name":"a","components":[{"type":"address","name":"tokenIn"}' +
    ',{"type":"address","name":"tokenOut"},{"type":"uint256","name":"amountIn"},{"type":"uint256","name":"minAmountOut"}' +
    ',{"type":"address","name":"recipient"},{"type":"uint256","name":"deadline"}]}' +
    ',{"type":"tuple[]","name":"poolLegs","components":[{"type":"uint256","name":"amountIn"}' +
    ',{"type":"tuple[]","name":"hops","components":[{"type":"uint8","name":"family"},{"type":"address","name":"pool"}' +
    ',{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"},{"type":"uint256","name":"aux"}]}]}' +
    ',{"type":"tuple","name":"m","components":[{"type":"address","name":"target"},{"type":"address","name":"spender"}' +
    ',{"type":"uint256","name":"amountIn"},{"type":"uint256","name":"minOut"},{"type":"bytes","name":"data"}]}' +
    ',{"type":"tuple[]","name":"fallbackLegs","components":[{"type":"uint256","name":"amountIn"}' +
    ',{"type":"tuple[]","name":"hops","components":[{"type":"uint8","name":"family"},{"type":"address","name":"pool"}' +
    ',{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"}' +
    ',{"type":"uint256","name":"aux"}]}]}],"outputs":[{"type":"uint256","name":"amountOut"}]}' +
    ',{"type":"function","name":"swapSplitWithFee","constant":false,"stateMutability":"payable","payable":true,"inputs":[{"type":"tuple","name":"a","components":[{"type":"address","name":"tokenIn"}' +
    ',{"type":"address","name":"tokenOut"},{"type":"uint256","name":"totalIn"},{"type":"uint256","name":"minAmountOut"}' +
    ',{"type":"address","name":"recipient"},{"type":"uint256","name":"deadline"},{"type":"address","name":"integrator"}]}' +
    ',{"type":"tuple[]","name":"legs","components":[{"type":"uint256","name":"amountIn"}' +
    ',{"type":"tuple[]","name":"hops","components":[{"type":"uint8","name":"family"},{"type":"address","name":"pool"}' +
    ',{"type":"address","name":"tokenIn"},{"type":"address","name":"tokenOut"}' +
    ',{"type":"uint256","name":"aux"}]}]}],"outputs":[{"type":"uint256","name":"userAmountOut"}]}]'
const lcxIface = new Interface(JSON.parse(LCX_ABI_JSON))

// [id, fn, havuz sicramalari P, yedek sicramalari F]: rebuild-0/1/2 AYNI teklifin uc build'idir (maker, swapSplit kardesi, maker).
const REAL_BUILDS = [
    ['usdc-weth', 'makerSwap', 27, 27],
    ['usdc-wbtc', 'makerSwap', 30, 28],
    ['usdt-weth', 'makerSwap', 21, 21],
    ['rebuild-0', 'makerSwap', 21, 21],
    ['rebuild-1', 'swapSplit', 35, 0],
    ['rebuild-2', 'makerSwap', 24, 24],
]

const fxBuild = (id) => MAKER_FIXTURE.builds.find((b) => b.id === id)
const fxExpect = (b) => ({
    tokenIn: b.quote.input.token,
    tokenOut: b.quote.output.token,
    amountIn: BigInt(b.quote.input.amount),
    minOut: BigInt(b.quote.output.minimumAmount),
    recipient: MAKER_FIXTURE.recipient,
})
const fxNow = (b) => (Number(b.build.deadline) - 299) * 1000
const fxTx = (id, data = fxBuild(id).build.swap.data, over = {}) => ({ to: fxBuild(id).build.swap.to, data, value: '0', ...over })
// `guard` inspectLcxSwapTx ya da verifyLcxSwapTx; govde disinda her sey gecerli (alici, token, tutar, en az cikti, zaman, deger).
const fxCall = (guard, id, data, over = {}) => {
    const b = fxBuild(id)
    return guard({ chainId: MAKER_CHAIN, tx: fxTx(id, data), expect: fxExpect(b), now: fxNow(b), ...over })
}
const fxInspect = (id, data, over) => fxCall(inspectLcxSwapTx, id, data, over)
const fxVerify = (id, data, over) => fxCall(verifyLcxSwapTx, id, data, over)
const fxBytes = (data) => (data.length - 2) / 2

// Gercek makerSwap govdesinin duz kopyasi (ethers Result salt okunurdur); degisiklik `mut` ile, kodlama bagimsiz ABI ile.
function makerParts(id = 'usdc-weth') {
    const d = lcxIface.decodeFunctionData('makerSwap', fxBuild(id).build.swap.data)
    const leg = (l) => ({
        amountIn: l.amountIn,
        hops: l.hops.map((h) => ({ family: h.family, pool: h.pool, tokenIn: h.tokenIn, tokenOut: h.tokenOut, aux: h.aux })),
    })
    return {
        a: { tokenIn: d.a.tokenIn, tokenOut: d.a.tokenOut, amountIn: d.a.amountIn, minAmountOut: d.a.minAmountOut, recipient: d.a.recipient, deadline: d.a.deadline },
        poolLegs: d.poolLegs.map(leg),
        m: { target: d.m.target, spender: d.m.spender, amountIn: d.m.amountIn, minOut: d.m.minOut, data: d.m.data },
        fallbackLegs: d.fallbackLegs.map(leg),
    }
}
const makerData = (p) => lcxIface.encodeFunctionData('makerSwap', [p.a, p.poolLegs, p.m, p.fallbackLegs])
const tampered = (mut, id = 'usdc-weth') => {
    const p = makerParts(id)
    mut(p)
    return makerData(p)
}
// Tutar toplami: bu kural kurcalanmis govdenin kanonik ve toplamlarinin tuttugunu kanitlamak icin (ret nedeni yalniz denenen kural olsun).
const legSum = (legs) => legs.reduce((sum, leg) => sum + leg.amountIn, 0n)
function expectCanonicalAndSumsHold(data) {
    const d = lcxIface.decodeFunctionData('makerSwap', data)
    expect(lcxIface.encodeFunctionData('makerSwap', d)).toBe(data)
    expect(legSum(d.poolLegs) + d.m.amountIn).toBe(d.a.amountIn)
    expect(legSum(d.fallbackLegs)).toBe(d.m.amountIn)
}

describe('makerSwap: sabitler, ABI ve fikstur (T14)', () => {
    it('fikstur temiz: _origin var; anahtar, Bearer ve prob adresi (0x li ve 0x siz) yok; 6/6 build.minAmountOut = teklif en azi, swap.gas null, swap.to = spender', () => {
        expect(typeof MAKER_FIXTURE._origin).toBe('string')
        expect(MAKER_FIXTURE._origin.length).toBeGreaterThan(0)
        const low = MAKER_FIXTURE_TEXT.toLowerCase()
        const probe = '0d0707963952f2fba59dd06f2b425ace40b492fe'
        expect(low).not.toContain('lbk_')
        expect(low).not.toContain('bearer')
        expect(low).not.toContain('0x' + probe)
        expect(low).not.toContain(probe)
        expect(MAKER_FIXTURE.builds.map((b) => b.id)).toEqual(REAL_BUILDS.map(([id]) => id))
        for (const b of MAKER_FIXTURE.builds) {
            expect(b.build.minAmountOut, b.id).toBe(b.quote.output.minimumAmount)
            expect(b.build.swap.gas, b.id).toBeNull()
            expect(b.build.swap.to, b.id).toBe(b.quote.spender)
        }
    })

    it('LCX_MAKER_CHAIN_IDS: Arbitrum icinde, Optimism disinda, her kimlik LCX_ROUTERS ta, donmus', () => {
        expect(Object.isFrozen(LCX_MAKER_CHAIN_IDS)).toBe(true)
        expect(LCX_MAKER_CHAIN_IDS.includes(42161)).toBe(true)
        expect(LCX_MAKER_CHAIN_IDS.includes(10)).toBe(false)
        for (const id of LCX_MAKER_CHAIN_IDS) expect(Object.keys(LCX_ROUTERS).map(Number), String(id)).toContain(id)
    })

    it('bagimsiz ABI: 2.738 karakter, uc girdi; seciciler 0xa565fdcc, 0x5e98574a, 0xfc54261d modulun sabitleriyle ayni', () => {
        expect(LCX_ABI_JSON).toHaveLength(2738)
        expect(JSON.parse(LCX_ABI_JSON).map((e) => e.name)).toEqual(['swapSplit', 'makerSwap', 'swapSplitWithFee'])
        expect(lcxIface.getFunction('makerSwap').selector).toBe('0xa565fdcc')
        expect(lcxIface.getFunction('swapSplitWithFee').selector).toBe('0x5e98574a')
        expect(lcxIface.getFunction('swapSplit').selector).toBe('0xfc54261d')
        expect(MAKER_SWAP_SELECTOR).toBe('0xa565fdcc')
        expect(SWAP_SPLIT_SELECTOR).toBe('0xfc54261d')
    })

    it.each(REAL_BUILDS)('%s: bagimsiz ABI ile coz + yeniden kodla bayt bayt esit (%s)', (id, fn) => {
        const data = fxBuild(id).build.swap.data
        expect(data.slice(0, 10)).toBe(lcxIface.getFunction(fn).selector)
        const d = lcxIface.decodeFunctionData(fn, data)
        expect(lcxIface.encodeFunctionData(fn, d)).toBe(data)
    })

    it('makerSwap satiri enabled(42161) true, enabled(10) false; dize kimlik satiri acmaz', () => {
        const row = ENTRYPOINTS[MAKER_SWAP_SELECTOR]
        expect(row.fn).toBe('makerSwap')
        expect(row.enabled(42161)).toBe(true)
        expect(row.enabled(10)).toBe(false)
        expect(row.enabled('42161')).toBe(false)
    })
})

describe('makerSwap: gercek build fiksturleri (koruma her govdeyi decodeOnce icinde 1x okuma butcesiyle cozer)', () => {
    it.each(REAL_BUILDS)('okuma butcesi 1x: %s (%s, havuz %i, yedek %i sicrama) data ile reddedilmez, kabul edilir', (id, fn, poolHops, fallbackHops) => {
        const b = fxBuild(id)
        const data = b.build.swap.data
        // Boyutlar: bes makerSwap govdesi 15.492 - 17.924 bayt, swapSplit kardesi 8.420 bayt (64 KiB sinirinin cok altinda).
        if (fn === 'makerSwap') {
            expect(fxBytes(data)).toBeGreaterThanOrEqual(15_492)
            expect(fxBytes(data)).toBeLessThanOrEqual(17_924)
        } else {
            expect(fxBytes(data)).toBe(8_420)
        }
        const res = fxInspect(id)
        expect(res).toEqual({ minAmountOut: BigInt(b.quote.output.minimumAmount), fn, poolHops, fallbackHops })
        expect(fxVerify(id)).toEqual({ minAmountOut: BigInt(b.quote.output.minimumAmount) })
    })
})

describe('makerSwap: kurcalama matrisi (taban usdc-weth, her govde bagimsiz ABI ile kodlanir)', () => {
    const b = fxBuild('usdc-weth')
    const nowSec = fxNow(b) / 1000
    const MIN = BigInt(b.quote.output.minimumAmount)

    // [ad, degisiklik, raporlanan alan]
    const ROWS = [
        ['tokenIn farkli', (p) => { p.a.tokenIn = OTHER_TOKEN }, 'tokenIn'],
        ['tokenOut farkli', (p) => { p.a.tokenOut = OTHER_TOKEN }, 'tokenOut'],
        ['recipient farkli', (p) => { p.a.recipient = OTHER_RECIPIENT }, 'recipient'],
        ['yalniz a.amountIn + 1 (bacak toplamlari tutmaz)', (p) => { p.a.amountIn += 1n }, 'poolLegs'],
        ['a.amountIn ve poolLegs[0] birlikte + 1 (toplamlar tutar, beklenen tutar degil)', (p) => { p.a.amountIn += 1n; p.poolLegs[0].amountIn += 1n }, 'amountIn'],
        ['minAmountOut = beklenen - 1', (p) => { p.a.minAmountOut = MIN - 1n }, 'minOut'],
        ['deadline = now', (p) => { p.a.deadline = BigInt(nowSec) }, 'deadline'],
        ['deadline = now + 3601', (p) => { p.a.deadline = BigInt(nowSec + 3601) }, 'deadline'],
        ['poolLegs[0].amountIn - 1 (tutar, bacak sayisi ayni)', (p) => { p.poolLegs[0].amountIn -= 1n }, 'poolLegs'],
        ['fallbackLegs[0].amountIn + 1 (tutar, bacak sayisi ayni)', (p) => { p.fallbackLegs[0].amountIn += 1n }, 'fallbackLegs'],
        ['m.amountIn = a.amountIn + 1', (p) => { p.m.amountIn = p.a.amountIn + 1n }, 'poolLegs'],
        ['m.amountIn = 0 + dolu yedek, havuz bacaklari DEGISMEDEN', (p) => { p.m.amountIn = 0n }, 'poolLegs'],
        ['m.amountIn = 0 + dolu yedek + havuz bacagi m.amountIn kadar yukseltilmis', (p) => { p.poolLegs[0].amountIn += p.m.amountIn; p.m.amountIn = 0n }, 'fallbackLegs'],
    ]
    it.each(ROWS.map(([ad, mut, field]) => [ad, field, mut]))('%s -> %s', (_ad, field, mut) => {
        const data = tampered(mut)
        expectMismatch(() => fxInspect('usdc-weth', data), field)
        expectMismatch(() => fxVerify('usdc-weth', data), field)
    })

    it('taban sayilari: m.amountIn 500_000_000_000n, a.amountIn 1_000_000_000_000n, en az cikti teklifinkiyle ayni', () => {
        const p = makerParts()
        expect(p.m.amountIn).toBe(500_000_000_000n)
        expect(p.a.amountIn).toBe(1_000_000_000_000n)
        expect(p.a.minAmountOut).toBe(MIN)
        expect(legSum(p.poolLegs) + p.m.amountIn).toBe(p.a.amountIn)
        expect(legSum(p.fallbackLegs)).toBe(p.m.amountIn)
    })

    it('m.amountIn = 0 + bos yedek LISTESI + havuz bacagi yukseltilmis: KABUL (11.684 bayt; bos liste sicramasiz bacak degildir)', () => {
        const data = tampered((p) => { p.poolLegs[0].amountIn += p.m.amountIn; p.m.amountIn = 0n; p.fallbackLegs = [] })
        expect(fxBytes(data)).toBe(11_684)
        expectCanonicalAndSumsHold(data)
        expect(fxInspect('usdc-weth', data)).toEqual({ minAmountOut: MIN, fn: 'makerSwap', poolHops: 27, fallbackHops: 0 })
        expect(fxVerify('usdc-weth', data)).toEqual({ minAmountOut: MIN })
    })

    // K7: maker modulunun hedefi, harcayicisi, bayt dizisi ve sicrama icerikleri incelenmez; bir izin listesi eklemek bu testi kirar.
    it.each([
        ['m.target', (p) => { p.m.target = OTHER_TOKEN }],
        ['m.spender', (p) => { p.m.spender = OTHER_TOKEN }],
        ['m.data', (p) => { p.m.data = '0xdeadbeef' }],
        ['poolLegs[0].hops[0].pool', (p) => { p.poolLegs[0].hops[0].pool = OTHER_TOKEN }],
        ['poolLegs[0].hops[0].aux', (p) => { p.poolLegs[0].hops[0].aux += 1n }],
        ['fallbackLegs[0].hops[0].pool', (p) => { p.fallbackLegs[0].hops[0].pool = OTHER_TOKEN }],
        ['fallbackLegs[0].hops[0].aux', (p) => { p.fallbackLegs[0].hops[0].aux += 1n }],
    ])('K7: %s degismis -> KABUL (icerik incelenmez)', (_ad, mut) => {
        const data = tampered(mut)
        expect(data).not.toBe(fxBuild('usdc-weth').build.swap.data)
        expect(fxInspect('usdc-weth', data)).toEqual({ minAmountOut: MIN, fn: 'makerSwap', poolHops: 27, fallbackHops: 27 })
    })

    it('ERC-20 girdide value 1 -> value; baska agin router i -> to', () => {
        expectMismatch(() => fxInspect('usdc-weth', undefined, { tx: fxTx('usdc-weth', undefined, { value: '1' }) }), 'value')
        expectMismatch(() => fxInspect('usdc-weth', undefined, { tx: fxTx('usdc-weth', undefined, { to: ROUTER_B }) }), 'to')
        expectMismatch(() => fxVerify('usdc-weth', undefined, { tx: fxTx('usdc-weth', undefined, { to: ROUTER_B }) }), 'to')
    })

    it('sona 00, kesik veri, yalniz secici -> data', () => {
        const data = fxBuild('usdc-weth').build.swap.data
        expectMismatch(() => fxInspect('usdc-weth', data + '00'), 'data')
        expectMismatch(() => fxInspect('usdc-weth', data.slice(0, -64)), 'data')
        expectMismatch(() => fxInspect('usdc-weth', MAKER_SWAP_SELECTOR), 'data')
        expectMismatch(() => fxVerify('usdc-weth', data + '00'), 'data')
    })

    it('maker govdesine swapSplit seciciyi ve swapSplit govdesine makerSwap seciciyi takmak -> data', () => {
        const maker = fxBuild('usdc-weth').build.swap.data
        const split = fxBuild('rebuild-1').build.swap.data
        expectMismatch(() => fxInspect('usdc-weth', SWAP_SPLIT_SELECTOR + maker.slice(10)), 'data')
        expectMismatch(() => fxInspect('rebuild-1', MAKER_SWAP_SELECTOR + split.slice(10)), 'data')
    })

    it('0xdeadbeef ve gercek swapSplitWithFee govdesi -> selector', () => {
        const maker = fxBuild('usdc-weth').build.swap.data
        expectMismatch(() => fxInspect('usdc-weth', '0xdeadbeef' + maker.slice(10)), 'selector')
        const a = [USDC, WETH, AMOUNT_IN, MIN_OUT, RECIPIENT, BigInt(NOW_SEC + 300), OTHER_TOKEN]
        const fee = lcxIface.encodeFunctionData('swapSplitWithFee', [a, [{ amountIn: AMOUNT_IN, hops: [HOP_ONE] }]])
        expect(fee.slice(0, 10)).toBe('0x5e98574a')
        expectMismatch(() => fxInspect('usdc-weth', fee), 'selector')
    })

    it('buyuk harfli calldata kabul edilir', () => {
        const upper = '0x' + fxBuild('usdc-weth').build.swap.data.slice(2).toUpperCase()
        expect(fxInspect('usdc-weth', upper)).toMatchObject({ fn: 'makerSwap', poolHops: 27, fallbackHops: 27 })
    })

    it('70_000 bayt (makerSwap seciciyle sifir dolgu) -> data', () => {
        const data = MAKER_SWAP_SELECTOR + '00'.repeat(70_000 - 4)
        expect(fxBytes(data)).toBe(70_000)
        expectMismatch(() => fxInspect('usdc-weth', data), 'data')
    })
})

describe('makerSwap: sicramasiz bacak (router BadRoute ile geri doner)', () => {
    // Router sicramasiz bacagi CALISTIRDIGI anda geri cevirir: cekirdek swapSplit bacaklari kosmadan once her bacakta
    // _assertRouteChains calistirir (nh == 0 -> BadRoute); maker modulu havuz bacaklarini havuz payi varken, yedek bacaklari maker
    // sicramasi basarisiz olunca ayni swapSplit'e verir. Maker dolarsa yedek bacak hic kosmaz ama neyi dolduracagi imzadan once
    // bilinemez: imzadan once ret kapali-basarisiz okumadir (K39.1). Kuralsiz satir o bacagi sicrama sayisina katmaz ve gonderim
    // yedegini kucultur. Bos yedek LISTESI sicramasiz bacak degildir. Her govde kanonik ve iki toplam tutar: reddeden yalniz bu kural.
    const EMPTY_LEG = () => ({ amountIn: 0n, hops: [] })

    it.each([
        ['(s1) poolLegs sonuna sicramasiz bacak', (p) => { p.poolLegs.push(EMPTY_LEG()) }, 18_052],
        ['(s2) fallbackLegs sonuna sicramasiz bacak', (p) => { p.fallbackLegs.push(EMPTY_LEG()) }, 18_052],
        ['(s3) poolLegs[0].hops = [] (tutar ayni)', (p) => { p.poolLegs[0].hops = [] }, 17_764],
        ['(s4) fallbackLegs[0].hops = [] (tutar ayni)', (p) => { p.fallbackLegs[0].hops = [] }, 17_764],
        ['(s5) m.amountIn = 0, yedek listesi [sicramasiz bacak], havuz bacagi yukseltilmis (bos liste DEGIL)', (p) => {
            p.poolLegs[0].amountIn += p.m.amountIn
            p.m.amountIn = 0n
            p.fallbackLegs = [EMPTY_LEG()]
        }, 11_812],
    ])('%s -> data', (_ad, mut, bytes) => {
        const data = tampered(mut)
        expect(fxBytes(data)).toBe(bytes)
        expectCanonicalAndSumsHold(data)
        expectMismatch(() => fxInspect('usdc-weth', data), 'data')
        expectMismatch(() => fxVerify('usdc-weth', data), 'data')
    })

    // (s6) Satirin kurali toplamlardan ve first.* kurallarindan ONCE kosar: ayni govdede baska bir bozukluk da olsa rapor 'data'.
    it('(s6) sira: (s1) govdesi + a.amountIn + 1 -> data (poolLegs DEGIL); (s2) govdesi + alici farkli -> data (recipient DEGIL)', () => {
        const s1 = tampered((p) => { p.poolLegs.push(EMPTY_LEG()); p.a.amountIn += 1n })
        expectMismatch(() => fxInspect('usdc-weth', s1), 'data')
        expectMismatch(() => fxVerify('usdc-weth', s1), 'data')
        const s2 = tampered((p) => { p.fallbackLegs.push(EMPTY_LEG()); p.a.recipient = OTHER_RECIPIENT })
        expectMismatch(() => fxInspect('usdc-weth', s2), 'data')
        expectMismatch(() => fxVerify('usdc-weth', s2), 'data')
    })

    // (s7) Kural tutara degil sicrama sayisina bakar: sifir tutarli ama sicramali bacak reddedilmez, sicrama sayisina katilir.
    it('(s7) sifir tutarli ama sicramali bacak KABUL: havuza eklenirse (28, 27), yedege eklenirse (27, 28); 18.212 bayt', () => {
        const hop = makerParts().poolLegs[0].hops[0]
        const toPool = tampered((p) => { p.poolLegs.push({ amountIn: 0n, hops: [hop] }) })
        const toFallback = tampered((p) => { p.fallbackLegs.push({ amountIn: 0n, hops: [hop] }) })
        for (const data of [toPool, toFallback]) {
            expect(fxBytes(data)).toBe(18_212)
            expectCanonicalAndSumsHold(data)
        }
        expect(fxInspect('usdc-weth', toPool)).toMatchObject({ fn: 'makerSwap', poolHops: 28, fallbackHops: 27 })
        expect(fxInspect('usdc-weth', toFallback)).toMatchObject({ fn: 'makerSwap', poolHops: 27, fallbackHops: 28 })
    })
})

describe('makerSwap: ag anahtari (K16, K33)', () => {
    it('42161 (listede) gercek maker govdesi KABUL; Optimism (10, listede yok, router adresi ayni) -> selector; swapSplit kardesi ayni agda KABUL', () => {
        expect(LCX_ROUTERS[10]).toBe(LCX_ROUTERS[42161])
        expect(fxInspect('usdc-weth')).toMatchObject({ fn: 'makerSwap', poolHops: 27, fallbackHops: 27 })
        expectMismatch(() => fxInspect('usdc-weth', undefined, { chainId: 10 }), 'selector')
        expectMismatch(() => fxVerify('usdc-weth', undefined, { chainId: 10 }), 'selector')
        expect(fxInspect('rebuild-1', undefined, { chainId: 10 })).toMatchObject({ fn: 'swapSplit', poolHops: 35, fallbackHops: 0 })
        // Iki sonuc birlikte inspectLcxSwapTx icindeki lcxEntrypointFor(secici, chainId) cagrisinin chainId argumanini sabitler.
    })

    it('liste yedi agi acar: her maker agi kendi router i ile kabul; listede olmayan tek LCX agi (Optimism) selector', () => {
        const ids = Object.keys(LCX_ROUTERS).map(Number)
        expect(ids.filter((id) => !LCX_MAKER_CHAIN_IDS.includes(id))).toEqual([10])
        for (const id of ids) {
            const tx = fxTx('usdc-weth', undefined, { to: LCX_ROUTERS[id] })
            if (LCX_MAKER_CHAIN_IDS.includes(id)) {
                expect(fxInspect('usdc-weth', undefined, { chainId: id, tx }), String(id)).toMatchObject({ fn: 'makerSwap' })
            } else {
                expectMismatch(() => fxInspect('usdc-weth', undefined, { chainId: id, tx }), 'selector')
            }
        }
    })

    it('lcxEntrypointFor: 0xa565fdcc 42161 de dolu satir, 10 da null', () => {
        expect(lcxEntrypointFor('0xa565fdcc', 42161)).toBe(ENTRYPOINTS[MAKER_SWAP_SELECTOR])
        expect(lcxEntrypointFor('0xa565fdcc', 10)).toBeNull()
    })
})

describe('makerSwap: kapatma anahtari (liste [] : tek satir)', () => {
    afterAll(() => {
        vi.doUnmock('./makerChains.js')
        vi.resetModules()
    })

    it('liste [] iken 42161 de gercek maker govdesi selector, swapSplit kardesi kabul; anahtar tablosu hala iki satir (anahtar tablo degil liste)', async () => {
        vi.resetModules()
        vi.doMock('./makerChains.js', () => ({ LCX_MAKER_CHAIN_IDS: Object.freeze([]) }))
        const g = await import('./routerGuard.js')
        // Dinamik modulun hata sinifi statik olandan FARKLI bir nesnedir: expectMismatch (toBeInstanceOf statik sinifa bakar) KULLANILMAZ.
        const attempt = (id) => {
            const b = fxBuild(id)
            try {
                return { res: g.inspectLcxSwapTx({ chainId: MAKER_CHAIN, tx: fxTx(id), expect: fxExpect(b), now: fxNow(b) }) }
            } catch (e) {
                return { caught: e }
            }
        }

        const maker = attempt('usdc-weth')
        expect(maker.res).toBeUndefined()
        expect(maker.caught).toBeInstanceOf(g.LcxTxMismatchError)
        expect(maker.caught.code).toBe('LCX_TX_MISMATCH')
        expect(maker.caught.field).toBe('selector')
        const sibling = attempt('rebuild-1')
        expect(sibling.caught).toBeUndefined()
        expect(sibling.res).toMatchObject({ fn: 'swapSplit', poolHops: 35, fallbackHops: 0 })
        expect(Object.keys(g.ENTRYPOINTS)).toEqual(['0xfc54261d', '0xa565fdcc'])
        expect(g.lcxEntrypointFor('0xa565fdcc', 42161)).toBeNull()
    })
})
