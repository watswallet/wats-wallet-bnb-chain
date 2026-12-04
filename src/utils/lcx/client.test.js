import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
    LCX_TIMEOUT_MS,
    SETTLE_MAX_REQUOTES,
    SETTLE_BUDGET_MS,
    SETTLE_MIN_REQUOTE_MS,
    LcxUnavailableError,
    LcxRefusalError,
    fetchLcxQuote,
    fetchLcxBuild,
    fetchLcxStablecoins,
    fetchLcxStocks,
    evictLcxQuote,
    evictLcxStablecoins,
    _resetLcxCaches,
} from './client.js'
import { LCX_NATIVE } from './routerGuard.js'
import quoteEthUsdc from './fixtures/quote-base-eth-usdc.json'
import stablecoinsFixture from './fixtures/stablecoins.json'
import buildEthUsdc from './fixtures/build-base-eth-usdc.json'
import settleDoc from './fixtures/settle-bodies.json'
import { lcxSwapData } from './mapQuote.js'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2'
const ROUTER = '0x0000000000b1ae06c96aB73FF4360d7AeAaB56F0'
const RECIPIENT = '0x1111111111111111111111111111111111111111'

const QUOTE_PARAMS = Object.freeze({
    kind: 'swap',
    chainId: 8453,
    tokenIn: LCX_NATIVE,
    tokenOut: USDC,
    amountIn: '1000000000000000',
    slippageBps: 50,
})
const BUILD_PARAMS = Object.freeze({ kind: 'swap', quoteId: 'q_abc', recipient: RECIPIENT, slippageBps: 50 })

const BUILD_BODY = {
    success: true,
    tx: { to: ROUTER, data: '0xfc54261d00', value: '1000000000000000' },
    approval: null,
}

// Sahte Response: yalniz kullanilan yuzey (status + json()).
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body })
const notJson = (status) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
        throw new SyntaxError('Unexpected token < in JSON')
    },
})
const quoteOk = () => reply(200, { success: true, kind: 'swap', data: quoteEthUsdc.data })
const unavailable503 = (reason) => reply(503, { success: false, code: 'lcx_unavailable', reason })
const networkFail = async () => {
    throw new TypeError('Failed to fetch')
}
// Her cagriya sirayla bir yanit verir.
const fetchOf = (...responses) => {
    const fn = vi.fn()
    for (const r of responses) fn.mockImplementationOnce(async () => r)
    return fn
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_API_URL', 'https://api.example.test')
    _resetLcxCaches()
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
})

describe('hata siniflari', () => {
    it('LcxUnavailableError reason tasir', () => {
        const e = new LcxUnavailableError('timeout')
        expect(e).toBeInstanceOf(Error)
        expect(e.name).toBe('LcxUnavailableError')
        expect(e.reason).toBe('timeout')
    })

    it('LcxRefusalError code ve details tasir', () => {
        const e = new LcxRefusalError('off_peg', { parDeviationBps: 120 })
        expect(e).toBeInstanceOf(Error)
        expect(e.name).toBe('LcxRefusalError')
        expect(e.code).toBe('off_peg')
        expect(e.details).toEqual({ parDeviationBps: 120 })
    })

    it('iki sinif birbirinin altsinifi degil: yedege dusme ve red ayri yakalanir', () => {
        expect(new LcxUnavailableError('network')).not.toBeInstanceOf(LcxRefusalError)
        expect(new LcxRefusalError('x')).not.toBeInstanceOf(LcxUnavailableError)
    })
})

describe('LCX_TIMEOUT_MS', () => {
    it('teklif ve build 6000 ms, liste uclari 5000 ms (sunucunun 4000 ms sinirindan uzun)', () => {
        expect(LCX_TIMEOUT_MS).toEqual({ call: 6000, list: 5000 })
    })

    it('donmus: calisma aninda degistirilemez', () => {
        expect(Object.isFrozen(LCX_TIMEOUT_MS)).toBe(true)
        try {
            LCX_TIMEOUT_MS.call = 1
        } catch {
            // kati kipte TypeError firlar; gevsek kipte atama sessizce yok sayilir: ikisinde de deger degismez
        }
        expect(LCX_TIMEOUT_MS.call).toBe(6000)
        expect(LCX_TIMEOUT_MS.list).toBe(5000)
    })
})

