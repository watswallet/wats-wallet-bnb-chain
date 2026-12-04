// v2 SOZLESME KILIDI, TUKETICI TARAF (referanssiz hisse ozelligi, Gorev 19b). Sunucu testi (server/test/lcxV2Contract.test.js) GERCEK
// denetleyiciden yakaladigi v2 govdelerini (liste, korumali gecen teklifler, her red) server/test/fixtures/lcx/v2-contract.golden.json
// dosyasina yazar; bu dosya AYNI dosyayi eklentinin GERCEK kodundan gecirir: fetchLcxStocks / fetchLcxQuote (ayni fetch dikisi), setLcxStockRows,
// isUnreferencedQuote / parseUnrefGuard / admitUnrefQuote / parseUnrefDisplay, lcxSwapData ve lcxReplyCode. Iki taraf el yazimi ayri
// fikstur kullanirsa sessizce ayrisir (uretimde her referanssiz islem "kullanilamiyor" derdi, canli denemede bulunurdu); burada ayrisma
// bir testin dusmesidir. Ayni kalip: payTokens.test.js sunucu tablosunu okur.
//
// Kural: bu dosya istemcinin gercek bir sunucu govdesini reddettigini ya da yanlis okudugunu gosterirse test egilmez, altin dosya degistirilmez,
// kaynak dosyaya dokunulmaz: kararı hangi tarafin yanlis oldugunu sahip verir.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { LcxRefusalError, fetchLcxStocks, fetchLcxQuote, _resetLcxCaches } from './client.js'
import { lcxSwapData } from './mapQuote.js'
import { LCX_PAY_TOKENS } from './payTokens.js'
import { isUnreferencedQuote, parseUnrefGuard, admitUnrefQuote, parseUnrefDisplay } from './unrefGuard.js'
import { setLcxStockRows, lcxStockRows, _resetLcxStockRows, stockEntry, isLcxStock, isUnreferencedRow, isSellOnlyRow } from '../tokenizedStocks'
import { lcxReplyCode } from '../stocks/engines/lcxEngine'
import { engineErrorKey } from '../stocks/engines/errors'
import en from '../../i18n/locales/en.json'

// Sunucu altin dosyasi: bu test dosyasina gore yol (payTokens.test.js sunucu tablosunu ayni bicimde okur).
const GOLDEN = new URL('../../../../server/test/fixtures/lcx/v2-contract.golden.json', import.meta.url)
const doc = JSON.parse(readFileSync(GOLDEN, 'utf8'))

const API = 'https://api.example.test'
// Sahte Response: yalniz kullanilan yuzey (status + json()). Her cagri govdenin TAZE kopyasini verir (altin belge hic degismez).
const fetchOf = (status, body) => vi.fn(async () => ({ status, ok: status >= 200 && status < 300, json: async () => structuredClone(body) }))

const listSettings = (({ mode, capUsd, sellCapUsd, maxSlippageBps }) => ({ mode, capUsd, sellCapUsd, maxSlippageBps }))(doc.settings)
const sameAddress = (a, b) => a.toLowerCase() === b.toLowerCase()
const stockRow = (chainId, address) => doc.stocks.rows.find((r) => r.chainId === chainId && sameAddress(r.address, address))
const payRow = (chainId, address) => LCX_PAY_TOKENS[chainId].find((r) => r.native !== true && sameAddress(r.address, address))
const unavailable = { ok: false, code: 'LCX_UNAVAILABLE' }
// Referansli LCX katalog satirinin 16 anahtari (tokenizedStocks.unref.test.js REFERENCED_KEYS ile ayni; sirali).
const REFERENCED_KEYS = [
    'address', 'chainId', 'coingeckoId', 'decimals', 'image', 'isin', 'issuer', 'marketHours', 'marketOpen', 'name',
    'priceUpdatedAt', 'priceUsd', 'scaled', 'source', 'symbol', 'underlying',
]

beforeEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_API_URL', API)
    _resetLcxCaches()
    _resetLcxStockRows()
})

afterEach(() => {
    vi.unstubAllEnvs()
    _resetLcxStockRows()
})

describe('altin dosya', () => {
    it('beklenen yapi: ayarlar, v2 liste, dort gecen teklif, on uc red', () => {
        expect(doc.capturedFrom).toBe('lcxV2Contract.test.js')
        expect(Object.keys(doc)).toEqual(['capturedFrom', 'settings', 'stocks', 'quotes', 'refusals'])
        expect(Object.keys(doc.quotes)).toEqual(['buyPass', 'sellPass', 'sellWarn', 'sellNoMarket'])
        expect(Object.keys(doc.refusals)).toEqual([
            'capBuy', 'capSell', 'priceOff', 'cost', 'costUnknown',
            'pausedMode', 'pausedDepth', 'pausedNoMap', 'pausedNotOpen', 'pausedNoBuy', 'pausedLapsed', 'pausedList', 'pausedMarketPrice',
        ])
    })
})

