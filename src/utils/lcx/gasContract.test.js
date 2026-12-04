import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fetchLcxBuild, _resetLcxCaches } from './client.js'
import { parseLcxGasHint, LCX_HINT_MIN, LCX_HINT_MAX } from './gas.js'

// TUKETICI SOZLESMESI: sunucunun /lcx/build `tx.gas` altin dosyasi (server/test/fixtures/lcx/build-gas-contract.golden.json; sunucu
// lcxBuildGasContract.test.js yazar, elle duzenlenmez) GERCEK fetchLcxBuild + parseLcxGasHint'ten gecer. Sunucu `gas` anahtarini
// yalniz gecerli bir ipucu icin yazar (ondalik dize, /^[1-9][0-9]{0,8}$/, LCX_HINT_MIN..LCX_HINT_MAX); istemci ayni kurali
// KENDI basina yeniden uygular (parseLcxGasHint) ve ham `tx`i oldugu gibi onbellege alir. Iki taraf birbirinden ayrilirsa ya da
// sunucu golden'a yeni bir dusman vaka eklerse bu dosya duser; vaka basina etiket test adindadir.
//
// Altin dosya sekli: { capturedFrom, request, accepted[], hostile[], erc20, missing }; her vaka { label, upstreamGas, status, body }.
const GOLDEN = JSON.parse(readFileSync(new URL('../../../../server/test/fixtures/lcx/build-gas-contract.golden.json', import.meta.url), 'utf8'))

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body })

// Vaka basina benzersiz quoteId: onbellek ve tekillestirme anahtari quoteId|alici|kayma.
let seq = 0
const buildOf = async (vaka) => {
    seq += 1
    const fetchImpl = vi.fn(async () => reply(vaka.status, structuredClone(vaka.body)))
    const params = { kind: 'swap', quoteId: `q_gas_contract_${seq}`, recipient: GOLDEN.request.recipient, slippageBps: GOLDEN.request.slippageBps }
    const out = await fetchLcxBuild(params, { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    return out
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

describe('altin dosyanin sekli', () => {
    it('anahtarlar ve vaka sekli', () => {
        expect(Object.keys(GOLDEN)).toEqual(['capturedFrom', 'request', 'accepted', 'hostile', 'erc20', 'missing'])
        // Kapsam kaybi sessiz kalmasin: sunucu vaka silerse bu sayilar duser.
        expect(GOLDEN.accepted.length).toBeGreaterThanOrEqual(4)
        expect(GOLDEN.hostile.length).toBeGreaterThanOrEqual(13)
        for (const c of [...GOLDEN.accepted, ...GOLDEN.hostile, GOLDEN.erc20, GOLDEN.missing]) {
            expect(Object.keys(c).sort(), c.label).toEqual(['body', 'label', 'status', 'upstreamGas'])
            expect(c.status, c.label).toBe(200)
        }
    })

    it('etiketler tekil (test adi ve hata iletisi vakayi tek basina gosterir)', () => {
        const etiketler = [...GOLDEN.accepted, ...GOLDEN.hostile, GOLDEN.erc20, GOLDEN.missing].map((c) => c.label)
        expect(new Set(etiketler).size).toBe(etiketler.length)
    })
})

describe('kabul edilen ipuclari (sunucu gas anahtarini yazar)', () => {
    it.each(GOLDEN.accepted.map((c) => [c.label, c]))('%s: tx.gas ondalik dize, parseLcxGasHint bigint ve pencere icinde', async (_label, vaka) => {
        const { tx } = await buildOf(vaka)

        expect(typeof tx.gas).toBe('string')
        expect(tx.gas).toMatch(/^[1-9][0-9]{0,8}$/)
        const hint = parseLcxGasHint(tx.gas)
        expect(typeof hint).toBe('bigint')
        expect(hint).toBe(BigInt(tx.gas))
        expect(hint >= LCX_HINT_MIN && hint <= LCX_HINT_MAX).toBe(true)
        expect(Object.keys(tx)).toEqual(['to', 'data', 'value', 'gas'])
    })
})

describe('dusman, ERC-20 ve eksik ipuclari (sunucu anahtari hic yazmaz)', () => {
    const DIGERLERI = [...GOLDEN.hostile, GOLDEN.erc20, GOLDEN.missing]
    it.each(DIGERLERI.map((c) => [c.label, c]))('%s: tx.gas anahtari yok, ipucu null', async (_label, vaka) => {
        const { tx } = await buildOf(vaka)

        expect(Object.hasOwn(tx, 'gas')).toBe(false)
        expect(parseLcxGasHint(tx.gas)).toBeNull()
        expect(Object.keys(tx)).toEqual(['to', 'data', 'value'])
    })
})
