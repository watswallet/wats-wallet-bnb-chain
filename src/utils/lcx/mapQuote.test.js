import { describe, it, expect, vi } from 'vitest'
import { formatUnits } from 'ethers'
import { lcxSwapData, LCX_ROUTE_HOPS_MAX } from './mapQuote.js'
import { LCX_GAS_MAX_HOPS } from './gas.js'
import { LcxUnavailableError, fetchLcxQuote, _resetLcxCaches } from './client.js'
import { LCX_NATIVE } from './routerGuard.js'
import ethUsdc from './fixtures/quote-base-eth-usdc.json'
import usdcWeth from './fixtures/quote-base-usdc-weth.json'
import stableQuote from './fixtures/stable-quote-base-usdc-usdt.json'
import rwaQuote from './fixtures/rwa-quote-base.json'
import rwaSell from './fixtures/rwa-quote-base-sell.json'
import settleDoc from './fixtures/settle-bodies.json'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2'
const WETH = '0x4200000000000000000000000000000000000006'
const TSLA = '0xb2000000000000000000001e800a7f5189430cD0'
const ROUTER = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'

// Fiksturler LCX'in ham govdesi { success, data }; sunucumuz yalniz `data`yi tasir.
const clone = (x) => JSON.parse(JSON.stringify(x))
const dataOf = (fixture) => clone(fixture.data)

// Arka plan LCX'e GONDERDIGI degerleri (chainId, LCX bicimli tokenIn/tokenOut, ham amountIn) ve zincirden okudugu
// ondaliklari buraya acikca verir (R14); yanit bunlarla bire bir ortusmek zorundadir.
// ETH -> USDC (0.001 ETH).
const ETH_USDC = Object.freeze({
    kind: 'swap',
    chainId: 8453,
    tokenIn: LCX_NATIVE,
    tokenOut: USDC,
    amountIn: '1000000000000000',
    slippagePercent: 0.5,
    slippageBps: 50,
    nativeSymbol: 'ETH',
    inDecimals: 18,
    outDecimals: 6,
})
// USDC -> WETH (2 USDC).
const USDC_WETH = Object.freeze({
    kind: 'swap',
    chainId: 8453,
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: '2000000',
    slippagePercent: 0.5,
    slippageBps: 50,
    nativeSymbol: 'ETH',
    inDecimals: 6,
    outDecimals: 18,
})
// USDC -> USDT (2 USDC, stable).
const USDC_USDT = Object.freeze({ ...USDC_WETH, kind: 'stable', tokenOut: USDT, outDecimals: 6 })
// USDC -> TSLAc (2 USDC, rwa).
const USDC_TSLA = Object.freeze({ ...USDC_WETH, kind: 'rwa', tokenOut: TSLA, outDecimals: 8 })

describe('lcxSwapData -- Swap.vue nin okudugu alanlar', () => {
    it('expectedOutput ve minimumReceived: ham tutar, CAGIRANIN verdigi ondaliklarla bicimlenir', () => {
        const data = dataOf(ethUsdc)
        const out = lcxSwapData(data, ETH_USDC)
        expect(out.expectedOutput).toBe(formatUnits(data.quote.output.amount, 6))
        expect(out.expectedOutput).toBe('1.803908')
        expect(out.minimumReceived).toBe(formatUnits(data.quote.output.minimumAmount, 6))
        expect(out.minimumReceived).toBe('1.794888')
    })

    it('ondaliklar LCX yanitindaki decimals alanindan DEGIL, cagirandan gelir (R3)', () => {
        // Yanit decimals alanlarini hic tasimasa da gosterim cagirandaki ondaliklarla bicimlenir. (Yanit ONLARI tasiyip
        // cagirandakinden FARKLIysa teklif reddedilir: R18, asagida.)
        const data = dataOf(ethUsdc)
        delete data.quote.output.decimals
        delete data.quote.input.decimals
        const out = lcxSwapData(data, ETH_USDC)
        expect(out.expectedOutput).toBe('1.803908')
        // Cagirandaki deger degisince cikti degisir: ondalik GERCEKTEN kullaniliyor.
        expect(lcxSwapData(data, { ...ETH_USDC, outDecimals: 8 }).expectedOutput).toBe(formatUnits('1803908', 8))
    })

    it('USDC -> WETH: 6 ondalik girdi, 18 ondalik cikti', () => {
        const data = dataOf(usdcWeth)
        const out = lcxSwapData(data, USDC_WETH)
        expect(out.expectedOutput).toBe(formatUnits('1109639748685926', 18))
        expect(out.minimumReceived).toBe(formatUnits('1104091549942496', 18))
        expect(out.exchangeRate).toBe((Number(out.expectedOutput) / 2).toFixed(6))
        expect(out.reverseExchangeRate).toBe((2 / Number(out.expectedOutput)).toFixed(6))
    })

    it('exchangeRate ve reverseExchangeRate toFixed(6) dizgesi (girdi = formatUnits(amountIn, inDecimals))', () => {
        const out = lcxSwapData(dataOf(ethUsdc), ETH_USDC)
        const rate = Number('1.803908') / Number('0.001')
        expect(out.exchangeRate).toBe(rate.toFixed(6))
        expect(out.exchangeRate).toBe('1803.908000')
        expect(out.reverseExchangeRate).toBe((Number('0.001') / Number('1.803908')).toFixed(6))
        expect(out.exchangeRate).toMatch(/^\d+\.\d{6}$/)
        expect(out.reverseExchangeRate).toMatch(/^\d+\.\d{6}$/)
    })

    it('inDecimals kuru ETKILER (R14: olu parametre degil): yanlis ondalik yanlis kur uretir', () => {
        const data = dataOf(ethUsdc)
        // Yanit decimals tasimiyor: tutarlilik denetimi (R18) devre disi, parametrenin kura etkisi ayri olculur.
        delete data.quote.input.decimals
        delete data.quote.output.decimals
        const dogru = lcxSwapData(data, ETH_USDC)
        const yanlis = lcxSwapData(data, { ...ETH_USDC, inDecimals: 17 }) // 1e15 / 1e17 = 0.01
        expect(dogru.exchangeRate).toBe('1803.908000')
        expect(yanlis.exchangeRate).toBe((Number('1.803908') / 0.01).toFixed(6))
        expect(yanlis.exchangeRate).not.toBe(dogru.exchangeRate)
        expect(yanlis.reverseExchangeRate).not.toBe(dogru.reverseExchangeRate)
        // Girdi ondaligi yalniz kura girer; cikti miktari degismez.
        expect(yanlis.expectedOutput).toBe(dogru.expectedOutput)
    })

    it('kur hesaplanamazsa (miktar 0) NaN/Infinity yazilmaz', () => {
        const data = dataOf(ethUsdc)
        data.quote.input.amount = '0'
        const out = lcxSwapData(data, { ...ETH_USDC, amountIn: '0' })
        expect(out.exchangeRate).toBe('0')
        expect(out.reverseExchangeRate).toBe('0.000000')
    })

    describe('priceImpact', () => {
        it('priceImpactPct sayiysa `${toFixed(2)}%`', () => {
            const data = dataOf(ethUsdc)
            expect(data.quote.priceImpactPct).toBe(0.111)
            expect(lcxSwapData(data, ETH_USDC).priceImpact).toBe(`${(0.111).toFixed(2)}%`)
            expect(lcxSwapData(data, ETH_USDC).priceImpact).toBe('0.11%')
        })

        it('negatif etki de oldugu gibi bicimlenir (WETH teklifi -0.195)', () => {
            const data = dataOf(usdcWeth)
            const out = lcxSwapData(data, USDC_WETH)
            expect(out.priceImpact).toBe(`${(-0.195).toFixed(2)}%`)
        })

        it.each([[undefined], [null], ['0.111'], [NaN], [Infinity]])(
            'priceImpactPct %p ise "N/A%%" (Swap.vue nun "olculemedi" satiri devreye girer)',
            (deger) => {
                const data = dataOf(ethUsdc)
                if (deger === undefined) delete data.quote.priceImpactPct
                else data.quote.priceImpactPct = deger
                expect(lcxSwapData(data, ETH_USDC).priceImpact).toBe('N/A%')
            },
        )
    })

    it('depthGateWarning her zaman false (etki olculemediyse satir genel "olculemedi" metnini gosterir)', () => {
        expect(lcxSwapData(dataOf(ethUsdc), ETH_USDC).depthGateWarning).toBe(false)
        const data = dataOf(ethUsdc)
        delete data.quote.priceImpactPct
        expect(lcxSwapData(data, ETH_USDC).depthGateWarning).toBe(false)
    })

    describe('estimatedGasFee', () => {
        it('gasEstimateWei doluysa: totalCost = formatUnits(wei, 18), formatted = "<deger> <native>", USD = gasFeeUSD', () => {
            const data = dataOf(ethUsdc)
            const fee = lcxSwapData(data, ETH_USDC).estimatedGasFee
            expect(fee.totalCost).toBe(formatUnits(data.quote.gasEstimateWei, 18))
            expect(fee.totalCost).toBe('0.0000018')
            expect(fee.totalCostFormatted).toBe(`${fee.totalCost} ETH`)
            expect(fee.totalCostUSD).toBe(data.quote.gasFeeUSD)
        })

        it('nativeSymbol agdan gelir (BNB, POL...)', () => {
            const fee = lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, nativeSymbol: 'BNB' }).estimatedGasFee
            expect(fee.totalCostFormatted).toBe(`${fee.totalCost} BNB`)
        })

        it('totalCost Swap.vue nun Number() ile okuyabilecegi ondalik dizge', () => {
            const fee = lcxSwapData(dataOf(ethUsdc), ETH_USDC).estimatedGasFee
            expect(typeof fee.totalCost).toBe('string')
            expect(Number(fee.totalCost)).toBeCloseTo(1.8e-6, 12)
        })

        it.each([[null], [undefined], ['']])('gasEstimateWei %p ise totalCost null (uydurma gaz gosterilmez)', (bos) => {
            const data = dataOf(ethUsdc)
            if (bos === undefined) delete data.quote.gasEstimateWei
            else data.quote.gasEstimateWei = bos
            const fee = lcxSwapData(data, ETH_USDC).estimatedGasFee
            // TAM null (0 ya da bos dizge degil): Swap.vue `totalCost == null` gorunce native gaz uyarisini SWAP_GAS_FALLBACK x gaz
            // fiyatiyla kurar (M1; SwapLcx.ssr.test.js), swapReserve de ayni sabite duser.
            expect(fee.totalCost).toBeNull()
            expect(fee.totalCostFormatted).toBeNull()
        })

        it('gasFeeUSD yoksa totalCostUSD null', () => {
            const data = dataOf(ethUsdc)
            delete data.quote.gasFeeUSD
            expect(lcxSwapData(data, ETH_USDC).estimatedGasFee.totalCostUSD).toBeNull()
        })
    })

    it('slippageTolerance kullanicinin sectigi yuzdeden: 0.5 -> "0.50%"', () => {
        expect(lcxSwapData(dataOf(ethUsdc), ETH_USDC).slippageTolerance).toBe('0.50%')
        // Kullanici %1 (100 bps) istedi ve LCX da 100 uyguladi: kullanicinin yuzdesi gorunur (min(1, 100 / 100)).
        const loose = dataOf(ethUsdc)
        loose.quote.slippageBps = 100
        loose.quote.output.minimumAmount = '1785868' // floor(1803908 * 0.99)
        expect(lcxSwapData(loose, { ...ETH_USDC, slippagePercent: 1, slippageBps: 100 }).slippageTolerance).toBe('1.00%')
        expect(lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, slippagePercent: '0.3' }).slippageTolerance).toBe('0.30%')
    })

    it('routerType { name: "lcx" }, liquidityProviderFee "N/A"', () => {
        const out = lcxSwapData(dataOf(ethUsdc), ETH_USDC)
        expect(out.routerType).toEqual({ name: 'lcx' })
        expect(out.liquidityProviderFee).toBe('N/A')
    })
})

