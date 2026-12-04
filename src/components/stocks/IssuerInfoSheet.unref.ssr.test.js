// IssuerInfoSheet.vue + IssuerSwitch.vue -- referanssiz LCX satirinin "Fark ne?" hucreleri (Gorev 19; spec 5.4 "Ihracci penceresi").
// Pencere `lcxUnref` (ihracci -> true) alir: referanssiz satirli LCX ihraccisinin "how" / "closed" hucreleri `stockIssuer.diff.cell.{how,closed}.lcxUnref`
// metnini yazar; digerleri (referansli LCX ihraccisi, bStocks, xStocks) bugunku metinlerinde KALIR. Mevcut `how.lcx` / `closed.lcx` metinleri degismez
// (IssuerInfoSheet.lcx.ssr.test.js yesil kalir). IssuerSwitch `lcxUnref`'i secenek satirlarindan (`isLcxIssuer && isUnreferencedRow`) kurar.
// Metinler locale dosyalarindan okunur (Gorev 10); `lcxUnref` OKUNURKEN `Object.hasOwn` kullanilir (ihracci kimligi `constructor` gibi miras ad olabilir).
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js KULLANIM notu).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

import { createApp, render, createTestI18n, captureInstance } from '../../test-utils/ssrRender.js'
import { yorumsuz } from '../../test-utils/kaynakTarama.js'
import { issuerOptions } from '../../utils/stocks/stockCompanies'
import { stockEntry, setLcxStockRows, _resetLcxStockRows } from '../../utils/tokenizedStocks'
import en from '../../i18n/locales/en.json'
import tr from '../../i18n/locales/tr.json'
import IssuerInfoSheet from './IssuerInfoSheet.vue'
import IssuerSwitch from './IssuerSwitch.vue'