describe('liste: fetchLcxStocks + setLcxStockRows', () => {
    it('GET /lcx/stocks?v=2 -> unref belgenin ayarlari, rows belgenin satirlari', async () => {
        const fetchImpl = fetchOf(200, doc.stocks)
        const out = await fetchLcxStocks({ fetchImpl })

        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(fetchImpl.mock.calls[0][0]).toBe(`${API}/lcx/stocks?v=2`)
        expect(doc.stocks.unreferenced).toEqual(listSettings) // sunucu zarfi ile belgenin ayarlari ayni
        expect(out.unref).toEqual(listSettings)
        expect(out.rows).toEqual(doc.stocks.rows)
        expect(out.usEquitiesOpen).toBe(doc.stocks.usEquitiesOpen)
        expect(out.asOf).toBe(doc.stocks.asOf)
    })

    it('her satir: referanssizlar istemci kurallariyla (yalniz indirir, yukseltmez), referanslilar 16 anahtar', async () => {
        const out = await fetchLcxStocks({ fetchImpl: fetchOf(200, doc.stocks) })
        const kept = setLcxStockRows(out.rows, { usEquitiesOpen: out.usEquitiesOpen, asOf: doc.stocks.asOf, now: doc.stocks.asOf, unref: out.unref })

        let unref = 0
        let referenced = 0
        let fullPriced = 0
        let sellOnly = 0
        for (const raw of doc.stocks.rows) {
            const label = `${raw.symbol}@${raw.chainId}`
            const entry = stockEntry(raw.chainId, raw.address)
            if (!isLcxStock(raw.chainId, raw.address)) {
                // Dinamik katmanda degilse YALNIZ statik katalog adresi olabilir (sessizce dusen satir yok).
                expect(entry, `${label}: ne dinamik ne statik`).not.toBeNull()
                expect(entry.source, label).not.toBe('lcx')
                continue
            }
            expect(entry.source, label).toBe('lcx')

            if (raw.referenced === false) {
                unref += 1
                expect(isUnreferencedRow(entry), label).toBe(true)
                expect(entry.priceSource, label).toBe('market')
                // Istemci yalniz indirebilir: sunucu modu ya da sell_only. Dayanak ve saat bilgisi gecerliyse indirme YOK (aciklanamayan indirme sessiz kalmaz).
                expect([raw.mode, 'sell_only'], label).toContain(entry.mode)
                if (typeof raw.underlying === 'string' && typeof raw.marketHours === 'string') expect(entry.mode, label).toBe(raw.mode)
                expect(isSellOnlyRow(entry), label).toBe(entry.mode === 'sell_only')
                if (entry.mode === 'sell_only') sellOnly += 1
                // Gorunen fiyat: yalniz marketUsd (priceUsd sunucuda null); damga unix saniye kalir.
                if (raw.marketUsd !== null) {
                    expect(entry.priceUsd, label).toBe(raw.marketUsd)
                    expect(entry.priceUpdatedAt, label).toBe(raw.marketUpdatedAt)
                    if (entry.mode === 'full') fullPriced += 1
                } else {
                    expect(entry.priceUsd, label).toBeNull()
                }
            } else {
                // `referenced` anahtari olmayan (v1) satir bugunku 16 anahtarli bicimde kalir: anahtar ADLARI sabit listeye esit,
                // referanssiz satirin ek anahtarlari (referenced, mode, priceSource 'market') yok.
                expect('referenced' in raw, label).toBe(false)
                referenced += 1
                expect(Object.keys(entry).sort(), label).toEqual(REFERENCED_KEYS)
                expect(entry, label).not.toHaveProperty('referenced')
                expect(entry, label).not.toHaveProperty('mode')
                expect(entry.priceSource, label).not.toBe('market')
                expect(entry.priceUsd, label).toBe(raw.priceUsd)
            }
        }
        expect(unref).toBeGreaterThan(0)
        expect(referenced).toBeGreaterThan(0)
        expect(fullPriced).toBeGreaterThan(0) // full + marketUsd: priceUsd marketUsd'ye esit
        expect(sellOnly).toBeGreaterThan(0)
        expect(kept).toBe(unref + referenced)
        expect(lcxStockRows()).toHaveLength(kept)
    })

    it('negatif kontrol: unreferenced.capUsd 0 -> unref null ve referanssiz satir hic yuklenmez', async () => {
        const total = doc.stocks.rows.length
        const unrefCount = doc.stocks.rows.filter((r) => r.referenced === false).length
        expect(unrefCount).toBeGreaterThan(0) // kontrol bos degil

        const body = structuredClone(doc.stocks)
        body.unreferenced.capUsd = 0
        const out = await fetchLcxStocks({ fetchImpl: fetchOf(200, body) })
        expect(out.unref).toBeNull()
        expect(out.rows.some((r) => r.referenced === false)).toBe(false)
        expect(out.rows).toHaveLength(total - unrefCount)

        // Ham satirlar (suzulmemis) setLcxStockRows'a verilse de ayar yoksa referanssiz satir kurulmaz.
        setLcxStockRows(doc.stocks.rows, { usEquitiesOpen: out.usEquitiesOpen, asOf: doc.stocks.asOf, now: doc.stocks.asOf, unref: out.unref })
        expect(lcxStockRows().some(isUnreferencedRow)).toBe(false)
    })
})