describe('lcxSwapData -- lcxQuote (yurutmeye AYNEN geri gelen yuk)', () => {
    it('swap: tum alanlar fikstur degerleriyle', () => {
        const { lcxQuote } = lcxSwapData(dataOf(ethUsdc), ETH_USDC)
        expect(lcxQuote).toEqual({
            kind: 'swap',
            quoteId: ethUsdc.data.quote.quoteId,
            chainId: 8453,
            tokenIn: LCX_NATIVE,
            tokenOut: USDC,
            amountIn: '1000000000000000',
            amountOut: '1803908',
            minOut: '1794888',
            slippageBps: 50,
            expiresAt: ethUsdc.data.quote.expiresAt,
            spender: ROUTER,
            routeHops: 2,
            usdIn: 1.8059047139620898,
        })
    })

    it('minOut swap ve stable icin quote.output.minimumAmount (ham, dizge)', () => {
        const data = dataOf(ethUsdc)
        expect(lcxSwapData(data, ETH_USDC).lcxQuote.minOut).toBe(data.quote.output.minimumAmount)
    })

    it('sayilar ondalik dizge; yalniz chainId, slippageBps, expiresAt sayi', () => {
        const { lcxQuote } = lcxSwapData(dataOf(ethUsdc), ETH_USDC)
        for (const alan of ['quoteId', 'tokenIn', 'tokenOut', 'amountIn', 'amountOut', 'minOut', 'spender', 'kind']) {
            expect(typeof lcxQuote[alan], alan).toBe('string')
        }
        for (const alan of ['amountIn', 'amountOut', 'minOut']) expect(lcxQuote[alan], alan).toMatch(/^\d+$/)
        for (const alan of ['chainId', 'slippageBps', 'expiresAt']) {
            expect(typeof lcxQuote[alan], alan).toBe('number')
        }
    })

    it('ham sayi alanlari gelse bile ondalik dizgeye cevrilir (amountIn, amountOut, minOut)', () => {
        const data = dataOf(ethUsdc)
        data.quote.input.amount = 1000
        data.quote.output.amount = 1000
        data.quote.output.minimumAmount = 999
        const { lcxQuote } = lcxSwapData(data, { ...ETH_USDC, amountIn: '1000' })
        expect(lcxQuote.amountIn).toBe('1000')
        expect(lcxQuote.amountOut).toBe('1000')
        expect(lcxQuote.minOut).toBe('999')
    })

    it('adresler LCX bicimine (checksum) normalize edilir; yanit ve cagiran adresleri harf duyarsiz eslesir', () => {
        const data = dataOf(usdcWeth)
        data.quote.input.token = data.quote.input.token.toLowerCase()
        data.quote.output.token = data.quote.output.token.toLowerCase()
        data.quote.spender = data.quote.spender.toLowerCase()
        const { lcxQuote } = lcxSwapData(data, {
            ...USDC_WETH,
            tokenIn: USDC.toLowerCase(),
        })
        expect(lcxQuote.tokenIn).toBe(USDC)
        expect(lcxQuote.tokenOut).toBe(WETH)
        expect(lcxQuote.spender).toBe(ROUTER)
    })

    it('amountIn bigint olarak verilebilir; ondalik dizgeye normalize edilir', () => {
        const { lcxQuote } = lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, amountIn: 1000000000000000n })
        expect(lcxQuote.amountIn).toBe('1000000000000000')
    })

    it('lcxQuote.slippageBps LCX nin UYGULADIGI degerdir (build onu ister); kullanicininkinden SIKI ise kabul edilir', () => {
        // Kullanici 0.5% (50 bps) istedi, LCX 30 uyguladi: daha siki kayma takasi yalniz basarisiz kilabilir, para kaybettirmez.
        const data = dataOf(ethUsdc)
        data.quote.slippageBps = 30
        const out = lcxSwapData(data, { ...ETH_USDC, slippagePercent: 0.5, slippageBps: 50 })
        expect(out.lcxQuote.slippageBps).toBe(30)
    })

    it('stable: kind, slippageBps (30) ve minOut yanittan; 6/6 ondalik', () => {
        const data = dataOf(stableQuote)
        const out = lcxSwapData(data, USDC_USDT)
        expect(out.lcxQuote.kind).toBe('stable')
        expect(out.lcxQuote.slippageBps).toBe(30)
        expect(out.lcxQuote.minOut).toBe('1996340')
        expect(out.lcxQuote.tokenIn).toBe(USDC)
        expect(out.lcxQuote.tokenOut).toBe(USDT)
        expect(out.expectedOutput).toBe('2.002348')
        expect(out.minimumReceived).toBe('1.99634')
    })

    describe('rwa (Bolum 2 icin simdiden)', () => {
        it('fikstur: minOut ve slippageBps quote un degerleridir (output.minimumAmount, slippageBps); fiksturde blokla ayni', () => {
            const data = dataOf(rwaQuote)
            const out = lcxSwapData(data, USDC_TSLA)
            expect(out.lcxQuote.kind).toBe('rwa')
            expect(out.lcxQuote.minOut).toBe(data.quote.output.minimumAmount)
            expect(out.lcxQuote.minOut).toBe('510712')
            expect(out.lcxQuote.slippageBps).toBe(data.quote.slippageBps)
            // Kaynak quote tur; bu fiksturde blok degerleri tesadufen ayni (sonraki test ayirir).
            expect(data.rwa.minOut).toBe(data.quote.output.minimumAmount)
            expect(data.rwa.slippageBps).toBe(data.quote.slippageBps)
            expect(out.expectedOutput).toBe(formatUnits('513279', 8))
        })

        it('rwa: minOut ve slippageBps HER ZAMAN quote nunkilerdir (build parametresi, calldata en az ciktisi); blok yalniz dogrulanir', () => {
            const data = dataOf(rwaQuote)
            data.quote.slippageBps = 100
            data.quote.output.minimumAmount = '508146' // floor(513279 * 0.99)
            data.rwa.slippageBps = 77 // uygulanan, istenenden (100) dusuk: gecerli (A <= B)
            data.rwa.minOut = '510000' // >= minimumAmount: gecerli (blok quote tan gevsek olamaz)
            // Kullanici %1 (100 bps) istedi.
            const out = lcxSwapData(data, { ...USDC_TSLA, slippagePercent: 1, slippageBps: 100 })
            expect(out.lcxQuote.minOut).toBe('508146')
            expect(out.lcxQuote.slippageBps).toBe(100)
            expect(out.minimumReceived).toBe(formatUnits('508146', 8))
            expect(out.lcxQuote.minOut).not.toBe(data.rwa.minOut)
        })

        it('kind rwa degilken data.rwa dikkate alinmaz', () => {
            const data = dataOf(rwaQuote)
            data.rwa.minOut = '1'
            data.rwa.slippageBps = 1
            const out = lcxSwapData(data, { ...USDC_TSLA, kind: 'swap' })
            expect(out.lcxQuote.minOut).toBe(data.quote.output.minimumAmount)
            expect(out.lcxQuote.slippageBps).toBe(data.quote.slippageBps)
        })
    })

    // Gorev 5: yalniz rwa teklifi `lcxQuote.rwa` tasir; arka plan ihracci eslesmesini (teklif ihraccisi == katalog satiri) buradan kurar.
    describe('rwa alanlari (lcxQuote.rwa)', () => {
        const TSLA_SELL = Object.freeze({ ...USDC_TSLA, tokenIn: TSLA, tokenOut: USDC, amountIn: '500000', inDecimals: 8, outDecimals: 6 })

        it('alim fiksturu: ihracci normallesir, referans cikis tarafindan, alti alan tam', () => {
            const out = lcxSwapData(dataOf(rwaQuote), USDC_TSLA)
            expect(out.lcxQuote.rwa).toEqual({
                issuer: 'coinbase', // data.rwa.asset.issuer 'Coinbase' -> normalizeLcxIssuer
                marketOpen: false,
                refDeviationBps: -26.66,
                referenceUsd: 388.61280861, // referenceOut.usd
                symbol: 'TSLAC',
                underlying: 'TSLA',
            })
        })

        it('satis fiksturu: referans giris tarafindan (referenceOut null)', () => {
            const out = lcxSwapData(dataOf(rwaSell), TSLA_SELL)
            expect(out.lcxQuote.rwa).toEqual({
                issuer: 'coinbase', marketOpen: false, refDeviationBps: 41.05, referenceUsd: 346.905, symbol: 'TSLAC', underlying: 'TSLA',
            })
        })

        it('iki referans da varsa cikis tarafi kazanir; ikisi de yoksa referenceUsd null', () => {
            const both = dataOf(rwaSell)
            both.rwa.referenceOut = { source: 'x', updatedAt: 1, usd: 111 }
            expect(lcxSwapData(both, TSLA_SELL).lcxQuote.rwa.referenceUsd).toBe(111)

            const none = dataOf(rwaSell)
            none.rwa.referenceIn = null
            none.rwa.referenceOut = null
            expect(lcxSwapData(none, TSLA_SELL).lcxQuote.rwa.referenceUsd).toBeNull()
        })

        it('sonlu olmayan / sayi olmayan alanlar null olur (uydurma deger yok)', () => {
            const d = dataOf(rwaSell)
            d.rwa.referenceIn.usd = 'abc'
            d.rwa.refDeviationBps = '41.05'
            d.rwa.marketOpen = 'yes'
            d.rwa.asset.symbol = 7
            d.rwa.asset.underlying = null
            expect(lcxSwapData(d, TSLA_SELL).lcxQuote.rwa).toEqual({
                issuer: 'coinbase', marketOpen: null, refDeviationBps: null, referenceUsd: null, symbol: null, underlying: null,
            })
        })

        it('ihracci normallestirilemezse (eksik, dize degil, gecersiz) issuer null: teklif kurulur ama ihracci eslesmesi (arka plan) onu reddeder', () => {
            for (const bad of [undefined, null, 5, '', '--', 'x']) {
                const d = dataOf(rwaSell)
                if (bad === undefined) delete d.rwa.asset.issuer
                else d.rwa.asset.issuer = bad
                expect(lcxSwapData(d, TSLA_SELL).lcxQuote.rwa.issuer, String(bad)).toBeNull()
            }
            const noAsset = dataOf(rwaSell)
            delete noAsset.rwa.asset
            expect(lcxSwapData(noAsset, TSLA_SELL).lcxQuote.rwa.issuer).toBeNull()
        })

        it('ihracci adi sunucudaki normallestirmeyle ayni: bosluk / noktalama / buyuk harf', () => {
            for (const [raw, want] of [['Coinbase', 'coinbase'], ['Backed (xStocks)', 'backed-xstocks'], [' Ondo  Finance ', 'ondo-finance']]) {
                const d = dataOf(rwaSell)
                d.rwa.asset.issuer = raw
                expect(lcxSwapData(d, TSLA_SELL).lcxQuote.rwa.issuer, raw).toBe(want)
            }
        })

        it('swap ve stable tekliflerde lcxQuote.rwa YOK (anahtar bile yok)', () => {
            expect('rwa' in lcxSwapData(dataOf(ethUsdc), ETH_USDC).lcxQuote).toBe(false)
            expect('rwa' in lcxSwapData(dataOf(stableQuote), USDC_USDT).lcxQuote).toBe(false)
            // data.rwa tasiyan bir yanit swap kind iken de rwa alani uretmez.
            expect('rwa' in lcxSwapData(dataOf(rwaQuote), { ...USDC_TSLA, kind: 'swap' }).lcxQuote).toBe(false)
        })

        it('ham yanit nesnesi degismez ve lcxQuote.rwa onunla paylasilmaz', () => {
            const data = dataOf(rwaQuote)
            const before = JSON.stringify(data)
            const out = lcxSwapData(data, USDC_TSLA)
            expect(JSON.stringify(data)).toBe(before)
            out.lcxQuote.rwa.symbol = 'X'
            expect(data.rwa.asset.symbol).toBe('TSLAC')
        })
    })
})