const clean = (html) => html.replace(/<!--[\s\S]*?-->/g, '')
// Kaynak kilitleri YORUMSUZ metni okur: bir yorum ya da kullanilmayan satir kilidi saglayamaz.
const readCode = (name) => yorumsuz(readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8'))
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()

const sheet = async (props, locale = 'en') => clean(await render(createApp(IssuerInfoSheet, { props, use: [createTestI18n(locale)] })))
const cards = (out) => [...out.matchAll(/data-issuer-card="([^"]+)"/g)].map((m) => m[1])
// Bir ihracci kartinin HTML'i: kart isaretinden sonraki karta (yoksa sayfa sonuna) kadar.
const card = (out, issuer) => {
    const at = out.indexOf(`data-issuer-card="${issuer}"`)
    expect(at, `${issuer} karti yok`).toBeGreaterThan(-1)
    const next = cards(out).map((i) => out.indexOf(`data-issuer-card="${i}"`)).filter((i) => i > at)
    return next.length ? out.slice(at, Math.min(...next)) : out.slice(at)
}

// Beklenen metinler locale dosyalarindan (Gorev 10 ile kilitli): yeni (referanssiz) ve eski (referansli LCX) hucre metinleri.
const NEW_HOW_EN = en.stockIssuer.diff.cell.how.lcxUnref
const NEW_CLOSED_EN = en.stockIssuer.diff.cell.closed.lcxUnref
const OLD_HOW_EN = en.stockIssuer.diff.cell.how.lcx
const OLD_CLOSED_EN = en.stockIssuer.diff.cell.closed.lcx
const LCX_NETWORKS = { coinbase: 'Base', ondo: 'BNB Smart Chain' }

describe('IssuerInfoSheet.vue -- lcxUnref: referanssiz ihraccinin hucreleri (Gorev 19)', () => {
    it('metin pinleri: yeni ve eski hucre metinleri farkli, ikisi de dolu (locale dosyalarindan)', () => {
        for (const m of [NEW_HOW_EN, NEW_CLOSED_EN, OLD_HOW_EN, OLD_CLOSED_EN]) expect(m.length).toBeGreaterThan(20)
        expect(NEW_HOW_EN).not.toBe(OLD_HOW_EN)
        expect(NEW_CLOSED_EN).not.toBe(OLD_CLOSED_EN)
        expect(NEW_HOW_EN).toBe("Traded on LCX Liberty DEX. This stock has no Chainlink reference price. Each quote is compared with the token's market price (CoinGecko). Each purchase is limited.")
        expect(NEW_CLOSED_EN).toBe("You can trade while the US market is closed. But the token's price can move away from the share's last close. The wallet cannot see that.")
    })

    it('lcxUnref { ondo: true }: ondo karti yeni how / closed metnini tasir, eski metin YOK', async () => {
        const out = await sheet({ issuers: ['bstocks', 'ondo'], lcxNetworks: { ondo: 'BNB Smart Chain' }, lcxUnref: { ondo: true } })
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(NEW_HOW_EN)
        expect(ondo).toContain(NEW_CLOSED_EN)
        expect(ondo).not.toContain(OLD_HOW_EN)
        expect(ondo).not.toContain(OLD_CLOSED_EN)
        // ag hucresi ve kart alt metni degismez
        expect(ondo).toContain('Only BNB Smart Chain')
        expect(ondo).toContain('Tokenized stock via LCX Liberty DEX')
        // bStocks sutunu LCX metni tasimaz
        expect(card(out, 'bstocks')).not.toContain(NEW_HOW_EN)
        expect(card(out, 'bstocks')).toContain('Open 24/7')
        // yeni metin yalniz bir kez (tek LCX sutunu)
        expect(text(out).split(NEW_HOW_EN)).toHaveLength(2)
    })

    it('lcxUnref verilmezse ya da {} ise: eski metinler (bugunku cikti), yeni metin YOK', async () => {
        for (const extra of [{}, { lcxUnref: {} }, { lcxUnref: Object.create(null) }]) {
            const out = await sheet({ issuers: ['bstocks', 'ondo'], lcxNetworks: { ondo: 'BNB Smart Chain' }, ...extra })
            const ondo = text(card(out, 'ondo'))
            expect(ondo).toContain(OLD_HOW_EN)
            expect(ondo).toContain(OLD_CLOSED_EN)
            expect(text(out)).not.toContain(NEW_HOW_EN)
            expect(text(out)).not.toContain(NEW_CLOSED_EN)
        }
    })

    it("karma ['bstocks','coinbase','ondo'] + { ondo: true }: coinbase ESKI, ondo YENI metin", async () => {
        const out = await sheet({ issuers: ['bstocks', 'coinbase', 'ondo'], lcxNetworks: LCX_NETWORKS, lcxUnref: { ondo: true } })
        expect(cards(out)).toEqual(['bstocks', 'coinbase', 'ondo'])
        const coinbase = text(card(out, 'coinbase'))
        expect(coinbase).toContain(OLD_HOW_EN)
        expect(coinbase).toContain(OLD_CLOSED_EN)
        expect(coinbase).not.toContain(NEW_HOW_EN)
        expect(coinbase).not.toContain(NEW_CLOSED_EN)
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(NEW_HOW_EN)
        expect(ondo).toContain(NEW_CLOSED_EN)
        expect(ondo).not.toContain(OLD_HOW_EN)
        expect(ondo).not.toContain(OLD_CLOSED_EN)
    })

    it('deger yalniz tam true ise yeni metin: { ondo: false } / { ondo: "true" } / { ondo: 1 } eski metinde kalir', async () => {
        for (const v of [false, 'true', 1, null]) {
            const out = await sheet({ issuers: ['bstocks', 'ondo'], lcxNetworks: { ondo: 'BNB Smart Chain' }, lcxUnref: { ondo: v } })
            const ondo = text(card(out, 'ondo'))
            expect(ondo, String(v)).toContain(OLD_HOW_EN)
            expect(ondo, String(v)).not.toContain(NEW_HOW_EN)
        }
    })

    it("miras adli ihracci ('constructor'): { constructor: true } cokmez ve yeni metni yazar; {} ise miras uyeyi OKUMAZ (eski metin, function / object sizmaz)", async () => {
        const unref = await sheet({ issuers: ['bstocks', 'constructor'], lcxNetworks: {}, lcxUnref: { constructor: true } })
        const u = text(card(unref, 'constructor'))
        expect(u).toContain('Constructor')
        expect(u).toContain(NEW_HOW_EN)
        expect(u).toContain(NEW_CLOSED_EN)
        expect(u).not.toMatch(/stockIssuer\.|function|\[object/)

        const old = await sheet({ issuers: ['bstocks', 'constructor'], lcxNetworks: {}, lcxUnref: {} })
        const o = text(card(old, 'constructor'))
        expect(o).toContain(OLD_HOW_EN)
        expect(o).toContain(OLD_CLOSED_EN)
        expect(o).not.toMatch(/stockIssuer\.|function|\[object/)

        // Baska ihracci icin verilen kayit miras ada sizmaz.
        const other = await sheet({ issuers: ['bstocks', 'constructor'], lcxNetworks: {}, lcxUnref: { ondo: true } })
        expect(text(card(other, 'constructor'))).toContain(OLD_HOW_EN)
    })

    it('tr dilinde: yeni how / closed metni Turkce, eski metin yok', async () => {
        const out = await sheet({ issuers: ['bstocks', 'ondo'], lcxNetworks: { ondo: 'BNB Smart Chain' }, lcxUnref: { ondo: true } }, 'tr')
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(tr.stockIssuer.diff.cell.how.lcxUnref)
        expect(ondo).toContain(tr.stockIssuer.diff.cell.closed.lcxUnref)
        expect(ondo).not.toContain(tr.stockIssuer.diff.cell.how.lcx)
        expect(ondo).not.toContain(tr.stockIssuer.diff.cell.closed.lcx)
    })

    it('statik sutunlar (bStocks / xStocks) lcxUnref verilse de kendi metninde kalir', async () => {
        const out = await sheet({ issuers: ['bstocks', 'xstocks'], networks: 'Ethereum', lcxUnref: { bstocks: true, xstocks: true } })
        expect(text(card(out, 'bstocks'))).toContain('Open 24/7')
        expect(text(card(out, 'xstocks'))).toContain('Buying is closed, selling is open')
        expect(text(out)).not.toContain(NEW_HOW_EN)
    })

    it('kaynak: yeni anahtarlar `lcxCellKey` ile secilir; `LCX_CELL_KEYS` satiri yerinde; okuma Object.hasOwn ile', () => {
        const src = readCode('./IssuerInfoSheet.vue')
        expect(src).toContain("const LCX_CELL_KEYS = { how: 'stockIssuer.diff.cell.how.lcx', closed: 'stockIssuer.diff.cell.closed.lcx' }")
        expect(src).toContain("const LCX_UNREF_CELL_KEYS = { how: 'stockIssuer.diff.cell.how.lcxUnref', closed: 'stockIssuer.diff.cell.closed.lcxUnref' }")
        expect(src).toContain('lcxCellKey(')
        expect(src).toContain('lcxUnref: { type: Object, default: () => ({}) }')
        expect(src).toMatch(/Object\.hasOwn\(props\.lcxUnref, issuer\)/)
    })
})

// ---- IssuerSwitch entegrasyonu: lcxUnref secenek satirlarindan kurulur ----------------------------------------------------------
describe('IssuerSwitch.vue -> IssuerInfoSheet: lcxUnref secenek satirlarindan (Gorev 19)', () => {
    const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }
    const NOW_MS = 1_795_362_000_000
    const OPEN = { usEquitiesOpen: true, now: NOW_MS }
    const ON = { xstocksEnabled: true, lcxEnabled: true }
    const lcxRaw = (over) => ({
        category: 'stocks', priceSource: 'Chainlink', priceUpdatedAt: 1795071867, marketHours: 'us_equities', depthUsd: 1000, decimals: 8, priceUsd: 100, ...over,
    })
    const unrefRaw = (over) => ({
        category: 'stocks', priceUsd: null, priceSource: null, priceUpdatedAt: null, marketHours: 'us_equities', depthUsd: 31250.5, decimals: 8,
        referenced: false, mode: 'full', marketUsd: 15.34, marketUpdatedAt: 1_795_361_940, ...over,
    })
    // Base: referansli Coinbase TSLA + referanssiz Ondo TSLA (ayni sirket, ayni ag, iki LCX ihraccisi).
    const TSLAC = lcxRaw({ chainId: 8453, address: '0xb2000000000000000000001e800a7f5189430cD0', symbol: 'TSLAC', issuer: 'coinbase', underlying: 'TSLA', name: 'Tesla (Coinbase)' })
    const TSLAO_UNREF = unrefRaw({ chainId: 8453, address: `0x${'e5'.repeat(20)}`, symbol: 'TSLAON', issuer: 'ondo', underlying: 'TSLA', name: 'Tesla (Ondo)' })
    // BSC: bStocks GME + referanssiz Ondo GME.
    const GMEON_UNREF = unrefRaw({ chainId: 56, address: `0x${'d4'.repeat(20)}`, symbol: 'GMEON', issuer: 'ondo', underlying: 'GME', name: 'GameStop (Ondo)', decimals: 18 })
    const GMEON_REF = lcxRaw({ chainId: 56, address: `0x${'d4'.repeat(20)}`, symbol: 'GMEON', issuer: 'ondo', underlying: 'GME', name: 'GameStop (Ondo)', decimals: 18 })

    afterEach(() => _resetLcxStockRows())

    async function open(rows, current, selected, locale = 'en') {
        setLcxStockRows(rows, { ...OPEN, unref: UNREF_CFG })
        const options = issuerOptions(stockEntry(current.chainId, current.address), ON)
        const app = createApp(IssuerSwitch, { props: { options, selected }, use: [createTestI18n(locale)] })
        captureInstance(app, 'IssuerSwitch', (inst) => { inst.setupState.infoOpen = true })
        return { out: clean(await render(app)), options }
    }

    it('referanssiz satirli secenek (BSC GME: bStocks + referanssiz Ondo): Ondo karti yeni metinde, bStocks karti kendi metninde', async () => {
        const { out, options } = await open([GMEON_UNREF], GMEON_UNREF, 'ondo')
        expect(options.map((o) => o.issuer)).toEqual(['bstocks', 'ondo'])
        expect(options.find((o) => o.issuer === 'ondo').row.referenced).toBe(false)
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(NEW_HOW_EN)
        expect(ondo).toContain(NEW_CLOSED_EN)
        expect(ondo).not.toContain(OLD_HOW_EN)
        expect(ondo).not.toContain(OLD_CLOSED_EN)
        expect(text(card(out, 'bstocks'))).toContain('Open 24/7')
    })

    it('ayni secenek REFERANSLI satirla: eski metin (kontrol; ayni ihracci, ayni adres)', async () => {
        const { out, options } = await open([GMEON_REF], GMEON_REF, 'ondo')
        expect(options.find((o) => o.issuer === 'ondo').row.referenced).toBeUndefined()
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(OLD_HOW_EN)
        expect(ondo).toContain(OLD_CLOSED_EN)
        expect(text(out)).not.toContain(NEW_HOW_EN)
    })

    it('karma (Base TSLA: referansli Coinbase + referanssiz Ondo): coinbase ESKI, ondo YENI metin', async () => {
        const { out, options } = await open([TSLAC, TSLAO_UNREF], TSLAC, 'coinbase')
        expect(options.map((o) => o.issuer)).toEqual(['coinbase', 'ondo'])
        const coinbase = text(card(out, 'coinbase'))
        expect(coinbase).toContain(OLD_HOW_EN)
        expect(coinbase).toContain(OLD_CLOSED_EN)
        expect(coinbase).not.toContain(NEW_HOW_EN)
        const ondo = text(card(out, 'ondo'))
        expect(ondo).toContain(NEW_HOW_EN)
        expect(ondo).toContain(NEW_CLOSED_EN)
        expect(ondo).not.toContain(OLD_HOW_EN)
    })

    it('tr dilinde de yeni metin; pencere kapaliyken DOM te yok', async () => {
        const { out } = await open([GMEON_UNREF], GMEON_UNREF, 'ondo', 'tr')
        expect(text(card(out, 'ondo'))).toContain(tr.stockIssuer.diff.cell.how.lcxUnref)

        setLcxStockRows([GMEON_UNREF], { ...OPEN, unref: UNREF_CFG })
        const options = issuerOptions(stockEntry(56, GMEON_UNREF.address), ON)
        const kapali = clean(await render(createApp(IssuerSwitch, { props: { options, selected: 'bstocks' }, use: [createTestI18n('en')] })))
        expect(kapali).toContain('data-issuer-diff-link')
        expect(kapali).not.toContain('data-issuer-info')
    })

    it('kaynak: lcxUnref prototipsiz nesne (Object.create(null)), yalniz LCX ihraccisi + referanssiz satir; pencereye :lcx-unref ile gider', () => {
        const src = readCode('./IssuerSwitch.vue')
        expect(src).toContain(':lcx-unref="lcxUnref"')
        expect(src).toMatch(/const lcxUnref = computed\(\(\) => \{[\s\S]*?Object\.create\(null\)[\s\S]*?isLcxIssuer\(o\.issuer\) && isUnreferencedRow\(o\.row\)[\s\S]*?\}\)/)
        expect(src).toMatch(/import \{[^}]*\bisUnreferencedRow\b[^}]*\} from '\.\.\/\.\.\/utils\/tokenizedStocks'/)
    })
})
