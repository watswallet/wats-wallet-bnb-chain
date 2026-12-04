// unrefConfig.js -- liste yanitindaki `unreferenced` ayar nesnesinin normallestirilmesi (referanssiz hisseler, Gorev 11).
// Gecerlilik tek sart: duz nesne ve capUsd > 0 tam sayi. Digerleri kendi tipinde degilse null olur, ayari gecersiz kilmaz.
import { describe, it, expect } from 'vitest'
import { normalizeUnrefConfig } from './unrefConfig.js'

describe('normalizeUnrefConfig', () => {
    it('tam ayar kendine esit ve dondurulmus yeni nesnedir', () => {
        const raw = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
        const out = normalizeUnrefConfig(raw)
        expect(out).toEqual({ mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 })
        expect(Object.isFrozen(out)).toBe(true)
        expect(out).not.toBe(raw) // sunucu govdesine bagli kalmaz
    })

    it('mode sell_only gecer', () => {
        expect(normalizeUnrefConfig({ mode: 'sell_only', capUsd: 1000, sellCapUsd: 5000, maxSlippageBps: 100 })).toEqual({
            mode: 'sell_only',
            capUsd: 1000,
            sellCapUsd: 5000,
            maxSlippageBps: 100,
        })
    })

    it('gecersiz ayar -> null: undefined, null, dizi, bos nesne, dize, capUsd 0 / eksi / ondalik / dize / NaN / Infinity', () => {
        const bad = [
            undefined,
            null,
            [],
            [{ capUsd: 1000 }],
            'x',
            1000,
            true,
            {},
            { capUsd: 0 },
            { capUsd: -5 },
            { capUsd: 1000.5 },
            { capUsd: '1000' },
            { capUsd: NaN },
            { capUsd: Infinity },
            { capUsd: null },
            { mode: 'on', sellCapUsd: 0, maxSlippageBps: 200 },
        ]
        for (const raw of bad) expect(normalizeUnrefConfig(raw), JSON.stringify(raw)).toBeNull()
    })

    it('yalniz capUsd varsa diger uc alan null', () => {
        expect(normalizeUnrefConfig({ capUsd: 1000 })).toEqual({ mode: null, capUsd: 1000, sellCapUsd: null, maxSlippageBps: null })
    })

    it('capUsd gecerliyken kendi tipinde olmayan alan null olur, ayari dusurmez', () => {
        const base = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
        const cases = [
            [{ mode: 'full' }, { mode: null }],
            [{ mode: 1 }, { mode: null }],
            [{ mode: null }, { mode: null }],
            [{ sellCapUsd: '0' }, { sellCapUsd: null }],
            [{ sellCapUsd: -1 }, { sellCapUsd: null }],
            [{ sellCapUsd: 1.5 }, { sellCapUsd: null }],
            [{ sellCapUsd: NaN }, { sellCapUsd: null }],
            [{ maxSlippageBps: '200' }, { maxSlippageBps: null }],
            [{ maxSlippageBps: 0 }, { maxSlippageBps: null }],
            [{ maxSlippageBps: 12.5 }, { maxSlippageBps: null }],
            [{ maxSlippageBps: Infinity }, { maxSlippageBps: null }],
        ]
        for (const [patch, expected] of cases) {
            expect(normalizeUnrefConfig({ ...base, ...patch }), JSON.stringify(patch)).toEqual({ ...base, ...expected })
        }
    })

    it('bilinmeyen ek alanlar sizmaz', () => {
        const out = normalizeUnrefConfig({ mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200, bandBps: 200, extra: { x: 1 } })
        expect(Object.keys(out).sort()).toEqual(['capUsd', 'maxSlippageBps', 'mode', 'sellCapUsd'])
    })
})