describe('fetchLcxQuote', () => {
    it('POST {VITE_API_URL}/lcx/quote, govde YALNIZ 6 alan, 200 -> data', async () => {
        const fetchImpl = fetchOf(quoteOk())
        const data = await fetchLcxQuote({ ...QUOTE_PARAMS, ekstra: 'sizmamali', apiKey: 'x' }, { fetchImpl })
        expect(data).toEqual(quoteEthUsdc.data)
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('https://api.example.test/lcx/quote')
        expect(init.method).toBe('POST')
        expect(init.headers['Content-Type']).toBe('application/json')
        expect(JSON.parse(init.body)).toEqual(QUOTE_PARAMS)
        expect(Object.keys(JSON.parse(init.body)).sort()).toEqual([
            'amountIn',
            'chainId',
            'kind',
            'slippageBps',
            'tokenIn',
            'tokenOut',
        ])
    })

    it('VITE_API_URL yoksa varsayilan http://localhost:8000; sondaki egik cizgi tekrarlanmaz', async () => {
        vi.stubEnv('VITE_API_URL', '')
        const f1 = fetchOf(quoteOk())
        await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f1 })
        expect(f1.mock.calls[0][0]).toBe('http://localhost:8000/lcx/quote')

        _resetLcxCaches()
        vi.stubEnv('VITE_API_URL', 'https://api.example.test/')
        const f2 = fetchOf(quoteOk())
        await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f2 })
        expect(f2.mock.calls[0][0]).toBe('https://api.example.test/lcx/quote')
    })

    it('bigint amountIn ondalik dizge olarak gonderilir', async () => {
        const fetchImpl = fetchOf(quoteOk())
        await fetchLcxQuote({ ...QUOTE_PARAMS, amountIn: 1000000000000000n }, { fetchImpl })
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body).amountIn).toBe('1000000000000000')
    })

    it('fetchImpl verilmezse global fetch kullanilir', async () => {
        const globalFetch = vi.fn(async () => quoteOk())
        vi.stubGlobal('fetch', globalFetch)
        try {
            await fetchLcxQuote(QUOTE_PARAMS)
            expect(globalFetch).toHaveBeenCalledTimes(1)
        } finally {
            vi.unstubAllGlobals()
        }
    })

    describe('v2 secenegi (referanssiz hisseler)', () => {
        it('{ v2: true } -> POST {VITE_API_URL}/lcx/quote?v=2; govde yine YALNIZ 6 alan', async () => {
            const fetchImpl = fetchOf(quoteOk())
            const data = await fetchLcxQuote({ ...QUOTE_PARAMS, ekstra: 'sizmamali' }, { fetchImpl, v2: true })
            expect(data).toEqual(quoteEthUsdc.data)
            const [url, init] = fetchImpl.mock.calls[0]
            expect(url).toBe('https://api.example.test/lcx/quote?v=2')
            expect(init.method).toBe('POST')
            expect(JSON.parse(init.body)).toEqual(QUOTE_PARAMS)
            expect(Object.keys(JSON.parse(init.body)).sort()).toEqual([
                'amountIn',
                'chainId',
                'kind',
                'slippageBps',
                'tokenIn',
                'tokenOut',
            ])
        })

        it('v2 yalniz tam true ile secilir: false, undefined, "true", 1 -> /lcx/quote (v2 yok)', async () => {
            for (const v2 of [false, undefined, 'true', 1]) {
                _resetLcxCaches()
                const fetchImpl = fetchOf(quoteOk())
                await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl, v2 })
                expect(fetchImpl.mock.calls[0][0], String(v2)).toBe('https://api.example.test/lcx/quote')
            }
        })

        it('onbellek anahtari ayni: v1 sonra v2 (ya da tersi) ayni parametre -> fetchImpl bir kez', async () => {
            const f1 = fetchOf(quoteOk())
            const a = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f1 })
            const b = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f1, v2: true })
            expect(f1).toHaveBeenCalledTimes(1)
            expect(b).toBe(a)

            _resetLcxCaches()
            const f2 = fetchOf(quoteOk())
            const c = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f2, v2: true })
            const d = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: f2 })
            expect(f2).toHaveBeenCalledTimes(1)
            expect(d).toBe(c)
        })

        it('v2 teklifinin reddi (422 unref_cap) LcxRefusalError olarak details ile gecer', async () => {
            const details = { maxUsd: 1000, fillsUpTo: '1000000000' }
            const body = { success: false, code: 'unref_cap', details }
            const err = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(422, body)), v2: true }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.code).toBe('unref_cap')
            expect(err.details).toEqual(details)
        })
    })

    describe('ulasilamazlik -> LcxUnavailableError', () => {
        it('503 lcx_unavailable: reason sunucudan gecer', async () => {
            for (const reason of ['disabled', 'quota_exceeded', 'auth', 'upstream_5xx', 'timeout', 'network']) {
                await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(unavailable503(reason)) })).rejects.toMatchObject({
                    name: 'LcxUnavailableError',
                    reason,
                })
            }
        })

        it('429 (bizim IP limiter): rate_limited', async () => {
            const body = { success: false, code: 'lcx_unavailable', reason: 'rate_limited' }
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(429, body)) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'rate_limited',
            })
        })

        it('429 govdesi JSON degilse de rate_limited', async () => {
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(notJson(429)) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'rate_limited',
            })
        })

        it('503 govdesi JSON degil ya da reason yok -> upstream_5xx', async () => {
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(notJson(503)) })).rejects.toMatchObject({
                reason: 'upstream_5xx',
            })
            await expect(
                fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(503, { success: false })) }),
            ).rejects.toMatchObject({ reason: 'upstream_5xx' })
        })

        it('baska durum kodlari (500, 502, 401, 404, 413, 302) -> upstream_5xx', async () => {
            for (const status of [500, 502, 401, 404, 413, 302]) {
                _resetLcxCaches()
                await expect(
                    fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(status, { success: false, code: 'x' })) }),
                ).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'upstream_5xx' })
            }
        })

        it('200 ama JSON degil -> upstream_5xx', async () => {
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(notJson(200)) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'upstream_5xx',
            })
        })

        it('200 ama success:true degil / data yok -> upstream_5xx', async () => {
            for (const body of [
                { success: false, data: quoteEthUsdc.data },
                { data: quoteEthUsdc.data },
                { success: true },
                { success: true, data: null },
                { success: true, data: 'x' },
                null,
                [],
            ]) {
                await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(200, body)) })).rejects.toMatchObject({
                    name: 'LcxUnavailableError',
                    reason: 'upstream_5xx',
                })
            }
        })

        it('red durum kodunda ama govde bicimi bozuk -> upstream_5xx (kod yok, RED sayilmaz)', async () => {
            for (const body of [{ success: false }, { success: true, code: 'x' }, { success: false, code: 5 }, null]) {
                await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(409, body)) })).rejects.toMatchObject({
                    name: 'LcxUnavailableError',
                    reason: 'upstream_5xx',
                })
            }
        })

        it('fetch reddi -> network', async () => {
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: vi.fn(networkFail) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'network',
            })
        })

        it('6000 ms icinde yanit gelmezse timeout (5999 ms de beklenir, 6000 de dusurur)', async () => {
            let signal
            const fetchImpl = vi.fn((_url, init) => {
                signal = init.signal
                return new Promise(() => {})
            })
            let settled = false
            const p = fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            p.catch(() => {}).finally(() => {
                settled = true
            })
            await vi.advanceTimersByTimeAsync(5999)
            expect(settled).toBe(false)
            expect(signal.aborted).toBe(false)
            const assertion = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(1)
            await assertion
            expect(signal.aborted).toBe(true)
        })

        it('govde okunurken asilan sure de timeout (baslik geldi, govde gelmedi)', async () => {
            const fetchImpl = vi.fn(async () => ({ status: 200, ok: true, json: () => new Promise(() => {}) }))
            const p = fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            const assertion = expect(p).rejects.toMatchObject({ reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(6000)
            await assertion
        })

        it('zaman asimi sayaci basarida ve hatada temizlenir (sizinti yok)', async () => {
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(quoteOk()) })
            expect(vi.getTimerCount()).toBe(0)
            await expect(
                fetchLcxQuote({ ...QUOTE_PARAMS, amountIn: '2' }, { fetchImpl: fetchOf(unavailable503('auth')) }),
            ).rejects.toBeInstanceOf(LcxUnavailableError)
            expect(vi.getTimerCount()).toBe(0)
        })
    })

    describe('red -> LcxRefusalError', () => {
        it('409 off_peg: code ve details gecer', async () => {
            const details = { parDeviationBps: 120, maxParDeviationBps: 50 }
            const body = { success: false, code: 'off_peg', details }
            const err = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(409, body)) }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.code).toBe('off_peg')
            expect(err.details).toEqual(details)
        })

        it('422 below_tolerance: details.marketOpen false (falsy deger) kaybolmadan gecer (kapali piyasa metni bunu okur)', async () => {
            const details = { refusalReason: 'below_tolerance', refDeviationBps: -109.93, marketOpen: false }
            const body = { success: false, code: 'below_tolerance', details }
            const err = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(422, body)) }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.code).toBe('below_tolerance')
            expect(err.details).toEqual(details)
            expect(err.details.marketOpen).toBe(false)
        })

        it.each([400, 409, 410, 422])('%i durumu RED sayilir', async (status) => {
            const body = { success: false, code: 'use_rwa', details: {} }
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(status, body)) })).rejects.toMatchObject({
                name: 'LcxRefusalError',
                code: 'use_rwa',
                details: {},
            })
        })

        it('400 bad_request { field }: red olarak, field details icinde', async () => {
            const body = { success: false, code: 'bad_request', field: 'amountIn' }
            const err = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: fetchOf(reply(400, body)) }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.code).toBe('bad_request')
            expect(err.details).toEqual({ field: 'amountIn' })
        })

        it('details yoksa undefined (hata kodu yine gecer)', async () => {
            const err = await fetchLcxQuote(QUOTE_PARAMS, {
                fetchImpl: fetchOf(reply(422, { success: false, code: 'no_route' })),
            }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxRefusalError)
            expect(err.code).toBe('no_route')
            expect(err.details).toBeUndefined()
        })
    })

    describe('onbellek (18 000 ms, anahtar: tum teklif parametreleri)', () => {
        it('ayni arguman 18 000 ms icinde fetch e gitmez; 18 001 ms de gider', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            const a = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await vi.advanceTimersByTimeAsync(17999)
            const b = await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            expect(b).toEqual(a)
            await vi.advanceTimersByTimeAsync(1) // 18 000 ms
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            await vi.advanceTimersByTimeAsync(1) // 18 001 ms
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('yenilenen girdinin suresi yeniden 18 000 ms sayilir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await vi.advanceTimersByTimeAsync(18001)
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await vi.advanceTimersByTimeAsync(10000)
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it.each([
            ['amountIn', { amountIn: '2000000000000000' }],
            ['kind', { kind: 'stable' }],
            ['chainId', { chainId: 10 }],
            ['tokenIn', { tokenIn: USDT }],
            ['tokenOut', { tokenOut: USDT }],
            ['slippageBps', { slippageBps: 100 }],
        ])('farkli %s fetch e gider', async (_ad, fark) => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await fetchLcxQuote({ ...QUOTE_PARAMS, ...fark }, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('adres harf buyuklugu farki ayni teklif sayilir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await fetchLcxQuote({ ...QUOTE_PARAMS, tokenOut: USDC.toLowerCase() }, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
        })

        it('basarisiz yanit (503, red, ag, bozuk) onbellege YAZILMAZ', async () => {
            const fetchImpl = vi
                .fn()
                .mockImplementationOnce(async () => unavailable503('upstream_5xx'))
                .mockImplementationOnce(async () => reply(409, { success: false, code: 'off_peg', details: {} }))
                .mockImplementationOnce(networkFail)
                .mockImplementationOnce(async () => notJson(200))
                .mockImplementationOnce(async () => quoteOk())
            for (let i = 0; i < 4; i += 1) {
                await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })).rejects.toBeDefined()
            }
            await expect(fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })).resolves.toEqual(quoteEthUsdc.data)
            expect(fetchImpl).toHaveBeenCalledTimes(5)
        })

        it('enjekte edilen now kullanilir (sahte saat)', async () => {
            let t = 1_000_000
            const now = () => t
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl, now })
            t += 18000
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl, now })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            t += 1
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl, now })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('_resetLcxCaches teklif onbellegini bosaltir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            _resetLcxCaches()
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        // R27: yurutmede LCX_REQUOTE alinca arka plan bu girdiyi siler; yoksa ekranin yeniden teklifi bayat teklifi alir.
        it('evictLcxQuote YALNIZ o anahtari siler: baska teklif ve build onbellegi kalir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            const baska = { ...QUOTE_PARAMS, amountIn: '2000000000000000' }
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            await fetchLcxQuote(baska, { fetchImpl })
            const buildFetch = fetchOf(reply(200, BUILD_BODY))
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
            expect(fetchImpl).toHaveBeenCalledTimes(2)

            evictLcxQuote(QUOTE_PARAMS)

            await fetchLcxQuote(baska, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2) // baska girdi hala onbellekte
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
            expect(buildFetch).toHaveBeenCalledTimes(1) // build onbellegine dokunulmadi
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(3) // silinen girdi yeniden sunucuya gitti
        })

        it('evictLcxQuote fetchLcxQuote ile AYNI anahtari kullanir: bigint tutar ve adres harf buyuklugu farki ayni girdidir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            evictLcxQuote({ ...QUOTE_PARAMS, tokenIn: LCX_NATIVE.toUpperCase().replace('0X', '0x'), tokenOut: USDC.toLowerCase(), amountIn: 1000000000000000n })
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('evictLcxQuote: kind, zincir, tutar, kayma ya da token farkliysa o girdi SILINMEZ; olmayan girdi hata vermez', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            for (const fark of [{ kind: 'stable' }, { chainId: 1 }, { amountIn: '1' }, { slippageBps: 100 }, { tokenOut: USDT }]) {
                expect(() => evictLcxQuote({ ...QUOTE_PARAMS, ...fark })).not.toThrow()
            }
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
        })

        it('onbellek sinirsiz buyumez: cok sayida farkli teklifte eski girdiler atilir', async () => {
            const fetchImpl = vi.fn(async () => quoteOk())
            for (let i = 1; i <= 200; i += 1) {
                await fetchLcxQuote({ ...QUOTE_PARAMS, amountIn: String(i) }, { fetchImpl })
            }
            expect(fetchImpl).toHaveBeenCalledTimes(200)
            // En yeni girdi hala onbellekte, en eski atilmis.
            await fetchLcxQuote({ ...QUOTE_PARAMS, amountIn: '200' }, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(200)
            await fetchLcxQuote({ ...QUOTE_PARAMS, amountIn: '1' }, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(201)
        })
    })
})

// --- Oturtma dongusu (T10, spec 4.2.1): kayitli LCX cevaplariyla --------------------------------------------------

// fikstur: anla/probe-b/raw/ icindeki 18 kayitli LCX cevabi + vaka basina bant (istenen bps -> cevap dosyasi)
const settleCases = settleDoc.cases
const settleBody = (file) => structuredClone(settleDoc.bodies[file].data)
const settleParams = (c) => ({ kind: c.kind, chainId: c.chainId, tokenIn: c.tokenIn, tokenOut: c.tokenOut, amountIn: c.amountIn, slippageBps: c.userBps })
const settleMapOpts = (c) => ({
    kind: c.kind,
    chainId: c.chainId,
    tokenIn: c.tokenIn,
    tokenOut: c.tokenOut,
    amountIn: c.amountIn,
    inDecimals: c.inDecimals,
    outDecimals: c.outDecimals,
    slippagePercent: c.userBps / 100,
    slippageBps: c.userBps,
    nativeSymbol: 'ETH',
})

// Sahte sunucu bandi: istek govdesindeki slippageBps'e bakip bandin govdesini dondurur; sunucu kiskaci varsa (referanssiz satir:
// min(S, 200)) bant anahtari min(gonderilen, serverClampBps)'tir. Bantta olmayan deger istenirse FIRLATMAZ (call() firlatani
// 'network' sayar ve test yanlis yerde duser): `misses`'e yazar ve 500 doner; her test `misses`'in bos oldugunu dogrular.
// `delays[n]` n'inci cagrinin cevap suresidir (ms, setTimeout ile); 'hang' hic cevap vermez.
function tapeServer(c, { delays = [] } = {}) {
    const calls = []
    const misses = []
    const fetchImpl = vi.fn(async (_url, init) => {
        const n = calls.length
        const sent = JSON.parse(init.body)
        const asked = c.serverClampBps ? Math.min(sent.slippageBps, c.serverClampBps) : sent.slippageBps
        calls.push({ sent: sent.slippageBps, asked })
        const file = c.tape[String(asked)]
        if (delays[n] === 'hang') await new Promise(() => {})
        else if (delays[n]) await new Promise((resolve) => setTimeout(resolve, delays[n]))
        if (!file) {
            misses.push(asked)
            return reply(500, { success: false })
        }
        return reply(200, { success: true, kind: sent.kind, data: settleBody(file) })
    })
    return { fetchImpl, calls, misses }
}

// Beklenen (spec 4.2.3, kayitli dosyalardan yeniden hesap): LCX'e giden bps dizisi, son cevabin dosya no'su ve quoteId'si,
// 'lcx settle' uyarisi sayisi (yalniz kapali pazar satisi sinir dolup oturmadan kabul edilir: K4).
const SETTLE_EXPECT = {
    'stable-base-u100': { sent: [100, 69], final: '017', quoteId: 'q_e9e22875789c80eb2b213dea2f6517a0', warns: 0 },
    'stable-eth-u100': { sent: [100, 58], final: '053', quoteId: 'q_ea9cbf01947f006fac0ac44e37421a68', warns: 0 },
    'stable-eur-base-u50': { sent: [50, 48], final: '213', quoteId: 'q_78b907cc7c377b2da02cad72126fad49', warns: 0 },
    'rwa-nvdac-buy-u300': { sent: [300, 99], final: '075', quoteId: 'q_bd62fb4a351bd3cabf1e92315c12bebc', warns: 0 },
    'rwa-nvdac-buy-u100': { sent: [100, 98], final: '070', quoteId: 'q_71b03f9de0c834ffb5b767004addede9', warns: 0 },
    'rwa-slvon-bsc-buy-u50': { sent: [50, 43], final: '254', quoteId: 'q_2700af33460cfd29582d43ac501c6c69', warns: 0 },
    'rwa-nvdac-sell-u300': { sent: [300, 88, 85], final: '104', quoteId: 'q_4384793d6752f6c24397d370a2d28af9', warns: 0 },
    'rwa-nvdac-sell-u100-closed': { sent: [100, 91, 88], final: '099', quoteId: 'q_15729c28f6f223aeb7a8a74d98c5309b', warns: 1 },
    'rwa-himsc-unref-buy-u2000': { sent: [2000], final: '115', quoteId: 'q_c258d38888d11ad58c80dbc503abce55', warns: 0 },
}