describe('lcxSwapData -- yanit cagiranin gonderdigiyle eslesmek zorunda (R14)', () => {
    const mutated = (mutate, source = ethUsdc) => {
        const d = dataOf(source)
        mutate(d)
        return d
    }
    const throwsError = (fn) => {
        try {
            fn()
        } catch (e) {
            return e
        }
        return null
    }
    const expectBadQuote = (fn, field) => {
        const err = throwsError(fn)
        expect(err, `${field} icin hata bekleniyordu`).toBeInstanceOf(LcxUnavailableError)
        expect(err.reason).toBe('bad_quote')
        expect(err.field).toBe(field)
        expect(err.message).toContain(field)
    }

    it('eslesen fikstur gecer (uc teklif turu)', () => {
        expect(() => lcxSwapData(dataOf(ethUsdc), ETH_USDC)).not.toThrow()
        expect(() => lcxSwapData(dataOf(usdcWeth), USDC_WETH)).not.toThrow()
        expect(() => lcxSwapData(dataOf(stableQuote), USDC_USDT)).not.toThrow()
        expect(() => lcxSwapData(dataOf(rwaQuote), USDC_TSLA)).not.toThrow()
    })

    it('chainId uyusmazligi -> bad_quote (chainId)', () => {
        expectBadQuote(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, chainId: 10 }), 'chainId')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.chainId = 1)), ETH_USDC), 'chainId')
    })

    it('giris tokeni uyusmazligi -> bad_quote (input.token)', () => {
        // Cagiran ETH (native) gonderdi, yanit USDC girdisi diyor ve tersi.
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.token = USDC)), ETH_USDC), 'input.token')
        expectBadQuote(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, tokenIn: USDC }), 'input.token')
    })

    it('cikis tokeni uyusmazligi -> bad_quote (output.token)', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.token = USDT)), ETH_USDC), 'output.token')
        expectBadQuote(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, tokenOut: USDT }), 'output.token')
        // Kullanici USDC bekliyor, yanit baska bir token'a cikiyor: gosterilen cikti dogru token'in degil.
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.token = WETH)), ETH_USDC), 'output.token')
    })

    it('girdi tutari uyusmazligi -> bad_quote (input.amount): kullanicinin yazmadigi tutar icin cikti/kur gosterilmez', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.amount = '1000000000000001')), ETH_USDC), 'input.amount')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.amount = '2000000000000000')), ETH_USDC), 'input.amount')
        expectBadQuote(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, amountIn: '999999999999999' }), 'input.amount')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.amount = 1000)), ETH_USDC), 'input.amount')
    })

    it('uyusmayan teklif hicbir alan dondurmez: istisna firlar, yari esleme yok', () => {
        let out
        const err = throwsError(() => {
            out = lcxSwapData(mutated((d) => (d.quote.input.amount = '1')), ETH_USDC)
        })
        expect(err).toBeInstanceOf(LcxUnavailableError)
        expect(out).toBeUndefined()
    })

    it('lcxQuote.amountIn cagiranin gonderdigi tutardir (yanittaki degil)', () => {
        const { lcxQuote } = lcxSwapData(dataOf(ethUsdc), ETH_USDC)
        expect(lcxQuote.amountIn).toBe(ETH_USDC.amountIn)
        // Yanit ayni DEGERI baska bicimde yazsa da (ondeki sifir) lcxQuote cagiranin kanonik dizgesini tasir.
        const out = lcxSwapData(mutated((d) => (d.quote.input.amount = '01000000000000000')), ETH_USDC)
        expect(out.lcxQuote.amountIn).toBe('1000000000000000')
    })
})

