// ChainSelect -- ag secimi acilir listesi (Hisseler sekmesi + hisse alim ekrani ortak).
// DOM yok (SSR): "acik" gorunum open ref'ini render oncesi yazarak, olaylar bilesenin kendi islevlerini
// (toggle / choose / belge dinleyicileri) cagirarak olculur. Gercek tarayici davranisi (konum, kaydirma, odak) ayrica
// elle/CDP ile dogrulanir; burada mantik ve isaretleme kilitlenir.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

import { createApp, captureInstance, render, createTestI18n } from '../../test-utils/ssrRender.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import ChainSelect from './ChainSelect.vue'

const OPTIONS = [
    { value: 'all', label: 'All', logo: null },
    { value: 1, label: 'Ethereum', logo: '/chains/eth.png' },
    { value: 56, label: 'BNB Smart Chain', logo: '/chains/bsc.png' },
    { value: 42161, label: 'Arbitrum One', logo: '/chains/arb.png' },
]

// SSR HTML'i sablon yorumlarini tasir; iddialar yorum metnine takilmasin.
const clean = (h) => h.replace(/<!--[\s\S]*?-->/g, '')

// { html, state, emitted }: acik=true ise open ref'i render oncesi yazilir; pick olaylari emitted'a toplanir.
async function mount(props, { acik = false } = {}) {
    const emitted = []
    const app = createApp(ChainSelect, { props: { options: OPTIONS, label: 'Network selection', ...props, onPick: (v) => emitted.push(v) }, use: [createTestI18n('en')] })
    const holder = captureInstance(app, 'ChainSelect', (instance) => { if (acik) instance.setupState.open = true })
    const html = clean(await render(app))
    return { html, state: holder.instance.setupState, emitted }
}

const butonlar = (html) => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
const secenekler = (html) => butonlar(html).filter((b) => b.includes('role="option"'))
const metin = (parca) => parca.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
const tetik = (html) => html.match(/<button\b[^>]*data-chain-select-trigger[^>]*>[\s\S]*?<\/button>/)[0]

const SRC = readFileSync(fileURLToPath(new URL('./ChainSelect.vue', import.meta.url)), 'utf8')

afterEach(() => { vi.unstubAllGlobals() })

describe('ChainSelect -- kapali hal', () => {
    it('TEK dugme: secili secenegin logosu + adi + ok; liste ve secenekler DOM te YOK', async () => {
        const { html } = await mount({ selected: 56 })
        const dugme = tetik(html)

        expect(butonlar(html)).toHaveLength(1)
        expect(metin(dugme)).toBe('BNB Smart Chain')
        expect(dugme).toContain('src="/chains/bsc.png"')
        expect(dugme).toContain('alt="BNB Smart Chain"')
        expect(dugme).toContain('<svg') // ok
        expect(html).not.toContain('role="listbox"')
        expect(html).not.toContain('data-chain-select-list')
        expect(html).not.toContain('role="option"')
        expect(html).not.toContain('data-chain-select-option')
    })

    it('Tumu (logosuz secenek) secili: dugmede yalniz ad, logo yok', async () => {
        const { html } = await mount({ selected: 'all' })
        const dugme = tetik(html)

        expect(metin(dugme)).toBe('All')
        expect(dugme).not.toContain('<img')
    })

    it('erisilebilirlik: aria-haspopup=listbox, aria-expanded=false, type=button', async () => {
        const { html } = await mount({ selected: 1 })
        const dugme = tetik(html)

        expect(dugme).toContain('aria-haspopup="listbox"')
        expect(dugme).toContain('aria-expanded="false"')
        expect(dugme).toContain('type="button"')
    })

    it('secili deger yoksa dugmede etiket gorunur (yanlis bir agi secili gostermez)', async () => {
        const { html } = await mount({ selected: 999 })

        expect(metin(tetik(html))).toBe('Network selection')
    })

    it('secili deger sayi ya da metin gelse de ayni secenege denk gelir', async () => {
        const { html } = await mount({ selected: '56' })

        expect(metin(tetik(html))).toBe('BNB Smart Chain')
    })
})