describe('gecen teklifler: fetchLcxQuote + unrefGuard + lcxSwapData', () => {
    it.each(Object.keys(doc.quotes))('%s: koruma blogu dogrulanir, teklif haritalanir, kabul kaydi 7 alan, gosterim esit', async (name) => {
        const { side, request, status, body } = doc.quotes[name]
        const fetchImpl = fetchOf(status, body)
        const data = await fetchLcxQuote(request, { fetchImpl, v2: true })

        // Ayni fetch dikisi: v2 yolu, POST, govde belgedeki 6 alan.
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(fetchImpl.mock.calls[0][0]).toBe(`${API}/lcx/quote?v=2`)
        expect(fetchImpl.mock.calls[0][1].method).toBe('POST')
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual(request)
        expect(data).toEqual(body.data)

        // Imza kurali + koruma blogu.
        expect(isUnreferencedQuote(data)).toBe(true)
        const guard = parseUnrefGuard(data.guard, { side })
        expect(guard).not.toBeNull()
        expect(guard.capUsd).toBe(side === 'buy' ? doc.settings.capUsd : doc.settings.sellCapUsd)
        expect(guard.maxSlippageBps).toBe(doc.settings.maxSlippageBps)
        expect({ ...guard }).toEqual(body.data.guard) // ayristirma kayipsiz: sunucunun dokuz alani aynen

        // Teklif haritalama: hisse ondaligi belgenin satirindan, stable ondaligi eklenti tablosundan.
        const stockAddress = side === 'buy' ? request.tokenOut : request.tokenIn
        const payAddress = side === 'buy' ? request.tokenIn : request.tokenOut
        const row = stockRow(request.chainId, stockAddress)
        const pay = payRow(request.chainId, payAddress)
        expect(row, 'hisse belgenin listesinde').toBeDefined()
        expect(pay, 'odeme tokeni eklenti tablosunda').toBeDefined()
        const nativeSymbol = LCX_PAY_TOKENS[request.chainId].find((r) => r.native === true).symbol
        const swapData = lcxSwapData(data, {
            kind: 'rwa',
            chainId: request.chainId,
            tokenIn: request.tokenIn,
            tokenOut: request.tokenOut,
            amountIn: request.amountIn,
            inDecimals: side === 'buy' ? pay.decimals : row.decimals,
            outDecimals: side === 'buy' ? row.decimals : pay.decimals,
            slippagePercent: request.slippageBps / 100,
            slippageBps: request.slippageBps,
            nativeSymbol,
        })

        // Kabul: kayit tam yedi anahtar ve teklifin degerleri.
        const admitted = admitUnrefQuote({ data, side, pay, amountIn: request.amountIn, lcxQuote: swapData.lcxQuote })
        expect(admitted.ok).toBe(true)
        expect(Object.keys(admitted.record).sort()).toEqual(['amountIn', 'amountOut', 'capUsd', 'minOut', 'quoteId', 'side', 'slippageBps'])
        expect(admitted.record).toEqual({
            capUsd: guard.capUsd,
            side,
            quoteId: data.quote.quoteId,
            amountIn: request.amountIn,
            amountOut: data.quote.output.amount,
            minOut: data.rwa.minOut,
            slippageBps: data.rwa.slippageBps,
        })
        // Gosterim: pencere tarafi parseUnrefDisplay ile ayni nesneyi geri alir.
        expect(parseUnrefDisplay(admitted.display, { side })).toEqual(admitted.display)
        expect(admitted.display).toEqual({
            side: guard.side, capUsd: guard.capUsd, market: guard.market, devBps: guard.devBps, costBps: guard.costBps, warnings: [...guard.warnings],
        })
        expect(data).toEqual(body.data) // kabul, onbellek nesnesini degistirmez

        // Negatif kontroller (derin KOPYA uzerinde): bozulan blok kapali-basarisiz.
        const admitWith = (edit) => {
            const copy = structuredClone(data)
            edit(copy)
            return admitUnrefQuote({ data: copy, side, pay, amountIn: request.amountIn, lcxQuote: swapData.lcxQuote })
        }
        expect(admitWith((d) => { d.guard.v = 2 })).toEqual(unavailable)
        expect(admitWith((d) => { d.guard.side = side === 'buy' ? 'sell' : 'buy' })).toEqual(unavailable)
        expect(admitWith((d) => { d.guard.capUsd = -1 })).toEqual(unavailable)
        // Blok silinince teklif imza kuralindan hala referanssiz (refDeviationBps sonlu degil): gecerli blok yok -> kullanilamiyor.
        expect(admitWith((d) => { delete d.guard })).toEqual(unavailable)
    })
})