describe('lcxSwapData -- ondalik tutarliligi (R18)', () => {
    // Gosterim HER ZAMAN cagirandaki ondaliklarla bicimlenir (R3); LCX'in decimals alanlari yalniz TUTARLILIK denetimidir:
    // arka planin zincir okumasi sessizce 18'e dustuyse (6 ondalikli token icin amountIn 10^12 kat buyur) yanit bunu ele verir.
    const mutated = (mutate, source = ethUsdc) => {
        const d = dataOf(source)
        mutate(d)
        return d
    }
    const throwsError = (fn) => {
        try {
            fn()
        } catch (e) {
            return e
        }
        return null
    }
    const expectBadQuote = (fn, field) => {
        const err = throwsError(fn)
        expect(err, `${field} icin hata bekleniyordu`).toBeInstanceOf(LcxUnavailableError)
        expect(err.reason).toBe('bad_quote')
        expect(err.field).toBe(field)
        expect(err.message).toContain(field)
    }

    it('fiksturlerdeki ondaliklar (Base USDC 6 / WETH 18 / native 18) cagirandakilerle eslesince gecer', () => {
        expect(() => lcxSwapData(dataOf(ethUsdc), ETH_USDC)).not.toThrow()
        expect(() => lcxSwapData(dataOf(usdcWeth), USDC_WETH)).not.toThrow()
        expect(() => lcxSwapData(dataOf(stableQuote), USDC_USDT)).not.toThrow()
        expect(() => lcxSwapData(dataOf(rwaQuote), USDC_TSLA)).not.toThrow()
    })

    it('input.decimals cagirandaki inDecimals ile ayni degilse -> bad_quote (input.decimals)', () => {
        // Cagiran 6 ondalikli USDC icin 18 okudu (sessiz yedek); yanit 6 diyor.
        expectBadQuote(() => lcxSwapData(dataOf(usdcWeth), { ...USDC_WETH, inDecimals: 18 }), 'input.decimals')
        // Yanit tarafi degisse de ayni sonuc.
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.decimals = 6)), ETH_USDC), 'input.decimals')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.input.decimals = 0)), ETH_USDC), 'input.decimals')
    })

    it('output.decimals cagirandaki outDecimals ile ayni degilse -> bad_quote (output.decimals)', () => {
        expectBadQuote(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, outDecimals: 18 }), 'output.decimals')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.decimals = 8)), ETH_USDC), 'output.decimals')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.decimals = 0)), ETH_USDC), 'output.decimals')
    })

    it('uyusmayan ondalikta hicbir alan dondurmez: istisna firlar, yari esleme yok', () => {
        let out
        const err = throwsError(() => {
            out = lcxSwapData(dataOf(usdcWeth), { ...USDC_WETH, inDecimals: 18 })
        })
        expect(err).toBeInstanceOf(LcxUnavailableError)
        expect(out).toBeUndefined()
    })

    it('yanit decimals alanlarini tasimiyorsa (yok / null / tam sayi degil) reddedilmez; gosterim cagirandan', () => {
        for (const absent of [undefined, null, '6', 6.5, NaN]) {
            const data = mutated((d) => {
                if (absent === undefined) {
                    delete d.quote.input.decimals
                    delete d.quote.output.decimals
                } else {
                    d.quote.input.decimals = absent
                    d.quote.output.decimals = absent
                }
            })
            const out = lcxSwapData(data, ETH_USDC)
            expect(out.expectedOutput).toBe('1.803908')
        }
    })

    it('yalniz biri eksikse digeri yine denetlenir', () => {
        expect(() => lcxSwapData(mutated((d) => delete d.quote.input.decimals), ETH_USDC)).not.toThrow()
        expectBadQuote(() => lcxSwapData(mutated((d) => { delete d.quote.input.decimals; d.quote.output.decimals = 8 }), ETH_USDC), 'output.decimals')
        expectBadQuote(() => lcxSwapData(mutated((d) => { delete d.quote.output.decimals; d.quote.input.decimals = 6 }), ETH_USDC), 'input.decimals')
    })
})

describe('lcxSwapData -- bozuk girdi', () => {
    const mutated = (mutate, source = ethUsdc) => {
        const d = dataOf(source)
        mutate(d)
        return d
    }
    const throwsError = (fn) => {
        try {
            fn()
        } catch (e) {
            return e
        }
        return null
    }

    it.each([
        ['data yok', () => undefined, 'quote'],
        ['data nesne degil', () => 'x', 'quote'],
        ['quote yok', () => ({}), 'quote'],
        ['output yok', () => mutated((d) => delete d.quote.output), 'input/output'],
        ['input yok', () => mutated((d) => delete d.quote.input), 'input/output'],
        ['output.amount sayi degil', () => mutated((d) => (d.quote.output.amount = 'abc')), 'output.amount'],
        ['output.amount ondalik degil', () => mutated((d) => (d.quote.output.amount = '1.5')), 'output.amount'],
        ['minimumAmount yok', () => mutated((d) => delete d.quote.output.minimumAmount), 'output.minimumAmount'],
        ['input.amount yok', () => mutated((d) => delete d.quote.input.amount), 'input.amount'],
        ['quoteId yok', () => mutated((d) => delete d.quote.quoteId), 'quoteId'],
        ['spender yok', () => mutated((d) => delete d.quote.spender), 'spender'],
        ['expiresAt yok', () => mutated((d) => delete d.quote.expiresAt), 'expiresAt'],
        ['chainId yok', () => mutated((d) => delete d.quote.chainId), 'chainId'],
        ['slippageBps yok', () => mutated((d) => delete d.quote.slippageBps), 'slippageBps'],
        ['cikis tokeni gecersiz adres', () => mutated((d) => (d.quote.output.token = '0x1234')), 'output.token'],
        ['giris tokeni yok', () => mutated((d) => delete d.quote.input.token), 'input.token'],
    ])('bozuk LCX yaniti (%s) LcxUnavailableError(bad_quote) firlatir: yedege dusulur, yarim veri gosterilmez', (_ad, build, field) => {
        const err = throwsError(() => lcxSwapData(build(), ETH_USDC))
        expect(err).toBeInstanceOf(LcxUnavailableError)
        expect(err.reason).toBe('bad_quote')
        expect(err.field).toBe(field)
    })

    it('kind rwa ama data.rwa yok / alanlari eksik -> bad_quote', () => {
        for (const data of [
            mutated((d) => delete d.rwa, rwaQuote),
            mutated((d) => delete d.rwa.minOut, rwaQuote),
            mutated((d) => delete d.rwa.slippageBps, rwaQuote),
        ]) {
            const err = throwsError(() => lcxSwapData(data, USDC_TSLA))
            expect(err).toBeInstanceOf(LcxUnavailableError)
            expect(err.reason).toBe('bad_quote')
        }
    })

    it.each([
        ['outDecimals yok', { outDecimals: undefined }],
        ['inDecimals yok', { inDecimals: undefined }],
        ['inDecimals negatif', { inDecimals: -1 }],
        ['outDecimals kesirli', { outDecimals: 1.5 }],
        ['kind bilinmeyen', { kind: 'bilinmeyen' }],
        ['kind yok', { kind: undefined }],
        ['chainId yok', { chainId: undefined }],
        ['chainId dizge', { chainId: '8453' }],
        ['chainId kesirli', { chainId: 8453.5 }],
        ['chainId sifir', { chainId: 0 }],
        ['tokenIn yok', { tokenIn: undefined }],
        ['tokenIn adres degil', { tokenIn: '0x1234' }],
        ['tokenIn "0x0" kisaltmasi (LCX bicimi degil)', { tokenIn: '0x0' }],
        ['tokenOut yok', { tokenOut: undefined }],
        ['tokenOut adres degil', { tokenOut: 'usdc' }],
        ['amountIn yok', { amountIn: undefined }],
        ['amountIn sayi', { amountIn: 1000000000000000 }],
        ['amountIn kesirli dizge', { amountIn: '0.001' }],
        ['amountIn negatif dizge', { amountIn: '-5' }],
        ['amountIn bos dizge', { amountIn: '' }],
        ['amountIn harf', { amountIn: 'abc' }],
        ['amountIn negatif bigint', { amountIn: -5n }],
        ['slippageBps yok', { slippageBps: undefined }],
        ['slippageBps sifir', { slippageBps: 0 }],
        ['slippageBps kesirli', { slippageBps: 50.5 }],
        ['slippageBps dizge', { slippageBps: '50' }],
        ['slippageBps 10000 (yuzde 100)', { slippageBps: 10000 }],
    ])('cagiran hatasi (%s) TypeError: yanit hatasi gibi gizlenmez', (_ad, fark) => {
        const err = throwsError(() => lcxSwapData(dataOf(ethUsdc), { ...ETH_USDC, ...fark }))
        expect(err).toBeInstanceOf(TypeError)
        expect(err).not.toBeInstanceOf(LcxUnavailableError)
    })

    it('girdi nesnesini degistirmez', () => {
        const data = dataOf(ethUsdc)
        const snapshot = clone(data)
        lcxSwapData(data, ETH_USDC)
        expect(data).toEqual(snapshot)
    })
})