describe('ChainSelect -- acik hal', () => {
    it('secenekler bugunku cip sirasiyla; her satirda logo + ad (Tumu logosuz)', async () => {
        const { html } = await mount({ selected: 1 }, { acik: true })
        const satirlar = secenekler(html)

        expect(satirlar.map(metin)).toEqual(['All', 'Ethereum', 'BNB Smart Chain', 'Arbitrum One'])
        expect(satirlar[0]).not.toContain('<img')
        for (const [i, src] of ['/chains/eth.png', '/chains/bsc.png', '/chains/arb.png'].entries()) {
            const satir = satirlar[i + 1]
            expect(satir.match(/<img/g)).toHaveLength(1)
            expect(satir).toContain(`src="${src}"`)
            expect(satir).toMatch(/alt="[^"]+"/)
            expect(satir).toContain('w-4 h-4')
            expect(satir).toContain('rounded-full')
        }
    })

    it('liste role=listbox, adi etiket; dugmede aria-expanded=true', async () => {
        const { html } = await mount({ selected: 1 }, { acik: true })

        expect(html).toMatch(/<div[^>]*role="listbox"[^>]*data-chain-select-list/)
        expect(html).toMatch(/role="listbox"[^>]*aria-label="Network selection"/)
        expect(tetik(html)).toContain('aria-expanded="true"')
    })

    it('satirlar role=option; YALNIZ secilide aria-selected=true ve onay isareti', async () => {
        const { html } = await mount({ selected: 56 }, { acik: true })
        const satirlar = secenekler(html)

        expect(satirlar).toHaveLength(OPTIONS.length)
        expect(satirlar.every((s) => s.includes('type="button"'))).toBe(true)
        expect(satirlar.map((s) => s.includes('aria-selected="true"'))).toEqual([false, false, true, false])
        expect(satirlar.map((s) => s.includes('aria-selected="false"'))).toEqual([true, true, false, true])
        expect(satirlar.map((s) => s.includes('data-chain-select-check'))).toEqual([false, false, true, false])
    })

    it('Tumu secili: ilk satir secili, ag satirlarinda onay isareti yok', async () => {
        const { html } = await mount({ selected: 'all' }, { acik: true })
        const satirlar = secenekler(html)

        expect(satirlar.map((s) => s.includes('aria-selected="true"'))).toEqual([true, false, false, false])
        expect(satirlar.filter((s) => s.includes('data-chain-select-check'))).toHaveLength(1)
    })

    it('liste dugmenin ustunde mutlak konumlu ve yuksekligi sinirli; DIKEY kayar, YATAY kaymaz', async () => {
        const { html } = await mount({ selected: 1 }, { acik: true })
        const liste = html.match(/<div[^>]*data-chain-select-list[^>]*>/)[0]

        expect(liste).toMatch(/\babsolute\b/)
        expect(liste).toMatch(/\bmax-h-\d+/)
        expect(liste).toContain('overflow-y-auto')
        expect(liste).toContain('overflow-x-hidden')
        expect(liste).not.toContain('overflow-x-auto')
    })
})