describe('settle-bodies fiksturu', () => {
    it('vaka tablosu ile fikstur ayni dokuz vakayi tasir', () => {
        expect(Object.keys(settleCases).sort()).toEqual(Object.keys(SETTLE_EXPECT).sort())
    })

    it('temiz: _origin var; anahtar, Bearer, prob adresi (0x li ve 0x siz) ve http yok', () => {
        const text = JSON.stringify(settleDoc)
        expect(typeof settleDoc._origin).toBe('string')
        expect(settleDoc._origin.length).toBeGreaterThan(0)
        expect(text).not.toMatch(/lbk_|Bearer/)
        expect(text).not.toMatch(/0x0D0707963952f2fBA59dD06f2b425ace40b492Fe/i)
        expect(text).not.toMatch(/0D0707963952f2fBA59dD06f2b425ace40b492Fe/i)
        expect(text).not.toMatch(/http/i)
    })
})

describe('oturtma dongusu sabitleri', () => {
    it('en cok 2 yeniden teklif, 7000 ms butce, en az 2000 ms kala yeniden teklif baslamaz', () => {
        expect(SETTLE_MAX_REQUOTES).toBe(2)
        expect(SETTLE_BUDGET_MS).toBe(7000)
        expect(SETTLE_MIN_REQUOTE_MS).toBe(2000)
    })
})