// C1 + I1: imzalanacak alt sinir (lcxQuote.minOut) YALNIZ LCX'ten gelir; routerGuard calldata'yi ona karsi denetler. Bu yuzden
// minOut, kullanicinin GORDUGU ciktiya (output.amount) ve kullanicinin ISTEDIGI kaymaya baglanir:
//   output.amount > 0,  minOut > 0  ve  minOut >= floor(output.amount * (10000 - istenen bps) / 10000)
// (floor: LCX'in kendi yuvarlamasi; dort fikstur de tam bu sinirda.) LCX'in uyguladigi kayma istenenden GENIS olamaz (daha siki
// kayma takasi yalniz basarisiz kilabilir, para kaybettirmez). Ayni kural yurutmede (calls.js assertLcxQuoteMatches) tekrar
// uygulanir; iki taraf ayni kurali kullanmazsa stable takas sonsuz "fiyat degisti" dongusune girerdi.
describe('lcxSwapData -- alt sinir kullanicinin kaymasina bagli (C1) ve kayma kurali (I1)', () => {
    const mutated = (mutate, source = ethUsdc) => {
        const d = dataOf(source)
        mutate(d)
        return d
    }
    const expectBadQuote = (fn, field) => {
        let err = null
        try {
            fn()
        } catch (e) {
            err = e
        }
        expect(err, `${field} icin hata bekleniyordu`).toBeInstanceOf(LcxUnavailableError)
        expect(err.reason).toBe('bad_quote')
        expect(err.field).toBe(field)
    }
    const floorMin = (out, bps) => (BigInt(out) * BigInt(10000 - bps)) / 10000n

    it('dort fikstur de sinirda TAM gecer: minOut = floor(output.amount * (10000 - LCX bps) / 10000)', () => {
        expect(floorMin('1803908', 50)).toBe(1794888n)
        expect(floorMin('1109639748685926', 50)).toBe(1104091549942496n)
        expect(floorMin('2002348', 30)).toBe(1996340n)
        expect(floorMin('513279', 50)).toBe(510712n)
        expect(lcxSwapData(dataOf(ethUsdc), ETH_USDC).lcxQuote.minOut).toBe('1794888')
        expect(lcxSwapData(dataOf(usdcWeth), USDC_WETH).lcxQuote.minOut).toBe('1104091549942496')
        // Stable: LCX 30 uyguladi; kullanici da 30 isterse (esit) gecer.
        expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: 0.3, slippageBps: 30 }).lcxQuote.minOut).toBe('1996340')
        expect(lcxSwapData(dataOf(rwaQuote), USDC_TSLA).lcxQuote.minOut).toBe('510712')
    })

    it('lcxQuote.amountOut = output.amount (ondalik dizge); yurutme ayni sinirla yeniden denetler', () => {
        expect(lcxSwapData(dataOf(ethUsdc), ETH_USDC).lcxQuote.amountOut).toBe('1803908')
        expect(lcxSwapData(dataOf(stableQuote), USDC_USDT).lcxQuote.amountOut).toBe('2002348')
        expect(lcxSwapData(dataOf(rwaQuote), USDC_TSLA).lcxQuote.amountOut).toBe('513279')
    })

    it('minimumAmount 1 (gevsek alt sinir) -> bad_quote (minOut): swap ve stable', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1')), ETH_USDC), 'minOut')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1'), stableQuote), USDC_USDT), 'minOut')
    })

    it('rwa: output.minimumAmount 1 -> bad_quote (minOut, output.amount a karsi); rwa.minOut 1 (blok quote tan gevsek) -> bad_quote (rwa.minOut)', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1'), rwaQuote), USDC_TSLA), 'minOut')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.rwa.minOut = '1'), rwaQuote), USDC_TSLA), 'rwa.minOut')
    })

    it('sinirin bir alti reddedilir, kendisi gecer (KULLANICININ bps i ile)', () => {
        // Kullanici 50 bps: floor(1803908 * 0.995) = 1794888.
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1794887')), ETH_USDC), 'minOut')
        // Kullanici 100 bps (LCX 50 uyguladi, daha siki): sinir floor(1803908 * 0.99) = 1785868.
        const loose = { ...ETH_USDC, slippagePercent: 1, slippageBps: 100 }
        expect(lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1785868')), loose).lcxQuote.minOut).toBe('1785868')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1785867')), loose), 'minOut')
        // Stable: LCX 30 uyguladi ama sinir KULLANICININ 50'siyle: floor(2002348 * 0.995) = 1992336.
        expect(lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1992336'), stableQuote), USDC_USDT).lcxQuote.minOut).toBe('1992336')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '1992335'), stableQuote), USDC_USDT), 'minOut')
        // RWA: floor(513279 * 0.995) = 510712; bir alti reddedilir.
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.output.minimumAmount = '510711'), rwaQuote), USDC_TSLA), 'minOut')
    })

    it('output.amount 0 -> bad_quote (gosterilecek cikti yok)', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => {
            d.quote.output.amount = '0'
            d.quote.output.minimumAmount = '0'
        }), ETH_USDC), 'output.amount')
    })

    it('minOut 0 -> bad_quote (minOut): kayma korumasiz islem hic kurulmaz', () => {
        // output.amount 1, 50 bps: floor(0.995) = 0; esitsizlik 0'i gecirirdi, ayrica > 0 sarti var.
        expectBadQuote(() => lcxSwapData(mutated((d) => {
            d.quote.output.amount = '1'
            d.quote.output.minimumAmount = '0'
        }), ETH_USDC), 'minOut')
    })

    it('LCX in uyguladigi kayma kullanicinin istediginden GENISSE -> bad_quote (slippageBps): swap, stable, rwa', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.slippageBps = 51)), ETH_USDC), 'slippageBps')
        // Stable fikstur 30 uyguladi: kullanici 29 isterse LCX'inki daha genis.
        expectBadQuote(() => lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: 0.29, slippageBps: 29 }), 'slippageBps')
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.quote.slippageBps = 51), rwaQuote), USDC_TSLA), 'slippageBps')
        // blok kaymasi quote.slippageBps (build parametresi) tan GENIS -> blok alan adiyla
        expectBadQuote(() => lcxSwapData(mutated((d) => (d.rwa.slippageBps = 51), rwaQuote), USDC_TSLA), 'rwa.slippageBps')
    })

    it('LCX in uyguladigi kayma 0 -> bad_quote (slippageBps): yurutme 1 den kucugu reddeder, teklif de gostermez', () => {
        expectBadQuote(() => lcxSwapData(mutated((d) => {
            d.quote.slippageBps = 0
            d.quote.output.minimumAmount = d.quote.output.amount
        }), ETH_USDC), 'slippageBps')
    })
})

