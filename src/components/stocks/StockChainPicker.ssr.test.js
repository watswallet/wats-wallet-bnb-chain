// StockChainPicker -- hisse sayfasi ag secici. Cok agda acilir liste (ChainSelect), tek agda sade etiket.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

import { createApp, captureInstance, render, createTestI18n } from '../../test-utils/ssrRender.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import { companyRows } from '../../utils/stocks/stockCompanies'
import StockChainPicker from './StockChainPicker.vue'
import { chainLogo } from '../../utils/chainLogo'

const rows = (u, issuer) => companyRows(u, { xstocksEnabled: true }).filter((r) => r.issuer === issuer)
const clean = (h) => h.replace(/<!--[\s\S]*?-->/g, '')
// DOM yok (SSR, tiklama atilamaz): acik=true ise icteki ChainSelect in open ref i render oncesi yazilir.
// Donen picks: picker in yaydigi pick degerleri; secici: ChainSelect in ic durumu (choose cagrisi icin).
async function mount(props, locale = 'en', { acik = false } = {}) {
    const picks = []
    const app = createApp(StockChainPicker, { props: { ...props, onPick: (v) => picks.push(v) }, use: [createTestI18n(locale)] })
    const holder = captureInstance(app, 'ChainSelect', (instance) => { if (acik) instance.setupState.open = true })
    const out = clean(await render(app))
    return { out, picks, secici: holder.instance?.setupState ?? null }
}
const html = async (props, locale, secenekler) => (await mount(props, locale, secenekler)).out
const SRC = readFileSync(fileURLToPath(new URL('./StockChainPicker.vue', import.meta.url)), 'utf8')
const multi = () => ['TSLA', 'NVDA', 'AMZN', 'MSFT', 'CRCL', 'MSTR', 'SPY'].find((u) => rows(u, 'xstocks').length > 1)
const secenekler = (out) => out.match(/<button\b[^>]*role="option"[^>]*>[\s\S]*?<\/button>/g) ?? []
const tetik = (out) => out.match(/<button\b[^>]*data-chain-select-trigger[^>]*>[\s\S]*?<\/button>/)[0]
const metin = (parca) => parca.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()

describe('StockChainPicker.vue', () => {
    it('cok agli xStocks, kapali: tek dugme secili agin adini gosterir; liste ve secenekler DOM te yok', async () => {
        const r = rows(multi(), 'xstocks')
        const out = await html({ rows: r, selected: r[0].chainId })

        expect(out).toContain('data-stock-chain-chips')
        expect(out.match(/data-chain-select-trigger/g)).toHaveLength(1)
        expect(tetik(out)).toContain('aria-haspopup="listbox"')
        expect(tetik(out)).toContain('aria-expanded="false"')
        expect(metin(tetik(out))).not.toBe('')
        expect(out).not.toContain('role="listbox"')
        expect(out).not.toContain('role="option"')
        expect(out).not.toContain('data-stock-chain-label')
    })

    it('cok agli xStocks, acik: her ag icin bir satir (satir sirasi), secili olan aria-selected=true', async () => {
        const r = rows(multi(), 'xstocks')
        const out = await html({ rows: r, selected: r[1].chainId }, 'en', { acik: true })
        const satirlar = secenekler(out)

        expect(out).toContain('role="listbox"')
        expect(satirlar).toHaveLength(r.length)
        for (const [i, row] of r.entries()) {
            expect(satirlar[i]).toContain(`data-chain-select-option="${row.chainId}"`)
            expect(satirlar[i].includes('aria-selected="true"')).toBe(i === 1)
            expect(satirlar[i].includes('aria-selected="false"')).toBe(i !== 1)
        }
        expect(tetik(out)).toContain('aria-expanded="true"')
        expect(out).not.toContain('data-stock-chain-label')
    })

    it('secili zincir metin ya da 0x onaltilik gelse de ayni satira denk gelir (eski aria-pressed kurali: sayiyla eslesme)', async () => {
        const r = rows(multi(), 'xstocks')
        const hedef = r[1].chainId
        for (const secili of [String(hedef), `0x${Number(hedef).toString(16)}`]) {
            const out = await html({ rows: r, selected: secili }, 'en', { acik: true })
            expect(secenekler(out).map((s) => s.includes('aria-selected="true"')), String(secili)).toEqual(r.map((_, i) => i === 1))
        }
    })

    it('bStocks (tek ag): liste yok, sade "Network: BNB..." etiketi', async () => {
        const r = rows('TSLA', 'bstocks')
        const out = await html({ rows: r, selected: 56 })
        expect(out).not.toContain('data-chain-select')
        expect(out).not.toContain('data-stock-chain-chips')
        expect(out).toContain('data-stock-chain-label')
        expect(out).toMatch(/Network: /)
    })

    it('cok agda dugmede ve her satirda ag logosu; tek agda etiket logosu (src chainLogo, alt ag adi)', async () => {
        const r = rows(multi(), 'xstocks')
        const kapali = await html({ rows: r, selected: r[0].chainId })
        expect(kapali.match(/<img/g)).toHaveLength(1) // yalniz dugmedeki secili ag
        expect(tetik(kapali)).toContain(`src="${chainLogo(r[0].chainId)}"`)

        const acik = await html({ rows: r, selected: r[0].chainId }, 'en', { acik: true })
        for (const satir of secenekler(acik)) expect(satir.match(/<img/g)).toHaveLength(1)
        for (const row of r) expect(acik).toContain(`src="${chainLogo(row.chainId)}"`)
        expect(acik.match(/<img/g)).toHaveLength(r.length + 1) // satirlar + dugme

        const one = await html({ rows: rows('TSLA', 'bstocks'), selected: 56 })
        expect(one.match(/<img/g)).toHaveLength(1)
        expect(one).toContain(`src="${chainLogo(56)}"`)
        expect(one).toContain('alt="BNB Smart Chain"')
    })

    it('mevcut aria-label korunur: kap role=group ve liste "Network selection" adini tasir', async () => {
        const r = rows(multi(), 'xstocks')
        const out = await html({ rows: r, selected: r[0].chainId }, 'en', { acik: true })

        expect(out).toMatch(/data-stock-chain-chips role="group" aria-label="Network selection"/)
        expect(out).toMatch(/role="listbox"[^>]*aria-label="Network selection"/)
    })

    it('tr etiketi "Ag:" ile baslar', async () => {
        const out = await html({ rows: rows('TSLA', 'bstocks'), selected: 56 }, 'tr')
        expect(out).toMatch(/Ağ: /)
    })

    it('bos satirlar -> DOM te yok', async () => {
        const out = await html({ rows: [], selected: null })
        expect(out).not.toContain('data-stock-chain')
        expect(out).not.toContain('data-chain-select')
    })

    it('bir satira basinca pick olayi zincir kimligiyle (sayi) yayilir ve liste kapanir', async () => {
        const r = rows(multi(), 'xstocks')
        const { picks, secici } = await mount({ rows: r, selected: r[0].chainId }, 'en', { acik: true })
        expect(secici.open).toBe(true)

        secici.choose({ value: r[1].chainId })

        expect(picks).toEqual([r[1].chainId])
        expect(typeof picks[0]).toBe('number')
        expect(secici.open).toBe(false)
    })

    it('kaynak: pick olayi yayar, applyNetworkChange kullanmaz, eski cip dugmesi kalmadi', () => {
        const kod = yorumsuz(SRC)
        expect(kod).toContain("$emit('pick'")
        expect(kod).not.toContain('applyNetworkChange')
        expect(kod).not.toContain('data-stock-chain-chip=')
        expect(kod).not.toContain('aria-pressed')
    })
})