describe('kayitli zincirler', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it.each(Object.entries(settleCases))('%s', async (name, c) => {
        const e = SETTLE_EXPECT[name]
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const { fetchImpl, calls, misses } = tapeServer(c)

        const data = await fetchLcxQuote(settleParams(c), { fetchImpl, v2: c.v2 === true })

        expect(misses).toEqual([])
        // LCX'e giden bps dizisi (referanssizda kullanicinin 2000'i tek cagri: asked korumasi)
        expect(calls.map((x) => x.sent)).toEqual(e.sent)
        // donen cevap SON cevaptir (ilk, gevsek cevap degil)
        expect(data.quote.quoteId).toBe(e.quoteId)
        expect(data).toEqual(settleDoc.bodies[e.final].data)
        // HER cagri (ilk ve yeniden teklifler): ayni yol, POST, govde YALNIZ 6 alan, amountIn ondalik dize
        expect(fetchImpl).toHaveBeenCalledTimes(e.sent.length)
        for (const [url, init] of fetchImpl.mock.calls) {
            expect(url).toBe(c.v2 === true ? 'https://api.example.test/lcx/quote?v=2' : 'https://api.example.test/lcx/quote')
            expect(init.method).toBe('POST')
            const sent = JSON.parse(init.body)
            expect(Object.keys(sent).sort()).toEqual(['amountIn', 'chainId', 'kind', 'slippageBps', 'tokenIn', 'tokenOut'])
            expect(sent).toMatchObject({ kind: c.kind, chainId: c.chainId, tokenIn: c.tokenIn, tokenOut: c.tokenOut, amountIn: c.amountIn })
            expect(typeof sent.amountIn).toBe('string')
        }
        // 'lcx settle' uyarisi yalniz sinir dolup oturmayan kapali pazar satisinda ve bir kez (adres/tutar yok)
        const settleWarns = warn.mock.calls.filter((args) => args[0] === 'lcx settle')
        expect(settleWarns).toHaveLength(e.warns)
        if (e.warns === 1) expect(settleWarns[0]).toEqual(['lcx settle', 'rwa', 'unconverged'])
        // tek onbellek yazimi, kullanicinin anahtariyla: ikinci cagri AYNI nesne ve ek istek yok
        const again = await fetchLcxQuote(settleParams(c), { fetchImpl, v2: c.v2 === true })
        expect(again).toBe(data)
        expect(fetchImpl).toHaveBeenCalledTimes(e.sent.length)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('oturtma butcesi (7000 ms)', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })
    const base = settleCases['stable-base-u100']

    it('ilk cagri 5500 ms: kalan 1500 < 2000 -> settle_timeout, 1 cagri, onbellege yazilmaz, ucus kaydi kalmaz', async () => {
        const s = tapeServer(base, { delays: [5500] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(5500)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBe(0)
        // onbellek yok ve ucustaki kayit silinmis: sonraki cagri aga gider (ilk cagri + yeniden teklif)
        const s2 = tapeServer(base)
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl: s2.fetchImpl })
        expect(s2.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)
        expect([...s.misses, ...s2.misses]).toEqual([])
    })

    it('ilk cagri tam 5000 ms: kalan 2000 -> yeniden teklif BASLAR (2 cagri, son 69); 5001 ms: kalan 1999 -> settle_timeout', async () => {
        const s = tapeServer(base, { delays: [5000] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        await vi.advanceTimersByTimeAsync(5000)
        const data = await p
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)

        _resetLcxCaches()
        const late = tapeServer(base, { delays: [5001] })
        const q = fetchLcxQuote(settleParams(base), { fetchImpl: late.fetchImpl })
        const outcome = expect(q).rejects.toMatchObject({ reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(5001)
        await outcome
        expect(late.fetchImpl).toHaveBeenCalledTimes(1)
        expect([...s.misses, ...late.misses]).toEqual([])
    })

    it('ilk cagri 6500 ms: cagrinin kendi zaman asimi (reason timeout, settle_timeout DEGIL), 1 cagri', async () => {
        const s = tapeServer(base, { delays: [6500] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(6000)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('yeniden teklif hic cevap vermezse timeout (6000 ms) ve ilk, gevsek cevap KULLANILMAZ; onbellege yazilmaz', async () => {
        const s = tapeServer(base, { delays: [0, 'hang'] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        let settled = false
        p.catch(() => {}).finally(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(5999)
        expect(settled).toBe(false)
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
        // onbellek bos: ilk (gevsek) cevap sonraki cagrida da donmez
        const s2 = tapeServer(base)
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl: s2.fetchImpl })
        expect(data.quote.slippageBps).toBe(69)
        expect(s2.fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('ikinci yeniden teklif: ilk yeniden teklif 5200 ms surerse (kalan 1800) settle_timeout, ara cevap kullanilmaz; 5000 ms ise ucuncu cagri baslar', async () => {
        const c = settleCases['rwa-nvdac-sell-u300']
        const s = tapeServer(c, { delays: [0, 5200] })
        const p = fetchLcxQuote(settleParams(c), { fetchImpl: s.fetchImpl })
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(5200)
        await outcome
        expect(s.calls.map((x) => x.sent)).toEqual([300, 88])

        _resetLcxCaches()
        const ok = tapeServer(c, { delays: [0, 5000] })
        const q = fetchLcxQuote(settleParams(c), { fetchImpl: ok.fetchImpl })
        await vi.advanceTimersByTimeAsync(5000)
        const data = await q
        expect(ok.calls.map((x) => x.sent)).toEqual([300, 88, 85])
        expect(data.quote.quoteId).toBe(SETTLE_EXPECT['rwa-nvdac-sell-u300'].quoteId)
        expect([...s.misses, ...ok.misses]).toEqual([])
    })

    it('budgetMs 3000: hic cevap gelmeyen ilk cagri 3000 ms de timeout verir (2999 ms de beklenir)', async () => {
        const s = tapeServer(base, { delays: ['hang'] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl, budgetMs: 3000 })
        let settled = false
        p.catch(() => {}).finally(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(2999)
        expect(settled).toBe(false)
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('budgetMs 3000: 1500 ms suren ilk cagri + gereken yeniden teklif -> settle_timeout (kalan 1500)', async () => {
        const s = tapeServer(base, { delays: [1500] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl, budgetMs: 3000 })
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(1500)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(1)
    })

    // Kilitler: asagidaki her biri ilgili ifade tek basina degisince ustteki testlerin hepsi yesil kalirdi.
    it('kilit (i): budgetMs 9000 (7000 ustu, gecerli) varsayilan gibi davranir: 5500 ms ilk cagri settle_timeout', async () => {
        const s = tapeServer(base, { delays: [5500] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl, budgetMs: 9000 })
        const outcome = expect(p).rejects.toMatchObject({ reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(5500)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('kilit (ii): budgetMs 3000, ilk cagri 1000 ms de gevsek cevap, yeniden teklif hic donmez -> TOPLAM 3000 ms de timeout (2000 ms lik kalan sure)', async () => {
        const s = tapeServer(base, { delays: [1000, 'hang'] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl, budgetMs: 3000 })
        let settled = false
        p.catch(() => {}).finally(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(2999)
        expect(settled).toBe(false)
        const outcome = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await outcome
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
    })

    it('kilit: enjekte edilen now butceyi olcer (saat now ile ilerler, zamanlayici ilerlemez)', async () => {
        let t = 5_000_000
        const now = () => t
        const run = async (ms) => {
            _resetLcxCaches()
            const sent = []
            const fetchImpl = vi.fn(async (_url, init) => {
                const bps = JSON.parse(init.body).slippageBps
                sent.push(bps)
                if (sent.length === 1) t += ms
                return reply(200, { success: true, kind: 'stable', data: settleBody(base.tape[String(bps)]) })
            })
            const outcome = await fetchLcxQuote(settleParams(base), { fetchImpl, now }).then(
                (data) => ({ data }),
                (error) => ({ error }),
            )
            return { outcome, sent }
        }
        const late = await run(5001)
        expect(late.outcome.error).toMatchObject({ reason: 'settle_timeout' })
        expect(late.sent).toEqual([100])
        const onTime = await run(5000)
        expect(onTime.sent).toEqual([100, 69])
        expect(onTime.outcome.data.quote.slippageBps).toBe(69)
    })

    it.each([
        ['hep NaN', false],
        ['ilk cagridan sonra NaN', true],
    ])('bozuk saat (%s): gecen sure olculemezse settle_timeout, yeniden teklif BASLAMAZ, ilk gevsek cevap cikmaz, onbellege yazilmaz', async (_ad, breakAfterFirst) => {
        let broken = !breakAfterFirst
        const now = () => (broken ? NaN : 5_000_000)
        const sent = []
        const fetchImpl = vi.fn(async (_url, init) => {
            sent.push(JSON.parse(init.body).slippageBps)
            broken = true
            return reply(200, { success: true, kind: 'stable', data: settleBody('014') })
        })
        await expect(fetchLcxQuote(settleParams(base), { fetchImpl, now })).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'settle_timeout' })
        expect(sent).toEqual([100])
        // onbellek yok: saglam saatli sonraki cagri aga gider ve oturur
        const s2 = tapeServer(base)
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl: s2.fetchImpl })
        expect(s2.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)
        expect(s2.misses).toEqual([])
    })

    it.each([NaN, 0, -1, Infinity, undefined, '5000'])('gecersiz budgetMs (%s) yok sayilir: varsayilan 7000 ms butce gibi davranir', async (budgetMs) => {
        // (a) hic cevap gelmeyen ilk cagri: 5999 ms de bekler, 6000 de timeout
        const hung = tapeServer(base, { delays: ['hang'] })
        const p = fetchLcxQuote(settleParams(base), { fetchImpl: hung.fetchImpl, budgetMs })
        let settled = false
        p.catch(() => {}).finally(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(5999)
        expect(settled).toBe(false)
        const timeout = expect(p).rejects.toMatchObject({ reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await timeout

        // (b) 5500 ms suren ilk cagri: kalan 1500, gereken yeniden teklif settle_timeout
        _resetLcxCaches()
        const slow = tapeServer(base, { delays: [5500] })
        const q = fetchLcxQuote(settleParams(base), { fetchImpl: slow.fetchImpl, budgetMs })
        const late = expect(q).rejects.toMatchObject({ reason: 'settle_timeout' })
        await vi.advanceTimersByTimeAsync(5500)
        await late

        // (c) 4000 ms suren ilk cagri: kalan 3000 >= 2000, yeniden teklif baslar ve oturur
        _resetLcxCaches()
        const mid = tapeServer(base, { delays: [4000] })
        const r = fetchLcxQuote(settleParams(base), { fetchImpl: mid.fetchImpl, budgetMs })
        await vi.advanceTimersByTimeAsync(4000)
        const data = await r
        expect(mid.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)
        expect([...hung.misses, ...slow.misses, ...mid.misses]).toEqual([])
    })
})

describe('oturtma: yeniden teklif hatalari (K13: kesilen dongu hic kabul edilmez)', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })
    const base = settleCases['stable-base-u100']
    const offPeg = () => reply(422, { success: false, code: 'off_peg', details: { refusalReason: 'off_peg', parDeviationBps: 163.37 } })

    // ilk cevap gevsek 014 (100 -> 69 ister), ikinci cagri `second` ile cevaplanir
    const firstLooseThen = (second) => {
        let n = 0
        return vi.fn(async (_url, init) => {
            const sent = JSON.parse(init.body)
            n += 1
            if (n === 1) return reply(200, { success: true, kind: sent.kind, data: settleBody('014') })
            return second(sent)
        })
    }

    it('yeniden teklif RET donerse (422 off_peg) tum teklif LcxRefusalError ile biter: ilk govde donmez, onbellege yazilmaz', async () => {
        const fetchImpl = firstLooseThen(() => offPeg())
        const err = await fetchLcxQuote(settleParams(base), { fetchImpl }).catch((e) => e)
        expect(err).toBeInstanceOf(LcxRefusalError)
        expect(err.code).toBe('off_peg')
        expect(err.details).toEqual({ refusalReason: 'off_peg', parDeviationBps: 163.37 })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
        // onbellek bos: yeni cagri aga gider
        const s = tapeServer(base)
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)
    })

    it('yeniden teklif AG HATASI verirse reason network ile biter, onbellek yok', async () => {
        const fetchImpl = firstLooseThen(() => {
            throw new TypeError('Failed to fetch')
        })
        await expect(fetchLcxQuote(settleParams(base), { fetchImpl })).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'network' })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
        const s = tapeServer(base)
        await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('yeniden teklif 503 / bozuk govde verirse upstream_5xx ile biter (ilk cevap kullanilmaz)', async () => {
        for (const second of [() => reply(503, { success: false }), () => reply(200, { success: true, data: null }), () => reply(200, { success: true })]) {
            _resetLcxCaches()
            const fetchImpl = firstLooseThen(second)
            await expect(fetchLcxQuote(settleParams(base), { fetchImpl })).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'upstream_5xx' })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        }
    })
})

describe('oturtma: dusman sunucu ve sekil bozuklugu', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })
    const base = settleCases['stable-base-u100']
    const bodyServer = (mutate) =>
        vi.fn(async (_url, init) => {
            const sent = JSON.parse(init.body)
            const d = settleBody('014')
            mutate(d, sent.slippageBps)
            return reply(200, { success: true, kind: sent.kind, data: d })
        })
    const sentOf = (fetchImpl) => fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body).slippageBps)

    it('yanki istenenden BUYUKSE (istenen 69, cevap 100) bad_quote slippageBps, 2 cagri, onbellek yok', async () => {
        let n = 0
        const fetchImpl = bodyServer((d) => {
            n += 1
            if (n > 1) {
                d.quote.slippageBps = 100
                d.stablecoin.slippageBps = 69
            }
        })
        const err = await fetchLcxQuote(settleParams(base), { fetchImpl }).catch((e) => e)
        expect(err).toBeInstanceOf(LcxUnavailableError)
        expect(err).toMatchObject({ reason: 'bad_quote', field: 'slippageBps' })
        expect(err.message).toContain('slippageBps')
        expect(sentOf(fetchImpl)).toEqual([100, 69])
        const s = tapeServer(base)
        await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('her cevap bir eksik kistirir (q = istenen, blok = istenen - 1): tam 3 cagri [100, 99, 98], ucuncu cevap doner, bir lcx settle uyarisi (K4)', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const fetchImpl = bodyServer((d, asked) => {
            d.quote.slippageBps = asked
            d.stablecoin.slippageBps = asked - 1
        })
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl })
        expect(sentOf(fetchImpl)).toEqual([100, 99, 98])
        expect(data.quote.slippageBps).toBe(98)
        expect(data.stablecoin.slippageBps).toBe(97)
        expect(warn.mock.calls).toEqual([['lcx settle', 'stable', 'unconverged']])
    })

    it('blok slippageBps = 1 ve q = istenen: 2 cagri [100, 1] ve durur (A = 1 tekrari 2 de biter), uyari yok', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const fetchImpl = bodyServer((d, asked) => {
            d.quote.slippageBps = asked
            d.stablecoin.slippageBps = 1
        })
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl })
        expect(sentOf(fetchImpl)).toEqual([100, 1])
        expect(data.quote.slippageBps).toBe(1)
        expect(warn).not.toHaveBeenCalled()
    })

    it('kilit (iii): blok < q ama blok >= istenen (q 500, blok 300, istenen 100) -> tek cagri [100], yeniden teklif yok', async () => {
        const fetchImpl = bodyServer((d) => {
            d.quote.slippageBps = 500
            d.stablecoin.slippageBps = 300
        })
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl })
        expect(sentOf(fetchImpl)).toEqual([100])
        expect(data.quote.slippageBps).toBe(500)
        // blok == istenen de tetiklemez (kesin azalma sart)
        _resetLcxCaches()
        const equal = bodyServer((d) => {
            d.quote.slippageBps = 500
            d.stablecoin.slippageBps = 100
        })
        await fetchLcxQuote(settleParams(base), { fetchImpl: equal })
        expect(sentOf(equal)).toEqual([100])
    })

    it('sekil bozuksa yeniden teklif yok ve FIRLATMAZ (bad_quote lcxSwapData nin isi): tek cagri', async () => {
        const rows = [
            ['blok yok', (d) => delete d.stablecoin],
            ['blok null', (d) => (d.stablecoin = null)],
            ['blok dizi', (d) => (d.stablecoin = [])],
            ['blok dize', (d) => (d.stablecoin = 'x')],
            ['quote yok', (d) => delete d.quote],
            ['quote null', (d) => (d.quote = null)],
            ['quote dizi', (d) => (d.quote = [])],
            ['blok bps 0', (d) => (d.stablecoin.slippageBps = 0)],
            ['blok bps -5', (d) => (d.stablecoin.slippageBps = -5)],
            ['blok bps 69.5', (d) => (d.stablecoin.slippageBps = 69.5)],
            ['blok bps dize', (d) => (d.stablecoin.slippageBps = '69')],
            ['blok bps null', (d) => (d.stablecoin.slippageBps = null)],
            ['blok bps yok', (d) => delete d.stablecoin.slippageBps],
            ['q bps dize', (d) => (d.quote.slippageBps = '100')],
            ['q bps 100.5', (d) => (d.quote.slippageBps = 100.5)],
            ['q bps yok', (d) => delete d.quote.slippageBps],
        ]
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        for (const [ad, mutate] of rows) {
            _resetLcxCaches()
            const fetchImpl = bodyServer((d) => mutate(d))
            await expect(fetchLcxQuote(settleParams(base), { fetchImpl }), ad).resolves.toBeTruthy()
            expect(fetchImpl, ad).toHaveBeenCalledTimes(1)
        }
        expect(warn).not.toHaveBeenCalled()
    })

    it('kind swap asla yeniden teklif almaz; kind ile blok adi eslesmezse de almaz (stable -> stablecoin, rwa -> rwa)', async () => {
        const rows = [
            // [kind, cevap dosyasi, aciklama]: 014 stable govdesi (q 100, stablecoin 69), 072 rwa govdesi (q 300, rwa 99)
            ['swap', '014', 'kind swap + stable govdesi'],
            ['swap', '072', 'kind swap + rwa govdesi'],
            ['stable', '072', 'kind stable + rwa govdesi (stablecoin blogu yok)'],
            ['rwa', '014', 'kind rwa + stable govdesi (rwa blogu yok)'],
        ]
        for (const [kind, file, ad] of rows) {
            _resetLcxCaches()
            const fetchImpl = vi.fn(async (_url, init) => reply(200, { success: true, kind, data: settleBody(file) }))
            await expect(fetchLcxQuote({ ...settleParams(base), kind }, { fetchImpl }), ad).resolves.toBeTruthy()
            expect(fetchImpl, ad).toHaveBeenCalledTimes(1)
        }
        // `block !== undefined` korumasinin KENDISI: SETTLE_BLOCKS['swap'] undefined oldugundan koruma kalkarsa arama data[undefined] =
        // data['undefined'] olurdu; govdede o adli bir blok varsa swap da yeniden teklif alirdi. Koruma ile tek cagri kalir.
        _resetLcxCaches()
        const undefinedKey = vi.fn(async (_url, init) => {
            const d = settleBody('014')
            d.undefined = { slippageBps: 50 }
            return reply(200, { success: true, kind: JSON.parse(init.body).kind, data: d })
        })
        await expect(fetchLcxQuote({ ...settleParams(base), kind: 'swap' }, { fetchImpl: undefinedKey })).resolves.toBeTruthy()
        expect(undefinedKey).toHaveBeenCalledTimes(1)
        // swap bicimli gercek govde ile kind stable (client.test.js ilk bolumundeki fikstur): yeniden teklif yok, firlatmaz
        _resetLcxCaches()
        const swapShaped = vi.fn(async () => quoteOk())
        await expect(fetchLcxQuote({ ...QUOTE_PARAMS, kind: 'stable' }, { fetchImpl: swapShaped })).resolves.toEqual(quoteEthUsdc.data)
        expect(swapShaped).toHaveBeenCalledTimes(1)
    })

    it('kind miras alinan bir ad ise (constructor, __proto__) blok bulunmaz, yeniden teklif yok: SETTLE_BLOCKS prototipsizdir', async () => {
        // Duz nesne olsaydi SETTLE_BLOCKS['constructor'] Object fonksiyonu, ['__proto__'] Object.prototype olurdu; cevapta String(Object) ya da
        // '[object Object]' adli bir anahtar o "blok"u canlandirir ve gevsek bir cevap yeniden teklif tetiklerdi. Prototipsiz tabloda ikisi de
        // undefined: tek cagri.
        const inherited = [
            ['constructor', String(Object)],
            ['__proto__', String(Object.prototype)],
        ]
        for (const [kind, bodyKey] of inherited) {
            _resetLcxCaches()
            const fetchImpl = vi.fn(async (_url, init) => {
                const d = settleBody('014')
                d[bodyKey] = { slippageBps: 50 }
                return reply(200, { success: true, kind: JSON.parse(init.body).kind, data: d })
            })
            await expect(fetchLcxQuote({ ...settleParams(base), kind }, { fetchImpl }), kind).resolves.toBeTruthy()
            expect(fetchImpl, kind).toHaveBeenCalledTimes(1)
        }
    })

    it('kilit (iv): v2 + referanssiz satir; sunucu q = min(gonderilen, 200), rwa = min(gonderilen, 150) -> [2000, 150], iki cagri da /lcx/quote?v=2, son 150', async () => {
        const c = settleCases['rwa-himsc-unref-buy-u2000']
        const urls = []
        const fetchImpl = vi.fn(async (url, init) => {
            const sent = JSON.parse(init.body)
            urls.push(url)
            const d = settleBody('115')
            d.quote.slippageBps = Math.min(sent.slippageBps, 200)
            d.rwa.slippageBps = Math.min(sent.slippageBps, 150)
            return reply(200, { success: true, kind: sent.kind, data: d })
        })
        const data = await fetchLcxQuote(settleParams(c), { fetchImpl, v2: true })
        expect(sentOf(fetchImpl)).toEqual([2000, 150])
        expect(urls).toEqual(['https://api.example.test/lcx/quote?v=2', 'https://api.example.test/lcx/quote?v=2'])
        expect(data.quote.slippageBps).toBe(150)
    })
})

describe('oturtma: eszamanli cagrilar ve onbellek', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })
    const base = settleCases['stable-base-u100']

    it('eszamanli iki ayni cagri: ayni nesne (toBe), toplam 2 upstream cagrisi (1 + 1 yeniden teklif)', async () => {
        const s = tapeServer(base)
        const [a, b] = await Promise.all([
            fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl }),
            fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl }),
        ])
        expect(a).toBe(b)
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(s.misses).toEqual([])
    })

    it('uctaki ayni anahtar baska bir fetchImpl ile de katilir; farkli anahtar (baska tutar) katilmaz', async () => {
        const s = tapeServer(base, { delays: [100] })
        const other = tapeServer(base)
        const p1 = fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        const p2 = fetchLcxQuote(settleParams(base), { fetchImpl: other.fetchImpl })
        const p3 = fetchLcxQuote({ ...settleParams(base), amountIn: '2000000000' }, { fetchImpl: other.fetchImpl })
        await vi.advanceTimersByTimeAsync(100)
        const [a, b, c] = await Promise.all([p1, p2, p3])
        expect(b).toBe(a)
        expect(c).not.toBe(a)
        expect(s.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(other.calls.map((x) => x.sent)).toEqual([100, 69]) // yalniz farkli anahtarin kendi dongusu
    })

    it('503 onbellege girmez ve ucus kaydi birakmaz: ikinci cagri da aga gider', async () => {
        const failing = vi.fn(async () => reply(503, { success: false, code: 'lcx_unavailable', reason: 'upstream_5xx' }))
        await expect(fetchLcxQuote(settleParams(base), { fetchImpl: failing })).rejects.toMatchObject({ reason: 'upstream_5xx' })
        await expect(fetchLcxQuote(settleParams(base), { fetchImpl: failing })).rejects.toMatchObject({ reason: 'upstream_5xx' })
        expect(failing).toHaveBeenCalledTimes(2)
        // eszamanli iki cagri ortak hatayla biter, kayit yine silinir
        const both = await Promise.allSettled([
            fetchLcxQuote(settleParams(base), { fetchImpl: failing }),
            fetchLcxQuote(settleParams(base), { fetchImpl: failing }),
        ])
        expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected'])
        expect(failing).toHaveBeenCalledTimes(3)
        const s = tapeServer(base)
        await expect(fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })).resolves.toBeTruthy()
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('_resetLcxCaches uctaki kaydi dusurur: sonraki cagri eskiye katilmaz, yeni dongu baslatir', async () => {
        const stale = tapeServer(base, { delays: ['hang'] })
        const staleCall = fetchLcxQuote(settleParams(base), { fetchImpl: stale.fetchImpl })
        const staleOutcome = expect(staleCall).rejects.toMatchObject({ reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(0)
        _resetLcxCaches()
        const fresh = tapeServer(base)
        const data = await fetchLcxQuote(settleParams(base), { fetchImpl: fresh.fetchImpl })
        expect(fresh.calls.map((x) => x.sent)).toEqual([100, 69])
        expect(data.quote.slippageBps).toBe(69)
        expect(stale.fetchImpl).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(6000)
        await staleOutcome
    })

    it('eski ucusun finally si yeni kaydi silmez (kimlik denetimi): sonraki cagri yeni ucusa katilir', async () => {
        const stale = tapeServer(base, { delays: ['hang'] })
        const staleCall = fetchLcxQuote(settleParams(base), { fetchImpl: stale.fetchImpl })
        const staleOutcome = expect(staleCall).rejects.toMatchObject({ reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(0)
        _resetLcxCaches()
        await vi.advanceTimersByTimeAsync(3000)
        const fresh = tapeServer(base, { delays: [3500] })
        const freshCall = fetchLcxQuote(settleParams(base), { fetchImpl: fresh.fetchImpl })
        // t = 6000: eski cagri zaman asimina ugrar ve finally si kosar; yeni kayit (t = 3000 de acildi) yerinde kalmali.
        await vi.advanceTimersByTimeAsync(3000)
        await staleOutcome
        const other = tapeServer(base)
        const joined = fetchLcxQuote(settleParams(base), { fetchImpl: other.fetchImpl })
        await vi.advanceTimersByTimeAsync(500)
        const [a, b] = await Promise.all([freshCall, joined])
        expect(b).toBe(a)
        expect(other.fetchImpl).not.toHaveBeenCalled()
        expect(fresh.calls.map((x) => x.sent)).toEqual([100, 69])
    })

    it('son cevap 18 000 ms onbellekte kalir (kullanici anahtariyla tek yazim); 18 001 ms de yeni dongu baslar', async () => {
        const s = tapeServer(base)
        const a = await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        await vi.advanceTimersByTimeAsync(18000)
        expect(await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })).toBe(a)
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(1)
        await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.fetchImpl).toHaveBeenCalledTimes(4)
    })

    it('evictLcxQuote kullanicinin anahtarini siler; ara anahtar (slippageBps 69) hic onbellege girmemistir', async () => {
        const s = tapeServer(base)
        await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.fetchImpl).toHaveBeenCalledTimes(2)
        evictLcxQuote(settleParams(base))
        await fetchLcxQuote(settleParams(base), { fetchImpl: s.fetchImpl })
        expect(s.fetchImpl).toHaveBeenCalledTimes(4) // silinen girdi yeniden oturtuldu
        // ara anahtar: 69 ile dogrudan istek aga gider (onbellekte olsaydi 0 cagri olurdu)
        const mid = tapeServer(base)
        await fetchLcxQuote({ ...settleParams(base), slippageBps: 69 }, { fetchImpl: mid.fetchImpl })
        expect(mid.calls.map((x) => x.sent)).toEqual([69])
        expect([...s.misses, ...mid.misses]).toEqual([])
    })
})