// ===== T9: kaynak HER turde son teklifin quote'u; blok (stable / rwa) zorunlu ve ondan ASLA gevsek degil; routeHops / usdIn =====
describe('lcxSwapData -- oturtma kurallari (T9)', () => {
    const mutated = (mutate, source) => {
        const d = dataOf(source)
        mutate(d)
        return d
    }
    // Hata yoksa null; varsa bad_quote'un alan adi.
    const fieldOf = (fn) => {
        try {
            fn()
        } catch (e) {
            expect(e).toBeInstanceOf(LcxUnavailableError)
            expect(e.reason).toBe('bad_quote')
            return e.field
        }
        return null
    }
    const settleBody = (file) => structuredClone(settleDoc.bodies[file].data)
    const settleOpts = (name, over = {}) => {
        const c = settleDoc.cases[name]
        return {
            kind: c.kind, chainId: c.chainId, tokenIn: c.tokenIn, tokenOut: c.tokenOut, amountIn: c.amountIn, inDecimals: c.inDecimals,
            outDecimals: c.outDecimals, slippagePercent: c.userBps / 100, slippageBps: c.userBps, nativeSymbol: 'ETH', ...over,
        }
    }
    // Sayisal DIZELER tam sayi sayilmaz (kural 1 ve 3 kati): Number('0x10') = 16, Number(' 5 ') = 5, Number('6.9e1') = 69 ...
    const STRING_INTS = (n) => [String(n), ' 5 ', '0x10', '6.9e1', '5.0', '0005']
    const BLOCKS = [
        ['stablecoin', stableQuote, USDC_USDT],
        ['rwa', rwaQuote, USDC_TSLA],
    ]
    // Her tur: [kind, fikstur, secenekler, blok adi (swap'ta yok)].
    const KIND_ROWS = [
        ['swap', ethUsdc, ETH_USDC, null],
        ['stable', stableQuote, USDC_USDT, 'stablecoin'],
        ['rwa', rwaQuote, USDC_TSLA, 'rwa'],
    ]

    describe('kural 2: blok zorunlu (stable -> data.stablecoin, rwa -> data.rwa); swap te aranmaz', () => {
        it.each(BLOCKS)('%s: blok yok / nesne degil -> bad_quote (<blok>)', (name, fixture, opts) => {
            for (const bad of [undefined, null, 'x', [], 5]) {
                const data = mutated((d) => {
                    if (bad === undefined) delete d[name]
                    else d[name] = bad
                }, fixture)
                expect(fieldOf(() => lcxSwapData(data, opts)), String(bad)).toBe(name)
            }
        })

        it('swap: blok aranmaz (blok olmayan govde gecer; bozuk blok da yok sayilir)', () => {
            expect(() => lcxSwapData(dataOf(ethUsdc), ETH_USDC)).not.toThrow()
            const hostile = mutated((d) => {
                d.stablecoin = { slippageBps: 'x', minOut: 'y' }
                d.rwa = 5
            }, ethUsdc)
            const out = lcxSwapData(hostile, ETH_USDC)
            expect(out.lcxQuote.kind).toBe('swap')
            expect(out.lcxQuote.minOut).toBe(ethUsdc.data.quote.output.minimumAmount)
        })

        it('swap bicimli govde (blok yok) kind stable / rwa istenirse reddedilir; bloklar capraz da okunmaz', () => {
            expect(fieldOf(() => lcxSwapData(dataOf(usdcWeth), { ...USDC_WETH, kind: 'stable' }))).toBe('stablecoin')
            expect(fieldOf(() => lcxSwapData(dataOf(usdcWeth), { ...USDC_WETH, kind: 'rwa' }))).toBe('rwa')
            // stable govdesi kind rwa'ya, rwa govdesi kind stable'a uymaz: blok adi kind'dan gelir
            expect(fieldOf(() => lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, kind: 'rwa' }))).toBe('rwa')
            expect(fieldOf(() => lcxSwapData(dataOf(rwaQuote), { ...USDC_TSLA, kind: 'stable' }))).toBe('stablecoin')
        })
    })

    describe('kural 3: blok.slippageBps tam sayi, 1 <= A <= B (B = quote.slippageBps, kullanicinin bps i DEGIL)', () => {
        it.each(BLOCKS)('%s: eksik / 0 / negatif / kesirli / dizge / sayisal dizge / B+1 -> bad_quote (<blok>.slippageBps); A = B ve A = 1 gecer', (name, fixture, opts) => {
            const B = fixture.data.quote.slippageBps
            for (const bad of [undefined, 0, -1, 1.5, 'x', B + 1, ...STRING_INTS(B)]) {
                const data = mutated((d) => {
                    if (bad === undefined) delete d[name].slippageBps
                    else d[name].slippageBps = bad
                }, fixture)
                expect(fieldOf(() => lcxSwapData(data, opts)), String(bad)).toBe(name + '.slippageBps')
            }
            expect(fieldOf(() => lcxSwapData(mutated((d) => (d[name].slippageBps = B), fixture), opts))).toBeNull()
            expect(fieldOf(() => lcxSwapData(mutated((d) => (d[name].slippageBps = 1), fixture), opts))).toBeNull()
        })

        it('sinir B dir, kullanicinin bps i degil: stable B 30, kullanici 50, blok 31 reddedilir', () => {
            const data = mutated((d) => (d.stablecoin.slippageBps = 31), stableQuote)
            expect(data.quote.slippageBps).toBe(30)
            expect(fieldOf(() => lcxSwapData(data, USDC_USDT))).toBe('stablecoin.slippageBps')
        })
    })

    describe('kural 4: blok.minOut ondalik dize ve >= quote.output.minimumAmount; imzalanan yine minimumAmount', () => {
        it.each(BLOCKS)('%s: eksik / ondalik degil / bos / negatif -> <blok>.minOut; minimumAmount - 1 -> <blok>.minOut; esit ve +5 gecer ve lcxQuote.minOut minimumAmount kalir', (name, fixture, opts) => {
            const min = BigInt(fixture.data.quote.output.minimumAmount)
            for (const bad of [undefined, 'abc', '1.5', '', -5]) {
                const data = mutated((d) => {
                    if (bad === undefined) delete d[name].minOut
                    else d[name].minOut = bad
                }, fixture)
                expect(fieldOf(() => lcxSwapData(data, opts)), String(bad)).toBe(name + '.minOut')
            }
            expect(fieldOf(() => lcxSwapData(mutated((d) => (d[name].minOut = String(min - 1n)), fixture), opts))).toBe(name + '.minOut')
            for (const ok of [min, min + 5n]) {
                const out = lcxSwapData(mutated((d) => (d[name].minOut = String(ok)), fixture), opts)
                expect(out.lcxQuote.minOut).toBe(min.toString()) // blok daha siki olsa da imzalanan quote un minimumAmount i
                expect(out.minimumReceived).toBe(formatUnits(min, opts.outDecimals))
            }
        })
    })

    describe('kural 1: quote.slippageBps (build parametresi) HER tur icin tam sayi ve 1 <= B <= kullanicinin bps i', () => {
        it.each(KIND_ROWS)('%s: kullanici 50 iken 51 / 0 / eksik / sayisal dizge -> bad_quote (slippageBps); B = kullanici gecer (blok gevsek olsa da alan slippageBps)', (kind, fixture, opts, blockName) => {
            for (const bad of [51, 0, undefined, ...STRING_INTS(50)]) {
                const data = mutated((d) => {
                    if (bad === undefined) delete d.quote.slippageBps
                    else d.quote.slippageBps = bad
                }, fixture)
                expect(fieldOf(() => lcxSwapData(data, opts)), `${kind} ${bad}`).toBe('slippageBps')
            }
            if (blockName !== null) {
                // blok kaymasi dusuk olsa da kural 1 quote a bakar ve ONCE kosar
                const data = mutated((d) => {
                    d.quote.slippageBps = 51
                    d[blockName].slippageBps = 10
                }, fixture)
                expect(fieldOf(() => lcxSwapData(data, opts))).toBe('slippageBps')
            }
            // B = kullanicinin bps i (50) gecer
            expect(fieldOf(() => lcxSwapData(mutated((d) => (d.quote.slippageBps = 50), fixture), opts))).toBeNull()
        })
    })

    describe('kural sirasi ve kaynaklar (5, 6)', () => {
        it('kural 1 kural 2 den, kural 3 kural 4 ten, kural 4 kural 6 dan ONCE rapor eder', () => {
            // 1 < 2: quote kaymasi bozuk VE blok yok -> slippageBps
            expect(fieldOf(() => lcxSwapData(mutated((d) => {
                d.quote.slippageBps = 0
                delete d.rwa
            }, rwaQuote), USDC_TSLA))).toBe('slippageBps')
            // 3 < 4: blok kaymasi da minOut u da bozuk -> rwa.slippageBps
            expect(fieldOf(() => lcxSwapData(mutated((d) => {
                d.rwa.slippageBps = 0
                d.rwa.minOut = '1'
            }, rwaQuote), USDC_TSLA))).toBe('rwa.slippageBps')
            // 4 < 6: blok.minOut < minimumAmount < C1 tabani -> stablecoin.minOut
            expect(fieldOf(() => lcxSwapData(mutated((d) => {
                d.quote.output.minimumAmount = '1992335' // C1 tabani (kullanici 50): 1992336
                d.stablecoin.minOut = '1992334'
            }, stableQuote), USDC_USDT))).toBe('stablecoin.minOut')
        })

        it('C1 ust sinir: minOut <= output.amount (esit gecer; +1, iki kati, 10^80 reddedilir -> minOut): her turde', () => {
            for (const [kind, fixture, opts, blockName] of KIND_ROWS) {
                const amount = BigInt(fixture.data.quote.output.amount)
                // blok.minOut da ayni degere cekilir: yalniz ust sinir (kural 6) olculur, kural 4 degil
                const withMin = (v) => mutated((d) => {
                    d.quote.output.minimumAmount = String(v)
                    if (blockName !== null) d[blockName].minOut = String(v)
                }, fixture)
                expect(lcxSwapData(withMin(amount), opts).lcxQuote.minOut, kind).toBe(amount.toString())
                for (const over of [amount + 1n, amount * 2n, 10n ** 80n]) {
                    expect(fieldOf(() => lcxSwapData(withMin(over), opts)), `${kind} ${over}`).toBe('minOut')
                }
            }
        })

        it('C1 imzalanan degere (quote.minimumAmount) uygulanir: blok.minOut yuksek olsa da gevsek minimumAmount reddedilir', () => {
            const data = mutated((d) => {
                d.quote.output.minimumAmount = '1992335' // tabanin (1992336) bir alti
                d.stablecoin.minOut = '1996340' // blok sikidir, ama imzalanan o degil
            }, stableQuote)
            expect(fieldOf(() => lcxSwapData(data, USDC_USDT))).toBe('minOut')
            const rwa = mutated((d) => {
                d.quote.output.minimumAmount = '510711' // taban 510712
                d.rwa.minOut = '510712'
            }, rwaQuote)
            expect(fieldOf(() => lcxSwapData(rwa, USDC_TSLA))).toBe('minOut')
        })

        it('lcxQuote.slippageBps ve minOut HER turde quote un degerleri: blok dusuk kayma / yuksek minOut tasisa da', () => {
            for (const [, fixture, opts, blockName] of KIND_ROWS) {
                if (blockName === null) continue
                const data = mutated((d) => {
                    d[blockName].slippageBps = 7
                    d[blockName].minOut = String(BigInt(d.quote.output.minimumAmount) + 3n)
                }, fixture)
                const out = lcxSwapData(data, opts)
                expect(out.lcxQuote.slippageBps).toBe(fixture.data.quote.slippageBps)
                expect(out.lcxQuote.minOut).toBe(fixture.data.quote.output.minimumAmount)
                expect(out.minimumReceived).toBe(formatUnits(fixture.data.quote.output.minimumAmount, opts.outDecimals))
            }
        })
    })

    // T10 ile is bolumu (client.test.js "sekil bozuksa yeniden teklif yok"): oturtma dongusu bozuk sekli yok sayar (tek cagri); gevsek
    // ilk cevabi imzaya hazir hale getirmemek lcxSwapData'nin isidir. Sunucumuz LCX data'sini aynen gecirir: tek koruma bu kural.
    describe('sekil bozuklugu: dongu atlansa da gevsek ilk cevap kabul edilmez (K3)', () => {
        const NAME = 'stable-base-u100'
        const base = settleDoc.cases[NAME]
        const params = { kind: base.kind, chainId: base.chainId, tokenIn: base.tokenIn, tokenOut: base.tokenOut, amountIn: base.amountIn, slippageBps: base.userBps }
        const serve = (mutate) =>
            vi.fn(async (_url, init) => {
                const sent = JSON.parse(init.body)
                const d = settleBody('014')
                mutate(d)
                return { status: 200, ok: true, json: async () => ({ success: true, kind: sent.kind, data: d }) }
            })
        const ROWS = [
            ['blok kaymasi dize', (d) => (d.stablecoin.slippageBps = '69'), 'stablecoin.slippageBps'],
            ['blok kaymasi us gosterimli dize', (d) => (d.stablecoin.slippageBps = '6.9e1'), 'stablecoin.slippageBps'],
            ['blok kaymasi hex dize', (d) => (d.stablecoin.slippageBps = '0x45'), 'stablecoin.slippageBps'],
            ['quote kaymasi dize', (d) => (d.quote.slippageBps = '100'), 'slippageBps'],
            ['quote kaymasi bosluklu dize', (d) => (d.quote.slippageBps = ' 100 '), 'slippageBps'],
        ]

        it.each(ROWS)('%s: fetchLcxQuote TEK cagri yapar, lcxSwapData bad_quote verir', async (_ad, mutate, field) => {
            _resetLcxCaches()
            const fetchImpl = serve(mutate)
            const data = await fetchLcxQuote(params, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1) // yeniden teklif yok: gevsek ilk cevap tek eldeki
            expect(fieldOf(() => lcxSwapData(data, settleOpts(NAME)))).toBe(field)
        })

        it('pozitif kontrol: ayni govde SAYI tipli ise iki cagri [100, 69] ve oturmus 995003685 kabul edilir', async () => {
            _resetLcxCaches()
            const sent = []
            const fetchImpl = vi.fn(async (_url, init) => {
                const asked = JSON.parse(init.body).slippageBps
                sent.push(asked)
                return { status: 200, ok: true, json: async () => ({ success: true, kind: base.kind, data: settleBody(base.tape[String(asked)]) }) }
            })
            const data = await fetchLcxQuote(params, { fetchImpl })
            expect(sent).toEqual([100, 69])
            const out = lcxSwapData(data, settleOpts(NAME))
            expect(out.lcxQuote.minOut).toBe('995003685')
            expect(out.lcxQuote.slippageBps).toBe(69)
        })
    })

    describe('routeHops ve usdIn', () => {
        const hopList = (n) => Array.from({ length: n }, () => ({}))

        it('routeHops = routes[].hops toplami; usdIn = quote.usdValueIn (kayitli: usdc-weth 1, eth-usdc 2, iki rotali 251 = 3, 091 = 2)', () => {
            expect(lcxSwapData(dataOf(usdcWeth), USDC_WETH).lcxQuote).toMatchObject({ routeHops: 1, usdIn: 2 })
            expect(lcxSwapData(dataOf(ethUsdc), ETH_USDC).lcxQuote).toMatchObject({ routeHops: 2, usdIn: 1.8059047139620898 })
            expect(settleBody('251').quote.routes.map((r) => r.hops.length)).toEqual([1, 2])
            expect(lcxSwapData(settleBody('251'), settleOpts('rwa-slvon-bsc-buy-u50')).lcxQuote.routeHops).toBe(3)
            expect(lcxSwapData(settleBody('091'), settleOpts('rwa-nvdac-sell-u100-closed')).lcxQuote.routeHops).toBe(2)
        })

        it('gecersiz routes -> null ve ASLA firlatmaz: yok / null / dizge / bos / hops dizi degil / bos hops / 65 sicrama / 33+32', () => {
            const cases = [
                [undefined, null],
                [null, null],
                ['x', null],
                [[], null],
                [[{ hops: 'x' }], null],
                [[{}], null],
                [[null], null],
                [[{ hops: [] }], null],
                [[{ hops: hopList(65) }], null],
                [[{ hops: hopList(33) }, { hops: hopList(32) }], null],
                [[{ hops: hopList(3) }, { hops: 'x' }], null],
                [[{ hops: hopList(64) }], 64],
                [[{ hops: hopList(40) }, { hops: hopList(24) }], 64],
                [[{ hops: hopList(1) }], 1],
            ]
            for (const [routes, want] of cases) {
                const d = dataOf(ethUsdc)
                if (routes === undefined) delete d.quote.routes
                else d.quote.routes = routes
                expect(lcxSwapData(d, ETH_USDC).lcxQuote.routeHops, JSON.stringify(routes)?.slice(0, 60)).toBe(want)
            }
        })

        it('routes tasimayan gercek girdiler (blok olmayan swap govdesi ve altin dosya bicimi) null alir, firlatmaz', () => {
            const d = dataOf(ethUsdc)
            delete d.quote.routes
            delete d.quote.usdValueIn
            expect(lcxSwapData(d, ETH_USDC).lcxQuote).toMatchObject({ routeHops: null, usdIn: null })
        })

        it('usdIn: sonlu ve >= 0 degilse null (yok, dize, NaN, Infinity, negatif, null); 0 gecerli', () => {
            const cases = [
                [undefined, null],
                ['2', null],
                [NaN, null],
                [Infinity, null],
                [-0.01, null],
                [null, null],
                [0, 0],
                [250000, 250000],
            ]
            for (const [value, want] of cases) {
                const d = dataOf(ethUsdc)
                if (value === undefined) delete d.quote.usdValueIn
                else d.quote.usdValueIn = value
                expect(lcxSwapData(d, ETH_USDC).lcxQuote.usdIn, String(value)).toBe(want)
            }
        })

        it('LCX_ROUTE_HOPS_MAX 64 ve gas.js LCX_GAS_MAX_HOPS ile ESIT (iki ust sinir ayrilmasin)', () => {
            expect(LCX_ROUTE_HOPS_MAX).toBe(64)
            expect(LCX_ROUTE_HOPS_MAX).toBe(LCX_GAS_MAX_HOPS)
        })
    })

    describe('tolerans satiri: min(kullanicinin yuzdesi, B / 100); yuzde sayi degilse B / 100', () => {
        it('stable (B 30, kullanici %0,5) -> "0.30%"; kullanici yuzdesi B den dusukse o gorunur', () => {
            expect(lcxSwapData(dataOf(stableQuote), USDC_USDT).slippageTolerance).toBe('0.30%')
            expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: 0.2, slippageBps: 50 }).slippageTolerance).toBe('0.20%')
            expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: '0.2', slippageBps: 50 }).slippageTolerance).toBe('0.20%')
            expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: 0.3, slippageBps: 30 }).slippageTolerance).toBe('0.30%')
        })

        it('slippagePercent null / bos dize / sayi degil -> B / 100 (bugunku geri donus)', () => {
            for (const pct of [null, '', 'abc', undefined, NaN, Infinity]) {
                expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: pct }).slippageTolerance, String(pct)).toBe('0.30%')
            }
        })

        it('kullanici yuzdesi B den GENISSE (stable B 30): satir B yi gosterir, zorlanan en az ciktidan gevsek tolerans yazilmaz', () => {
            expect(lcxSwapData(dataOf(stableQuote), { ...USDC_USDT, slippagePercent: 5, slippageBps: 500 }).slippageTolerance).toBe('0.30%')
        })
    })

    describe('kayitli oturmus zincirler (anla/probe-b/raw): son govde -> gercek lcxSwapData', () => {
        // [vaka, son govde dosyasi, B, minOut, amountOut, quoteId, routeHops, usdIn, tolerans, minimumReceived]
        const FINALS = [
            ['stable-base-u100', '017', 69, '995003685', '1001916912', 'q_e9e22875789c80eb2b213dea2f6517a0', 1, 1000, '0.69%', '995.003685'],
            ['stable-eth-u100', '053', 58, '995079128', '1000884257', 'q_ea9cbf01947f006fac0ac44e37421a68', 1, 1000, '0.58%', '995.079128'],
            ['stable-eur-base-u50', '213', 48, '911687409', '916084616', 'q_78b907cc7c377b2da02cad72126fad49', 1, 1000, '0.48%', '911.687409'],
            ['rwa-nvdac-buy-u300', '075', 99, '64788731', '65436553', 'q_bd62fb4a351bd3cabf1e92315c12bebc', 1, 100, '0.99%', '0.64788731'],
            ['rwa-nvdac-buy-u100', '070', 98, '64795274', '65436553', 'q_71b03f9de0c834ffb5b767004addede9', 1, 100, '0.98%', '0.64795274'],
            ['rwa-slvon-bsc-buy-u50', '254', 43, '2504444246120772043', '2515259863533968106', 'q_2700af33460cfd29582d43ac501c6c69', 3, 100, '0.43%', '2.504444246120772043'],
            ['rwa-nvdac-sell-u300', '104', 85, '99003009', '99851749', 'q_4384793d6752f6c24397d370a2d28af9', 1, 99.89167950820064, '0.85%', '99.003009'],
            ['rwa-nvdac-sell-u100-closed', '099', 88, '98973053', '99851749', 'q_15729c28f6f223aeb7a8a74d98c5309b', 1, 99.89167950820064, '0.88%', '98.973053'],
            ['rwa-himsc-unref-buy-u2000', '115', 200, '629179940', '642020347', 'q_c258d38888d11ad58c80dbc503abce55', 1, 100, '2.00%', '6.2917994'],
        ]

        it('tablo fiksturun dokuz vakasini kapsar', () => {
            expect(FINALS.map((row) => row[0]).sort()).toEqual(Object.keys(settleDoc.cases).sort())
        })

        it.each(FINALS)('%s (govde %s): B %i, minOut %s', (name, file, B, minOut, amountOut, quoteId, hops, usdIn, tolerance, minimumReceived) => {
            const c = settleDoc.cases[name]
            const out = lcxSwapData(settleBody(file), settleOpts(name))
            expect(out.lcxQuote).toMatchObject({
                kind: c.kind, quoteId, chainId: c.chainId, amountIn: c.amountIn, amountOut, minOut, slippageBps: B, routeHops: hops, usdIn,
            })
            expect(out.slippageTolerance).toBe(tolerance)
            expect(out.minimumReceived).toBe(minimumReceived)
            // imzalanan en az cikti = quote.output.minimumAmount; kullanicinin kaymasiyla C1 tabanindan gevsek degil
            expect(out.lcxQuote.minOut).toBe(settleBody(file).quote.output.minimumAmount)
            const floor = (BigInt(amountOut) * BigInt(10000 - c.userBps)) / 10000n
            expect(BigInt(minOut)).toBeGreaterThanOrEqual(floor)
            expect(B).toBeLessThanOrEqual(c.userBps)
        })

        it('K4: sinir dolmus ama oturmamis (NVDAC satis, kapali pazar, govde 099): quote 88, blok 85 -> 88 / 98973053 KABUL; floorOut un 20212 ham birim altinda', () => {
            const d = settleBody('099')
            expect(d.quote.slippageBps).toBe(88)
            expect(d.rwa.slippageBps).toBe(85)
            expect(d.rwa.minOut).toBe('99003009')
            const out = lcxSwapData(d, settleOpts('rwa-nvdac-sell-u100-closed'))
            expect(out.lcxQuote.slippageBps).toBe(88)
            expect(out.lcxQuote.minOut).toBe('98973053')
            expect(out.minimumReceived).toBe('98.973053')
            // LCX in floorOut kurali uygulanmadi (K14, T20 yok): kayit olarak sabit
            expect(BigInt(d.rwa.floorOut) - BigInt(out.lcxQuote.minOut)).toBe(20212n)
        })

        it('ILK (gevsek) govde 014 tek basina lcxSwapData tan gecer ({ B 100, minOut 991897742 }): oturtma dongusu fetchLcxQuote ta, burada degil', () => {
            const d = settleBody('014')
            expect(d.stablecoin.slippageBps).toBe(69)
            expect(d.stablecoin.minOut).toBe('995003685')
            const out = lcxSwapData(d, settleOpts('stable-base-u100'))
            expect(out.lcxQuote).toMatchObject({ slippageBps: 100, minOut: '991897742' })
        })

        it('referanssiz HIMSC: sunucu 200 yollar, 200 doner; kullanici 2000: B 200 <= 2000 gecer, tolerans "2.00%"', () => {
            const out = lcxSwapData(settleBody('115'), settleOpts('rwa-himsc-unref-buy-u2000'))
            expect(out.lcxQuote.slippageBps).toBe(200)
            expect(out.slippageTolerance).toBe('2.00%')
        })
    })
})