describe('redler: fetchLcxQuote + lcxReplyCode + en metni', () => {
    const ENGINE = {
        capBuy: 'UNREF_CAP',
        capSell: 'UNREF_CAP',
        priceOff: 'UNREF_PRICE_OFF',
        cost: 'UNREF_COST',
        costUnknown: 'UNREF_COST',
        pausedMode: 'UNREF_BUY_PAUSED',
        pausedDepth: 'UNREF_BUY_PAUSED',
        pausedNoMap: 'UNREF_BUY_PAUSED',
        pausedNotOpen: 'UNREF_BUY_PAUSED',
        pausedNoBuy: 'UNREF_BUY_PAUSED',
        pausedLapsed: 'UNREF_BUY_PAUSED',
        pausedList: 'UNREF_BUY_PAUSED',
        pausedMarketPrice: 'UNREF_BUY_PAUSED',
    }
    const textOf = (code) => engineErrorKey(code).split('.').reduce((o, k) => (o === null || typeof o !== 'object' ? undefined : o[k]), en)
    const refuse = async (c) => {
        _resetLcxCaches()
        const fetchImpl = fetchOf(c.status, c.body)
        const err = await fetchLcxQuote(c.request, { fetchImpl, v2: true }).then(() => null, (e) => e)
        expect(fetchImpl.mock.calls[0][0]).toBe(`${API}/lcx/quote?v=2`)
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual(c.request)
        return err
    }

    it('belgede tam on uc red var ve hepsi esleme tablosunda', () => {
        expect(Object.keys(doc.refusals)).toEqual(Object.keys(ENGINE))
    })

    it.each(Object.keys(ENGINE))('%s: LcxRefusalError (kod + ayrinti aynen), motor kodu ve ekran metni', async (name) => {
        const c = doc.refusals[name]
        const err = await refuse(c)
        expect(err).toBeInstanceOf(LcxRefusalError)
        expect(err.code).toBe(c.body.code)
        expect(err.details).toEqual(c.body.details)

        const code = lcxReplyCode({ error: 'x', code: 'LCX_REFUSED', lcxCode: err.code, lcxDetails: err.details })
        expect(code).toBe(ENGINE[name])
        // Metin anahtari kodun KENDI anahtari (bilinmeyen kodun UNKNOWN metnine dusmesi burada yakalanir).
        expect(engineErrorKey(code)).toBe('stockTrade.error.' + code)
        const text = textOf(code)
        expect(typeof text, `en stockTrade.error.${code}`).toBe('string')
        expect(text.trim(), `en stockTrade.error.${code}`).not.toBe('')
    })

    it('tavan redleri: fillsUpTo ham tam sayi dizesi, maxUsd o dunyanin tavani', async () => {
        const buy = doc.refusals.capBuy
        const sell = doc.refusals.capSell
        // Her red TEK kez istenir (durum basina bir cagri).
        const buyErr = await refuse(buy)
        const sellErr = await refuse(sell)
        for (const err of [buyErr, sellErr]) {
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.details.fillsUpTo).toMatch(/^[0-9]+$/)
            expect(Number.isInteger(err.details.maxUsd)).toBe(true)
        }
        expect(buyErr.details.maxUsd).toBe(doc.settings.capUsd)
        expect(sellErr.details.maxUsd).toBe(sell.worldSettings.sellCapUsd)

        // Anlamsal tutarlilik: alimda fillsUpTo tam tavan (maxUsd x stable ondaligi), satimda istenen hisse tutarindan az.
        const stable = payRow(buy.request.chainId, buy.request.tokenIn)
        expect(BigInt(buy.body.details.fillsUpTo)).toBe(BigInt(buy.body.details.maxUsd) * 10n ** BigInt(stable.decimals))
        expect(BigInt(sell.body.details.fillsUpTo)).toBeLessThan(BigInt(sell.request.amountIn))
    })
})