describe('T10 tek basina: oturmus finaller (K20)', () => {
    // lcxSwapData (T9 kurallari): oturmus final cevaplarda sekiz vakada en az cikti ve kayma son teklifin kendisidir;
    // dokuzuncu (sinir dolup oturmayan kapali pazar satisi, K4) da: quote 88, blok 85 -> 88 / 98973053 kabul edilir.
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it.each(Object.entries(settleCases))('%s', async (name, c) => {
        const e = SETTLE_EXPECT[name]
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const { fetchImpl, misses } = tapeServer(c)
        const data = await fetchLcxQuote(settleParams(c), { fetchImpl, v2: c.v2 === true })
        expect(misses).toEqual([])
        const final = settleBody(e.final)
        expect(data).toEqual(final)

        const out = lcxSwapData(data, settleMapOpts(c))
        if (name === 'rwa-nvdac-sell-u100-closed') {
            // quote 88 bps te, blok 85 uyguladi (oturmadi): build quote un 88 ini ister, calldata en az ciktisi minimumAmount (98973053).
            expect(final.quote.slippageBps).toBe(88)
            expect(out.lcxQuote.slippageBps).toBe(88)
            expect(out.lcxQuote.minOut).toBe('98973053')
        } else {
            expect(out.lcxQuote.minOut).toBe(final.quote.output.minimumAmount)
            expect(out.lcxQuote.slippageBps).toBe(final.quote.slippageBps)
        }
        expect(out.lcxQuote.quoteId).toBe(e.quoteId)
    })
})