describe('ChainSelect -- etkilesim', () => {
    it('dugme acip kapatir (toggle); acilinca belgeye tiklama ve Escape dinleyicileri takilir, kapaninca sokulur', async () => {
        const document = { addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null }
        vi.stubGlobal('document', document)
        const { state } = await mount({ selected: 1 })

        expect(state.open).toBe(false)
        state.toggle()
        expect(state.open).toBe(true)
        expect(document.addEventListener.mock.calls.map(([tur]) => tur).sort()).toEqual(['click', 'keydown'])

        state.toggle()
        expect(state.open).toBe(false)
        expect(document.removeEventListener.mock.calls.map(([tur]) => tur).sort()).toEqual(['click', 'keydown'])
        // sokulen islevler takilanlarla AYNI (aksi halde removeEventListener sessizce hicbir sey yapmaz)
        for (const tur of ['click', 'keydown']) {
            const takilan = document.addEventListener.mock.calls.find(([t]) => t === tur)[1]
            const sokulen = document.removeEventListener.mock.calls.find(([t]) => t === tur)[1]
            expect(sokulen).toBe(takilan)
        }
    })

    it('bir secenege basinca ORIJINAL deger yayilir ve liste kapanir', async () => {
        const { state, emitted } = await mount({ selected: 1 })
        state.toggle()

        state.choose(OPTIONS[2])

        expect(emitted).toEqual([56])
        expect(state.open).toBe(false)
    })

    it('Tumu secenegi metin degerini yayar (sayiya cevrilmez)', async () => {
        const { state, emitted } = await mount({ selected: 1 })
        state.toggle()

        state.choose(OPTIONS[0])

        expect(emitted).toEqual(['all'])
        expect(typeof emitted[0]).toBe('string')
    })

    it('secili secenege tekrar basmak da yayar (eski cip davranisi) ve kapatir', async () => {
        const { state, emitted } = await mount({ selected: 1 })
        state.toggle()

        state.choose(OPTIONS[1])

        expect(emitted).toEqual([1])
        expect(state.open).toBe(false)
    })

    it('Escape listeyi kapatir; baska tus kapatmaz', async () => {
        const document = { addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null }
        vi.stubGlobal('document', document)
        const { state } = await mount({ selected: 1 })
        state.toggle()
        const tusa = document.addEventListener.mock.calls.find(([tur]) => tur === 'keydown')[1]

        tusa({ key: 'ArrowDown' })
        expect(state.open).toBe(true)
        tusa({ key: 'Escape' })
        expect(state.open).toBe(false)
    })

    it('disari tiklama kapatir; kokun ICINDEKI tiklama (acan dugme dahil) kapatmaz', async () => {
        const document = { addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null }
        vi.stubGlobal('document', document)
        const { state } = await mount({ selected: 1 })
        const ic = { id: 'ic' }
        const dis = { id: 'dis' }
        state.root = { contains: (dugum) => dugum === ic } // SSR'da sablon ref'i dolmaz: kok elle verilir
        state.toggle()
        const tikla = document.addEventListener.mock.calls.find(([tur]) => tur === 'click')[1]

        tikla({ target: ic })
        expect(state.open).toBe(true)
        tikla({ target: dis })
        expect(state.open).toBe(false)
    })

    it('odak Tab ile disari cikinca kapanir; kok icinde kalan ya da bos (relatedTarget) odak kapatmaz', async () => {
        const { state } = await mount({ selected: 1 })
        const ic = { id: 'ic' }
        state.root = { contains: (dugum) => dugum === ic }

        state.toggle()
        state.onFocusOut({ relatedTarget: ic })
        expect(state.open).toBe(true)
        state.onFocusOut({ relatedTarget: null })
        expect(state.open).toBe(true)
        state.onFocusOut({ relatedTarget: { id: 'dis' } })
        expect(state.open).toBe(false)
    })

    it('kaynak: dugme toggle e, satirlar choose a bagli; dinleyiciler kaldirilirken sokulur', () => {
        const kod = yorumsuz(SRC)

        expect(kod).toContain('@click="toggle"')
        expect(kod).toContain('@click="choose(o)"')
        expect(kod).toMatch(/onBeforeUnmount\(detach\)/)
    })
})

describe('Ag secimi acilir listeleri -- yatay kaydirma YOK (kaynak)', () => {
    const oku = (yol) => readFileSync(fileURLToPath(new URL(yol, import.meta.url)), 'utf8')
    // Yorumlar atilir: aciklama metni "overflow-x-auto" dese bile iddia yalniz gercek siniflari olcer.
    const DOSYALAR = {
        'ChainSelect.vue': SRC,
        'StockChainPicker.vue': oku('./StockChainPicker.vue'),
        'Home.vue Hisseler ag secimi': (() => {
            const home = oku('../Home.vue')
            const bas = home.indexOf('data-stock-chips')
            // ag secimi blogu: data-stock-chips kabindan sonraki ilk satir listesine kadar
            return home.slice(bas - 200, home.indexOf('visibleStockGroups', bas))
        })(),
    }

    for (const [ad, kaynak] of Object.entries(DOSYALAR)) {
        it(`${ad}: sablonda overflow-x-auto yok`, () => {
            expect(kaynak.length).toBeGreaterThan(100)
            expect(yorumsuz(kaynak)).not.toContain('overflow-x-auto')
        })
    }

    it('Home.vue Hisseler ag secimi ChainSelect kullanir; eski cip dugmesi (data-stock-chip) kalmadi', () => {
        const blok = DOSYALAR['Home.vue Hisseler ag secimi']

        expect(blok).toContain('<ChainSelect')
        expect(yorumsuz(blok)).not.toMatch(/data-stock-chip(?![-\w])/)
    })

    it('StockChainPicker.vue ChainSelect kullanir; eski cip dugmesi kalmadi', () => {
        const kod = yorumsuz(DOSYALAR['StockChainPicker.vue'])

        expect(kod).toContain('<ChainSelect')
        expect(kod).not.toContain('data-stock-chain-chip=')
        expect(kod).not.toContain(':data-stock-chain-chip')
    })
})