describe('fetchLcxBuild', () => {
    const buildOk = (body = BUILD_BODY) => reply(200, body)

    it('POST {VITE_API_URL}/lcx/build, govde YALNIZ 4 alan, 200 -> { tx, approval }', async () => {
        const fetchImpl = fetchOf(buildOk())
        const out = await fetchLcxBuild({ ...BUILD_PARAMS, ekstra: 1 }, { fetchImpl })
        expect(out).toEqual({ tx: BUILD_BODY.tx, approval: null })
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('https://api.example.test/lcx/build')
        expect(init.method).toBe('POST')
        expect(init.headers['Content-Type']).toBe('application/json')
        expect(JSON.parse(init.body)).toEqual(BUILD_PARAMS)
        expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(['kind', 'quoteId', 'recipient', 'slippageBps'])
    })

    it('approval { target } oldugu gibi gecer; yoksa null', async () => {
        const withApproval = await fetchLcxBuild(BUILD_PARAMS, {
            fetchImpl: fetchOf(buildOk({ ...BUILD_BODY, approval: { target: ROUTER } })),
        })
        expect(withApproval.approval).toEqual({ target: ROUTER })
        _resetLcxCaches()
        const bodyWithoutApproval = { success: true, tx: BUILD_BODY.tx }
        const without = await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(buildOk(bodyWithoutApproval)) })
        expect(without.approval).toBeNull()
    })

    it('gercek build fikstur govdesi sunucu bicimine sarilarak parse edilir', async () => {
        const swap = buildEthUsdc.data.swap
        const body = { success: true, tx: { to: swap.to, data: swap.data, value: swap.value }, approval: null }
        const out = await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(buildOk(body)) })
        expect(out.tx).toEqual({ to: swap.to, data: swap.data, value: swap.value })
    })

    describe('tx ve approval sekil denetimi (R17): bozuksa upstream_5xx, onbellege yazilmaz', () => {
        const upstream = (body) => fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(reply(200, body)) })
        const withTx = (tx) => ({ success: true, tx, approval: null })
        const withApproval = (approval) => ({ success: true, tx: BUILD_BODY.tx, approval })

        it.each([
            ['to yok', { data: '0xfc54261d', value: '0' }],
            ['data yok', { to: ROUTER, value: '0' }],
            ['value yok', { to: ROUTER, data: '0xfc54261d' }],
            ['to sayi', { to: 5, data: '0xfc54261d', value: '0' }],
            ['data null', { to: ROUTER, data: null, value: '0' }],
            ['value sayi', { to: ROUTER, data: '0xfc54261d', value: 0 }],
            ['value bigint benzeri nesne', { to: ROUTER, data: '0xfc54261d', value: {} }],
            ['tx dizi', []],
            ['tx dizge', '0xfc54261d'],
        ])('tx bozuk (%s) -> upstream_5xx', async (_ad, tx) => {
            await expect(upstream(withTx(tx))).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'upstream_5xx' })
        })

        it('gecerli tx (string to, data, value) gecer; value "0" ve hex de string sayilir', async () => {
            await expect(upstream(withTx({ to: ROUTER, data: '0xfc54261d', value: '0' }))).resolves.toMatchObject({ approval: null })
            _resetLcxCaches()
            await expect(upstream(withTx({ to: ROUTER, data: '0xfc54261d', value: '0x0' }))).resolves.toBeDefined()
        })

        it.each([
            ['dizge', 'router'],
            ['dizi', [{ target: ROUTER }]],
            ['sayi', 5],
            ['true', true],
            ['bos nesne', {}],
            ['target yok (baska alan)', { spender: ROUTER }],
            ['target sayi', { target: 5 }],
            ['target null', { target: null }],
            ['target adres degil', { target: 'router' }],
            ['target kisa adres', { target: '0x1234' }],
            ['target fazla hane', { target: `${ROUTER}00` }],
            ['target 0x siz', { target: ROUTER.slice(2) }],
        ])('approval bozuk (%s) -> upstream_5xx', async (_ad, approval) => {
            await expect(upstream(withApproval(approval))).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'upstream_5xx',
            })
        })

        it('approval null / yok / undefined gecerli (null olarak doner); { target: adres } gecer', async () => {
            expect((await upstream(withApproval(null))).approval).toBeNull()
            _resetLcxCaches()
            expect((await upstream({ success: true, tx: BUILD_BODY.tx })).approval).toBeNull()
            _resetLcxCaches()
            expect((await upstream(withApproval(undefined))).approval).toBeNull()
            _resetLcxCaches()
            expect((await upstream(withApproval({ target: ROUTER }))).approval).toEqual({ target: ROUTER })
            _resetLcxCaches()
            expect((await upstream(withApproval({ target: ROUTER.toLowerCase() }))).approval).toEqual({ target: ROUTER.toLowerCase() })
        })

        it('bozuk build onbellege YAZILMAZ: ayni anahtarla sonraki cagri yeniden fetch eder', async () => {
            const fetchImpl = vi
                .fn()
                .mockImplementationOnce(async () => reply(200, withApproval({ target: 'router' })))
                .mockImplementationOnce(async () => reply(200, withTx({ to: ROUTER, data: '0x' })))
                .mockImplementationOnce(async () => buildOk())
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).rejects.toBeInstanceOf(LcxUnavailableError)
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).rejects.toBeInstanceOf(LcxUnavailableError)
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).resolves.toMatchObject({ tx: BUILD_BODY.tx })
            expect(fetchImpl).toHaveBeenCalledTimes(3)
        })
    })

    it('503 / 429 -> LcxUnavailableError; red -> LcxRefusalError; bozuk -> upstream_5xx', async () => {
        await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(unavailable503('timeout')) })).rejects.toMatchObject({
            name: 'LcxUnavailableError',
            reason: 'timeout',
        })
        await expect(
            fetchLcxBuild(BUILD_PARAMS, {
                fetchImpl: fetchOf(reply(429, { success: false, code: 'lcx_unavailable', reason: 'rate_limited' })),
            }),
        ).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'rate_limited' })
        await expect(
            fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(reply(410, { success: false, code: 'quote_expired', details: {} })) }),
        ).rejects.toMatchObject({ name: 'LcxRefusalError', code: 'quote_expired' })
        for (const body of [{ success: true }, { success: true, tx: null }, { success: false, tx: BUILD_BODY.tx }, null]) {
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl: fetchOf(reply(200, body)) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'upstream_5xx',
            })
        }
        await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl: vi.fn(networkFail) })).rejects.toMatchObject({
            reason: 'network',
        })
    })

    it('6000 ms zaman asimi -> timeout', async () => {
        const fetchImpl = vi.fn(() => new Promise(() => {}))
        const p = fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
        const assertion = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(6000)
        await assertion
    })

    describe('onbellek (18 000 ms, anahtar: quoteId|recipient|slippageBps)', () => {
        it('ayni anahtar 18 000 ms icinde fetch e gitmez; 18 001 ms de gider', async () => {
            const fetchImpl = vi.fn(async () => buildOk())
            const a = await fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
            await vi.advanceTimersByTimeAsync(18000)
            const b = await fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            expect(b).toEqual(a)
            await vi.advanceTimersByTimeAsync(1)
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it.each([
            ['quoteId', { quoteId: 'q_baska' }],
            ['recipient', { recipient: '0x2222222222222222222222222222222222222222' }],
            ['slippageBps', { slippageBps: 100 }],
        ])('farkli %s fetch e gider', async (_ad, fark) => {
            const fetchImpl = vi.fn(async () => buildOk())
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
            await fetchLcxBuild({ ...BUILD_PARAMS, ...fark }, { fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('basarisiz build onbellege yazilmaz', async () => {
            const fetchImpl = vi
                .fn()
                .mockImplementationOnce(async () => unavailable503('timeout'))
                .mockImplementationOnce(async () => buildOk())
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).rejects.toBeInstanceOf(LcxUnavailableError)
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).resolves.toMatchObject({ tx: BUILD_BODY.tx })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('build ve teklif onbellekleri birbirinden bagimsiz; _resetLcxCaches ikisini de bosaltir', async () => {
            const buildFetch = vi.fn(async () => buildOk())
            const quoteFetch = vi.fn(async () => quoteOk())
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: quoteFetch })
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: quoteFetch })
            expect(buildFetch).toHaveBeenCalledTimes(1)
            expect(quoteFetch).toHaveBeenCalledTimes(1)
            _resetLcxCaches()
            await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
            await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: quoteFetch })
            expect(buildFetch).toHaveBeenCalledTimes(2)
            expect(quoteFetch).toHaveBeenCalledTimes(2)
        })
    })

    describe('uc sinirlari ve eszamanli cagrilar (tekillestirme)', () => {
        it('6000 ms bekler: 5999 ms de bekler, 6000 de timeout', async () => {
            const fetchImpl = vi.fn(() => new Promise(() => {}))
            let settled = false
            const p = fetchLcxBuild(BUILD_PARAMS, { fetchImpl })
            p.catch(() => {}).finally(() => {
                settled = true
            })
            await vi.advanceTimersByTimeAsync(5999)
            expect(settled).toBe(false)
            const assertion = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(1)
            await assertion
        })

        it('iki eszamanli ayni anahtar TEK fetch yapar ve ayni sonuc nesnesini alir', async () => {
            const fetchImpl = vi.fn(async () => buildOk())
            const [a, b] = await Promise.all([
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
            ])
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            expect(b).toBe(a)
            expect(a).toEqual({ tx: BUILD_BODY.tx, approval: null })
        })

        it('farkli anahtarlar (quoteId, slippageBps) birbirine katilmaz: her biri kendi build ini yapar', async () => {
            const fetchImpl = vi.fn(async () => buildOk())
            await Promise.all([
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
                fetchLcxBuild({ ...BUILD_PARAMS, quoteId: 'q_baska' }, { fetchImpl }),
                fetchLcxBuild({ ...BUILD_PARAMS, slippageBps: 100 }, { fetchImpl }),
            ])
            expect(fetchImpl).toHaveBeenCalledTimes(3)
        })

        it('farkli ALICI eszamanli cagrida ayni ucusa katilmaz: her alici kendi build ini alir', async () => {
            const OTHER = '0x2222222222222222222222222222222222222222'
            // Sunucuyu taklit eder: calldata istenen aliciyi tasir; boylece yanlis ucusa katilan cagri yanlis alicinin build ini alirdi.
            const fetchImpl = vi.fn(async (_url, init) => {
                const { recipient } = JSON.parse(init.body)
                return reply(200, { ...BUILD_BODY, tx: { ...BUILD_BODY.tx, data: `0xfc54261d${recipient.slice(2)}` } })
            })
            const [a, b] = await Promise.all([
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
                fetchLcxBuild({ ...BUILD_PARAMS, recipient: OTHER }, { fetchImpl }),
            ])
            expect(fetchImpl).toHaveBeenCalledTimes(2)
            expect(a.tx.data).toBe(`0xfc54261d${RECIPIENT.slice(2)}`)
            expect(b.tx.data).toBe(`0xfc54261d${OTHER.slice(2)}`)
        })

        it('503: iki eszamanli cagri ikisi de reddedilir, tek fetch; hata onbellege yazilmaz, sonraki cagri aga gider', async () => {
            const fetchImpl = vi
                .fn()
                .mockImplementationOnce(async () => unavailable503('upstream_5xx'))
                .mockImplementationOnce(async () => buildOk())
            const settled = await Promise.allSettled([
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
                fetchLcxBuild(BUILD_PARAMS, { fetchImpl }),
            ])
            expect(settled.map((s) => s.status)).toEqual(['rejected', 'rejected'])
            for (const s of settled) expect(s.reason).toMatchObject({ name: 'LcxUnavailableError', reason: 'upstream_5xx' })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl })).resolves.toMatchObject({ tx: BUILD_BODY.tx })
            expect(fetchImpl).toHaveBeenCalledTimes(2)
        })

        it('zaman asimina ugrayan build ucus kaydi birakmaz: sonraki cagri aga gider', async () => {
            const first = fetchLcxBuild(BUILD_PARAMS, { fetchImpl: vi.fn(() => new Promise(() => {})) })
            const assertion = expect(first).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(6000)
            await assertion
            const good = vi.fn(async () => buildOk())
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl: good })).resolves.toMatchObject({ tx: BUILD_BODY.tx })
            expect(good).toHaveBeenCalledTimes(1)
            expect(vi.getTimerCount()).toBe(0)
        })

        it('_resetLcxCaches ucustaki kaydi dusurur: sonraki cagri eskiye katilmaz, yeni fetch yapar', async () => {
            const never = vi.fn(() => new Promise(() => {}))
            const stale = fetchLcxBuild(BUILD_PARAMS, { fetchImpl: never })
            const staleAssertion = expect(stale).rejects.toMatchObject({ reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(0)
            _resetLcxCaches()
            const good = vi.fn(async () => buildOk())
            await expect(fetchLcxBuild(BUILD_PARAMS, { fetchImpl: good })).resolves.toMatchObject({ tx: BUILD_BODY.tx })
            expect(good).toHaveBeenCalledTimes(1)
            expect(never).toHaveBeenCalledTimes(1)
            await vi.advanceTimersByTimeAsync(6000)
            await staleAssertion
        })

        it('eski ucusun finally si yeni kaydi silmez (kimlik denetimi): ucuncu cagri yeni ucusa katilir', async () => {
            const stale = fetchLcxBuild(BUILD_PARAMS, { fetchImpl: vi.fn(() => new Promise(() => {})) })
            const staleAssertion = expect(stale).rejects.toMatchObject({ reason: 'timeout' })
            await vi.advanceTimersByTimeAsync(0)
            _resetLcxCaches()
            await vi.advanceTimersByTimeAsync(1000)
            let release
            const held = vi.fn(
                () =>
                    new Promise((resolve) => {
                        release = resolve
                    }),
            )
            const fresh = fetchLcxBuild(BUILD_PARAMS, { fetchImpl: held })
            // t = 6000: eski cagri zaman asimina ugrar ve finally si kosar; yeni kayit (t = 1000 te acildi) yerinde kalmali.
            await vi.advanceTimersByTimeAsync(5000)
            await staleAssertion
            const other = vi.fn(async () => buildOk())
            const joined = fetchLcxBuild(BUILD_PARAMS, { fetchImpl: other })
            expect(other).not.toHaveBeenCalled()
            release(buildOk())
            const [a, b] = await Promise.all([fresh, joined])
            expect(b).toBe(a)
            expect(held).toHaveBeenCalledTimes(1)
        })
    })
})

describe('fetchLcxStablecoins', () => {
    const body = (chains) => ({ success: true, chains })
    const BASE_COINS = [
        { address: USDC, symbol: 'USDC', decimals: 6, currency: 'USD' },
        { address: USDT, symbol: 'USDT', decimals: 6, currency: 'USD' },
    ]

    it('GET {VITE_API_URL}/lcx/stablecoins; Map(chainId -> Set(kucuk harf adresler))', async () => {
        const fetchImpl = fetchOf(reply(200, body([{ chainId: 8453, coins: BASE_COINS }])))
        const map = await fetchLcxStablecoins({ fetchImpl })
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('https://api.example.test/lcx/stablecoins')
        expect(init.method).toBe('GET')
        expect(map).toBeInstanceOf(Map)
        expect([...map.keys()]).toEqual([8453])
        expect(map.get(8453)).toEqual(new Set([USDC.toLowerCase(), USDT.toLowerCase()]))
    })

    it('gercek fikstur: sarilmis govde, her agin kumesi, adresler kucuk harf', async () => {
        const map = await fetchLcxStablecoins({
            fetchImpl: fetchOf(reply(200, body(stablecoinsFixture.data.chains))),
        })
        expect(map.size).toBe(stablecoinsFixture.data.chains.length)
        const base = stablecoinsFixture.data.chains.find((c) => c.chainId === 8453)
        expect(map.get(8453).size).toBe(base.coins.length)
        expect(map.get(8453).has(USDC.toLowerCase())).toBe(true)
        expect(map.get(8453).has(USDC)).toBe(false)
        for (const set of map.values()) for (const a of set) expect(a).toBe(a.toLowerCase())
    })

    it('1 saat onbellek: 3 600 000 ms icinde fetch e gitmez, 3 600 001 ms de gider', async () => {
        const fetchImpl = vi.fn(async () => reply(200, body([{ chainId: 8453, coins: BASE_COINS }])))
        const a = await fetchLcxStablecoins({ fetchImpl })
        await vi.advanceTimersByTimeAsync(3_600_000)
        const b = await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(b).toEqual(a)
        await vi.advanceTimersByTimeAsync(1)
        await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('hata -> bos Map (stable yolu kapanir, genel takas surer); firlatmaz', async () => {
        const cases = [
            vi.fn(async () => unavailable503('disabled')),
            vi.fn(async () => reply(429, { success: false, code: 'lcx_unavailable', reason: 'rate_limited' })),
            vi.fn(async () => reply(500, {})),
            vi.fn(async () => notJson(200)),
            vi.fn(async () => reply(200, { success: true })),
            vi.fn(async () => reply(200, { success: true, chains: 'x' })),
            vi.fn(async () => reply(409, { success: false, code: 'nope' })),
            vi.fn(networkFail),
        ]
        for (const fetchImpl of cases) {
            _resetLcxCaches()
            const map = await fetchLcxStablecoins({ fetchImpl })
            expect(map).toBeInstanceOf(Map)
            expect(map.size).toBe(0)
        }
    })

    it('zaman asimi (5000 ms) -> bos Map', async () => {
        const fetchImpl = vi.fn(() => new Promise(() => {}))
        const p = fetchLcxStablecoins({ fetchImpl })
        await vi.advanceTimersByTimeAsync(5000)
        const map = await p
        expect(map).toBeInstanceOf(Map)
        expect(map.size).toBe(0)
    })

    it('basarisizlik onbellege yazilmaz: sonraki cagri yeniden dener ve basarirsa onbellekler', async () => {
        const fetchImpl = vi
            .fn()
            .mockImplementationOnce(async () => unavailable503('timeout'))
            .mockImplementationOnce(async () => reply(200, body([{ chainId: 8453, coins: BASE_COINS }])))
        expect((await fetchLcxStablecoins({ fetchImpl })).size).toBe(0)
        const ok = await fetchLcxStablecoins({ fetchImpl })
        expect(ok.get(8453).size).toBe(2)
        await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('gecerli ama bos liste onbellege yazilmaz (bir saat boyunca stable yolunu kapatmasin)', async () => {
        const fetchImpl = vi.fn(async () => reply(200, body([])))
        expect((await fetchLcxStablecoins({ fetchImpl })).size).toBe(0)
        await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('bozuk ag/kayit satirlari atlanir, gecerli olanlar kalir', async () => {
        const map = await fetchLcxStablecoins({
            fetchImpl: fetchOf(
                reply(
                    200,
                    body([
                        { chainId: 'x', coins: BASE_COINS },
                        { chainId: 10, coins: 'yok' },
                        null,
                        { chainId: 8453, coins: [null, { symbol: 'X' }, { address: 5 }, BASE_COINS[0]] },
                    ]),
                ),
            ),
        })
        expect([...map.keys()]).toEqual([8453])
        expect(map.get(8453)).toEqual(new Set([USDC.toLowerCase()]))
    })

    it('_resetLcxCaches stablecoin kaydini da bosaltir', async () => {
        const fetchImpl = vi.fn(async () => reply(200, body([{ chainId: 8453, coins: BASE_COINS }])))
        await fetchLcxStablecoins({ fetchImpl })
        _resetLcxCaches()
        await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    describe('liste zaman asimi (timeoutMs)', () => {
        // Sonucu beklemeden izler: sahte saatle "ms de hala bekliyor" ile "ms de bitti" ayrimi icin.
        const track = (p) => {
            const state = { done: false, value: undefined }
            p.then((value) => {
                state.done = true
                state.value = value
            })
            return state
        }
        const hang = () => vi.fn(() => new Promise(() => {}))

        it('varsayilan 5000 ms: 4999 ms de bekler, 5000 de bos Map (firlatmaz)', async () => {
            const state = track(fetchLcxStablecoins({ fetchImpl: hang() }))
            await vi.advanceTimersByTimeAsync(4999)
            expect(state.done).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(state.done).toBe(true)
            expect(state.value).toBeInstanceOf(Map)
            expect(state.value.size).toBe(0)
        })

        it('timeoutMs verilen sureyi uygular: 3000 verilince 2999 ms de bekler, 3000 de bos Map', async () => {
            const state = track(fetchLcxStablecoins({ fetchImpl: hang(), timeoutMs: 3000 }))
            await vi.advanceTimersByTimeAsync(2999)
            expect(state.done).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(state.done).toBe(true)
            expect(state.value).toBeInstanceOf(Map)
            expect(state.value.size).toBe(0)
        })

        it('timeoutMs undefined ise varsayilan 5000 kalir', async () => {
            const state = track(fetchLcxStablecoins({ fetchImpl: hang(), timeoutMs: undefined }))
            await vi.advanceTimersByTimeAsync(4999)
            expect(state.done).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(state.done).toBe(true)
            expect(state.value.size).toBe(0)
        })

        // Gecersiz ya da asiri deger ne aninda kesmeli (setTimeout(NaN) ve (0) bos Map'i sessizce dondurur, stable cift 'swap' siniflanirdi)
        // ne de bekleyisi uzatmali: cagri basina sure yalniz DARALTIR; gecersizse ya da varsayilandan uzunsa 5000 uygulanir.
        it.each([
            ['NaN', NaN],
            ['0', 0],
            ['-1', -1],
            ['null', null],
            ['Infinity', Infinity],
            ['2 ** 31', 2 ** 31],
            ['60000, varsayilandan uzun', 60_000],
            ['"3000", dize', '3000'],
            ['{}, nesne', {}],
        ])('gecersiz ya da asiri timeoutMs (%s): 4999 ms de bekler, 5000 de bos Map', async (_ad, timeoutMs) => {
            const state = track(fetchLcxStablecoins({ fetchImpl: hang(), timeoutMs }))
            await vi.advanceTimersByTimeAsync(4999)
            expect(state.done).toBe(false)
            await vi.advanceTimersByTimeAsync(1)
            expect(state.done).toBe(true)
            expect(state.value).toBeInstanceOf(Map)
            expect(state.value.size).toBe(0)
        })

        it('zaman asimina ugrayan liste onbellege yazilmaz: sonraki cagri aga gider', async () => {
            const state = track(fetchLcxStablecoins({ fetchImpl: hang(), timeoutMs: 3000 }))
            await vi.advanceTimersByTimeAsync(3000)
            expect(state.done).toBe(true)
            const good = vi.fn(async () => reply(200, body([{ chainId: 8453, coins: BASE_COINS }])))
            const map = await fetchLcxStablecoins({ fetchImpl: good, timeoutMs: 3000 })
            expect(good).toHaveBeenCalledTimes(1)
            expect(map.get(8453).size).toBe(2)
        })

        it('timeoutMs ile de hicbir hatada firlatmaz: 503 -> bos Map', async () => {
            const map = await fetchLcxStablecoins({ fetchImpl: vi.fn(async () => unavailable503('disabled')), timeoutMs: 3000 })
            expect(map).toBeInstanceOf(Map)
            expect(map.size).toBe(0)
        })
    })
})

describe('evictLcxStablecoins', () => {
    const COINS = [{ address: USDC, symbol: 'USDC', decimals: 6, currency: 'USD' }]
    const listOk = () => reply(200, { success: true, chains: [{ chainId: 8453, coins: COINS }] })

    it('bos onbellekte firlatmaz ve bir sey donmez', () => {
        expect(() => evictLcxStablecoins()).not.toThrow()
        expect(evictLcxStablecoins()).toBeUndefined()
    })

    it('liste onbellegini bosaltir: evict oncesi ikinci cagri aga gitmez, sonrasi gider', async () => {
        const fetchImpl = vi.fn(async () => listOk())
        await fetchLcxStablecoins({ fetchImpl })
        await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        evictLcxStablecoins()
        const map = await fetchLcxStablecoins({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
        expect(map.get(8453)).toEqual(new Set([USDC.toLowerCase()]))
    })

    it('teklif ve build onbelleklerine dokunmaz', async () => {
        const quoteFetch = vi.fn(async () => quoteOk())
        const buildFetch = vi.fn(async () => reply(200, BUILD_BODY))
        await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: quoteFetch })
        await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
        evictLcxStablecoins()
        await fetchLcxQuote(QUOTE_PARAMS, { fetchImpl: quoteFetch })
        await fetchLcxBuild(BUILD_PARAMS, { fetchImpl: buildFetch })
        expect(quoteFetch).toHaveBeenCalledTimes(1)
        expect(buildFetch).toHaveBeenCalledTimes(1)
    })

    // Evict'ten ONCE istenmis ama sonra donen liste bayattir: onbellege yazilirsa evict geri alinir ve cift bir saat ayni (artik yanlis)
    // siniflamada kalir (spec 4.6.1: evict'in amaci tam bunu bitirmek).
    describe('uctaki liste istegi: evict ten once baslayan yanit evict i geri almaz', () => {
        const BOTH = [
            { address: USDC, symbol: 'USDC', decimals: 6, currency: 'USD' },
            { address: USDT, symbol: 'USDT', decimals: 6, currency: 'USD' },
        ]
        const listOf = (coins) => reply(200, { success: true, chains: [{ chainId: 8453, coins }] })
        // Elle serbest birakilan liste istegi: release(coins) cagrilana dek asili kalir.
        const holdList = () => {
            const slot = {}
            slot.fetchImpl = vi.fn(
                () =>
                    new Promise((resolve) => {
                        slot.release = (coins) => resolve(listOf(coins))
                    }),
            )
            return slot
        }

        it('evict ten sonra gelen eski yanit onbellege yazilmaz: sonraki cagri aga gider ve taze listeyi alir', async () => {
            const slow = holdList()
            const pending = fetchLcxStablecoins({ fetchImpl: slow.fetchImpl }) // soguk onbellek: aga gider ve asili kalir
            const quick = vi.fn(async () => listOf(BOTH))
            await fetchLcxStablecoins({ fetchImpl: quick }) // liste ucus tekillestirmesi yok: ikinci soguk cagri onbellegi doldurur
            evictLcxStablecoins() // arka planin not_a_stablecoin retinden sonra yaptigi
            slow.release(BOTH) // evict ten ONCE istenmis, simdi donen BAYAT liste
            const stale = await pending
            expect(stale.get(8453)).toEqual(new Set([USDC.toLowerCase(), USDT.toLowerCase()])) // kendi cagirana yine verilir
            const fresh = vi.fn(async () => listOf([BOTH[0]]))
            const after = await fetchLcxStablecoins({ fetchImpl: fresh })
            expect(fresh).toHaveBeenCalledTimes(1)
            expect(after.get(8453)).toEqual(new Set([USDC.toLowerCase()]))
        })

        it('onbellek bos iken de: evict ten once baslayan tek istegin yaniti evict ten sonra yazilmaz', async () => {
            const slow = holdList()
            const pending = fetchLcxStablecoins({ fetchImpl: slow.fetchImpl })
            evictLcxStablecoins()
            slow.release(BOTH)
            await pending
            const next = vi.fn(async () => listOf(BOTH))
            await fetchLcxStablecoins({ fetchImpl: next })
            expect(next).toHaveBeenCalledTimes(1)
        })

        it('evict ten SONRA baslayan istek normal onbellege yazar (nesil sayaci yeni istegi engellemez)', async () => {
            evictLcxStablecoins()
            const fetchImpl = vi.fn(async () => listOf(BOTH))
            await fetchLcxStablecoins({ fetchImpl })
            await fetchLcxStablecoins({ fetchImpl })
            expect(fetchImpl).toHaveBeenCalledTimes(1)
        })

        it('_resetLcxCaches da ucustaki liste yanitini gecersiz sayar', async () => {
            const slow = holdList()
            const pending = fetchLcxStablecoins({ fetchImpl: slow.fetchImpl })
            _resetLcxCaches()
            slow.release(BOTH)
            await pending
            const next = vi.fn(async () => listOf(BOTH))
            await fetchLcxStablecoins({ fetchImpl: next })
            expect(next).toHaveBeenCalledTimes(1)
        })
    })
})

describe('fetchLcxStocks', () => {
    const ROW = {
        chainId: 8453,
        address: '0xb2000000000000000000001e800a7f5189430cD0',
        symbol: 'TSLAC',
        name: 'Tesla (Coinbase Tokenized Stocks)',
        decimals: 8,
        issuer: 'coinbase',
        underlying: 'TSLA',
        category: 'stocks',
        priceUsd: 388.61280861,
        priceSource: 'Chainlink Coinbase TSLA on Base',
        priceUpdatedAt: 1795071867,
        marketHours: 'us_equities',
        depthUsd: 252144.395038,
    }
    const body = (extra = {}) => ({ success: true, usEquitiesOpen: true, asOf: 1795100000000, rows: [ROW], ...extra })

    it('GET {VITE_API_URL}/lcx/stocks?v=2 (govde yok); v2 olmayan 200 -> { usEquitiesOpen, asOf, rows, unref: null } satirlar aynen', async () => {
        const fetchImpl = fetchOf(reply(200, body()))
        const out = await fetchLcxStocks({ fetchImpl })
        const [url, init] = fetchImpl.mock.calls[0]
        expect(url).toBe('https://api.example.test/lcx/stocks?v=2')
        expect(init.method).toBe('GET')
        expect(init.body).toBeUndefined()
        expect(out).toEqual({ usEquitiesOpen: true, asOf: 1795100000000, rows: [ROW], unref: null })
    })

    it('usEquitiesOpen false ve bos satir listesi gecerli govdedir', async () => {
        const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, body({ usEquitiesOpen: false, rows: [] }))) })
        expect(out).toEqual({ usEquitiesOpen: false, asOf: 1795100000000, rows: [], unref: null })
    })

    describe('v2 govdesi (referanssiz hisseler)', () => {
        const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
        // Sunucunun referanssiz satiri (server/utils/lcxUnreferenced.js buildUnreferencedRows): priceUsd null, referenced false.
        const HIMSC = {
            chainId: 8453,
            address: '0xc10000000000000000000000000000000000c0de',
            symbol: 'HIMSC',
            name: 'Hims & Hers (Coinbase Tokenized Stocks)',
            decimals: 8,
            issuer: 'coinbase',
            underlying: 'HIMS',
            category: 'stocks',
            priceUsd: null,
            priceSource: null,
            priceUpdatedAt: null,
            marketHours: 'us_equities',
            depthUsd: 48000,
            referenced: false,
            mode: 'full',
            marketUsd: 15.34,
            marketUpdatedAt: 1795361940,
        }
        const v2Body = (extra = {}) => ({
            success: true,
            v: 2,
            usEquitiesOpen: false,
            asOf: 1795362000000,
            unreferenced: UNREF_CFG,
            rows: [ROW, HIMSC],
            ...extra,
        })

        it('v:2 ve gecerli unreferenced -> satirlar (referanssiz dahil) ve unref (normallestirilmis) doner', async () => {
            const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body())) })
            expect(out).toEqual({ usEquitiesOpen: false, asOf: 1795362000000, rows: [ROW, HIMSC], unref: UNREF_CFG })
            expect(Object.isFrozen(out.unref)).toBe(true)
        })

        it('v:2 ve yalniz capUsd gecerli -> unref kalan alanlari null ile doner, satirlar korunur', async () => {
            const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ unreferenced: { capUsd: 1000 } }))) })
            expect(out.unref).toEqual({ mode: null, capUsd: 1000, sellCapUsd: null, maxSlippageBps: null })
            expect(out.rows).toEqual([ROW, HIMSC])
        })

        it('v sayi 2 degilse (undefined, 1, 3, "2", true, null) eski bicim: unref null, referenced:false satir atilir', async () => {
            for (const v of [undefined, 1, 3, '2', true, null]) {
                const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ v }))) })
                expect(out, String(v)).toEqual({ usEquitiesOpen: false, asOf: 1795362000000, rows: [ROW], unref: null })
            }
        })

        it('bozuk unreferenced (yok, null, dizi, capUsd 0 / ondalik / dize / eksik) -> eski bicim: unref null, referanssiz satir atilir', async () => {
            const bad = [undefined, null, [], 'x', {}, { capUsd: 0 }, { capUsd: -1 }, { capUsd: 1000.5 }, { capUsd: '1000' }, { mode: 'on' }]
            for (const unreferenced of bad) {
                const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ unreferenced }))) })
                expect(out, JSON.stringify(unreferenced)).toEqual({ usEquitiesOpen: false, asOf: 1795362000000, rows: [ROW], unref: null })
            }
        })

        it('eski bicimde yalniz referenced === false satir atilir: referenced yok / true / nesne olmayan satir kalir', async () => {
            const kept = { ...ROW, referenced: true }
            const noFlag = { ...ROW, symbol: 'TSLAD' }
            const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, body({ rows: [kept, HIMSC, noFlag, null, 'x'] }))) })
            expect(out.rows).toEqual([kept, noFlag, null, 'x'])
            expect(out.unref).toBeNull()
        })

        it('v2 govdesinde de rows / usEquitiesOpen dogrulamasi gecerli (bozuksa LcxUnavailableError); bozuk asOf null olur', async () => {
            await expect(fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ rows: 'x' }))) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
            })
            await expect(fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ usEquitiesOpen: 'yes' }))) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
            })
            const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, v2Body({ asOf: 'x' }))) })
            expect(out.asOf).toBeNull()
        })
    })

    it('asOf yoksa ya da sayi degilse null (eski sunucu)', async () => {
        for (const asOf of [undefined, null, 'x', NaN]) {
            const out = await fetchLcxStocks({ fetchImpl: fetchOf(reply(200, body({ asOf }))) })
            expect(out.asOf, String(asOf)).toBeNull()
        }
    })

    it('200 ama bozuk govde (success:true degil, rows dizi degil, usEquitiesOpen mantiksal degil, JSON degil) -> LcxUnavailableError', async () => {
        const bad = [
            reply(200, { success: false, usEquitiesOpen: true, rows: [] }),
            reply(200, { usEquitiesOpen: true, rows: [] }),
            reply(200, body({ rows: 'x' })),
            reply(200, body({ rows: undefined })),
            reply(200, body({ rows: null })),
            reply(200, body({ rows: {} })),
            reply(200, body({ usEquitiesOpen: 'yes' })),
            reply(200, body({ usEquitiesOpen: undefined })),
            reply(200, null),
            notJson(200),
        ]
        for (const res of bad) {
            await expect(fetchLcxStocks({ fetchImpl: fetchOf(res) })).rejects.toMatchObject({ name: 'LcxUnavailableError' })
        }
    })

    it('200 olmayan durumlar -> LcxUnavailableError (reason sunucudan: 503, 429; digerleri upstream_5xx)', async () => {
        await expect(fetchLcxStocks({ fetchImpl: fetchOf(unavailable503('disabled')) })).rejects.toMatchObject({
            name: 'LcxUnavailableError',
            reason: 'disabled',
        })
        await expect(
            fetchLcxStocks({ fetchImpl: fetchOf(reply(429, { success: false, code: 'lcx_unavailable', reason: 'rate_limited' })) }),
        ).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'rate_limited' })
        for (const status of [500, 502, 401, 404, 302]) {
            await expect(fetchLcxStocks({ fetchImpl: fetchOf(reply(status, { success: false })) })).rejects.toMatchObject({
                name: 'LcxUnavailableError',
                reason: 'upstream_5xx',
            })
        }
    })

    it('bilincli red durum kodlari (400/409/410/422) bu uc icin de LcxUnavailableError olur (LcxRefusalError DEGIL)', async () => {
        for (const status of [400, 409, 410, 422]) {
            const err = await fetchLcxStocks({
                fetchImpl: fetchOf(reply(status, { success: false, code: 'bad_request' })),
            }).catch((e) => e)
            expect(err).toBeInstanceOf(LcxUnavailableError)
            expect(err).not.toBeInstanceOf(LcxRefusalError)
            expect(err.reason).toBe('upstream_5xx')
        }
    })

    it('ag hatasi -> network; 5000 ms asimi -> timeout', async () => {
        await expect(fetchLcxStocks({ fetchImpl: vi.fn(networkFail) })).rejects.toMatchObject({
            name: 'LcxUnavailableError',
            reason: 'network',
        })
        const fetchImpl = vi.fn(() => new Promise(() => {}))
        const p = fetchLcxStocks({ fetchImpl })
        const assertion = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(5000)
        await assertion
    })

    it('onbellek YOK: iki ardisik cagri iki fetch', async () => {
        const fetchImpl = vi.fn(async () => reply(200, body()))
        await fetchLcxStocks({ fetchImpl })
        await fetchLcxStocks({ fetchImpl })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('basarisizlik sonraki cagriyi etkilemez; _resetLcxCaches gerekmez', async () => {
        const fetchImpl = vi
            .fn()
            .mockImplementationOnce(async () => unavailable503('timeout'))
            .mockImplementationOnce(async () => reply(200, body()))
        await expect(fetchLcxStocks({ fetchImpl })).rejects.toBeInstanceOf(LcxUnavailableError)
        expect((await fetchLcxStocks({ fetchImpl })).rows).toHaveLength(1)
    })

    it('liste suresi 5000 ms: 4999 ms de bekler (ne teklif suresi 6000, ne eski 4000)', async () => {
        const fetchImpl = vi.fn(() => new Promise(() => {}))
        let settled = false
        const p = fetchLcxStocks({ fetchImpl })
        p.catch(() => {}).finally(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(4999)
        expect(settled).toBe(false)
        const assertion = expect(p).rejects.toMatchObject({ name: 'LcxUnavailableError', reason: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await assertion
    })
})
