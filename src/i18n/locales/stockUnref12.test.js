// Referanssiz hisseler Gorev 10: 17 metin, 12 dil kilidi (spec 5.4 tablosu; F5: satim icin ayri govde `bodySell` eklendi).
//   stockUnref.badge / sellOnly            satir etiketleri ("Referans fiyat yok", "Yalniz satis")
//   stockUnref.body / ack                  trade ekranindaki amber uyari ve onay kutusu etiketi (hukuki nitelik; sahip gozden gecirir)
//   stockUnref.bodySell                    ayni uyarinin SATIM govdesi: tavan cumlesi ve yer tutucu yok (alim govdesinin ikizi)
//   stockUnref.marketPrice / marketGap     kartta piyasa fiyati satiri ve fark satiri
//   stockUnref.warn.price / warn.noMarket  satimda amber uyari satirlari
//   stockTrade.btn.confirmUnref            onay kutusu isaretlenene kadar dugme metni
//   stockTrade.error.UNREF_*               bes red metni (LCX_ERROR_CODES sirasi; istemci kodlari sonraki gorevlerde)
//   stockIssuer.diff.cell.{how,closed}.lcxUnref   "Fark ne?" penceresinin referanssiz LCX hucreleri
// allLocales.test.js yapisal butunlugu (yer tutucu kumesi, korunan terimler, yazi sistemi orani) denetler ama hangi anahtarin hangi degerle
// HER dilde bulunmasi GEREKTIGINI bilmez. Burada kilitli: 17 yol x 12 dil dolu; en / tr birebir; yer tutucular yalniz body {cap} ve
// marketGap {pct} (bodySell hicbir yer tutucu tasimaz); marka adlari (CoinGecko, LCX Liberty DEX, Chainlink) cevrilmez; body ve bodySell
// rakam tasimaz (alim tavani {cap} ile gelir); etiket uzunluklari sinirli; en disindaki 11 dil (tr dahil) en metninden farkli.
// bodySell'in en ve tr disindaki on dildeki metni sahibin gozden gecirmesini bekleyen makine cevirisidir; bu dosya onlari yalniz
// bos olmama / en'den farkli olma / yer tutucusuzluk olarak kilitler.
// Iki EN hucre metni spec tablosundan yalniz noktalamayla ayrilir: IssuerSwitch.ssr.test.js 'Fark ne? metni sade' kilidi (stockIssuer.diff
// altinda her cumle 15 sozcuk altinda) degismez, spec'in tek cumlelik metinleri ona takilir (yonetici karari 2026-11-23). TR metinleri birebir.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUPPORTED_LANGS } from '../languages'
import { flatten, placeholders } from '../messageTools'

const here = dirname(fileURLToPath(import.meta.url))
const flatOf = (kod) => new Map(flatten(JSON.parse(readFileSync(join(here, `${kod}.json`), 'utf8'))))
const EN = flatOf('en')
const TR = flatOf('tr')

// [anahtar, en, tr]: spec 5.4 tablosu (satir 128-143); iki EN hucre metni yukaridaki nedenle noktalamayla bolunmus.
const BEKLENEN = [
    ['stockUnref.badge', 'No reference price', 'Referans fiyat yok'],
    ['stockUnref.sellOnly', 'Sell only', 'Yalnız satış'],
    [
        'stockUnref.body',
        "This stock has no independent reference price. The wallet only compares each quote with the token's own market price (CoinGecko) and limits each purchase to {cap}. If that market has drifted from the real share price, for example over a weekend, the wallet cannot see it.",
        'Bu hissenin bağımsız bir referans fiyatı yok. Cüzdan her teklifi yalnızca tokenin kendi piyasa fiyatıyla (CoinGecko) karşılaştırır ve her alımı {cap} ile sınırlar. Bu piyasa gerçek hisse fiyatından uzaklaşmışsa, örneğin hafta sonu, cüzdan bunu göremez.',
    ],
    [
        'stockUnref.bodySell',
        "This stock has no independent reference price. The wallet only compares each quote with the token's own market price (CoinGecko). A sale is not blocked; you are warned when the price is far from that market price. If that market has drifted from the real share price, for example over a weekend, the wallet cannot see it.",
        'Bu hissenin bağımsız bir referans fiyatı yok. Cüzdan her teklifi yalnızca tokenin kendi piyasa fiyatıyla (CoinGecko) karşılaştırır. Satış engellenmez; fiyat bu piyasa fiyatından uzaksa uyarılırsınız. Bu piyasa gerçek hisse fiyatından uzaklaşmışsa, örneğin hafta sonu, cüzdan bunu göremez.',
    ],
    ['stockUnref.ack', 'I understand: this stock has no independent reference price.', 'Anladım: bu hissenin bağımsız referans fiyatı yok.'],
    ['stockUnref.marketPrice', 'Market price (CoinGecko)', 'Piyasa fiyatı (CoinGecko)'],
    ['stockUnref.marketGap', 'Difference from market price: {pct}', 'Piyasa fiyatına göre fark: {pct}'],
    [
        'stockUnref.warn.price',
        'This price is far from the market price or costs a lot. You can still sell; check the amount first.',
        'Bu fiyat piyasa fiyatından uzak ya da pahalı. Yine de satabilirsiniz; önce tutarı kontrol edin.',
    ],
    ['stockUnref.warn.noMarket', 'The market price could not be checked right now.', 'Piyasa fiyatı şu an kontrol edilemedi.'],
    ['stockTrade.btn.confirmUnref', 'Tick the box to continue', 'Devam için kutuyu işaretleyin'],
    [
        'stockTrade.error.UNREF_CAP',
        'This is above the per-trade limit for this stock. Try a smaller amount.',
        'Bu tutar bu hisse için işlem başı sınırın üstünde. Daha küçük bir tutar deneyin.',
    ],
    [
        'stockTrade.error.UNREF_PRICE_OFF',
        "The pool price and the market price don't match right now. Try a smaller amount, or try again later.",
        'Havuz fiyatı ile piyasa fiyatı şu an uyuşmuyor. Daha küçük bir tutar deneyin ya da daha sonra tekrar deneyin.',
    ],
    [
        'stockTrade.error.UNREF_COST',
        'The total cost of this trade is too high. Try a smaller amount.',
        'Bu işlemin toplam maliyeti çok yüksek. Daha küçük bir tutar deneyin.',
    ],
    [
        'stockTrade.error.UNREF_BUY_PAUSED',
        'Buying this stock is paused right now. Selling still works.',
        'Bu hissenin alımı şu an durduruldu. Satış çalışıyor.',
    ],
    ['stockTrade.error.UNREF_ACK', 'Read and accept the notice first.', 'Önce uyarıyı okuyup onaylayın.'],
    [
        'stockIssuer.diff.cell.how.lcxUnref',
        "Traded on LCX Liberty DEX. This stock has no Chainlink reference price. Each quote is compared with the token's market price (CoinGecko). Each purchase is limited.",
        "LCX Liberty DEX'te alınıp satılır. Bu hissenin Chainlink referans fiyatı yok; her teklif tokenin piyasa fiyatıyla (CoinGecko) karşılaştırılır ve her alım sınırlıdır.",
    ],
    [
        'stockIssuer.diff.cell.closed.lcxUnref',
        "You can trade while the US market is closed. But the token's price can move away from the share's last close. The wallet cannot see that.",
        'ABD borsası kapalıyken de işlem yapılabilir; ancak tokenin fiyatı hissenin son kapanışından uzaklaşabilir ve cüzdan bunu göremez.',
    ],
]
const KEYS = BEKLENEN.map(([k]) => k)
const YER_TUTUCULU = { 'stockUnref.body': ['cap'], 'stockUnref.marketGap': ['pct'] }
const SUMEN_SIZ = KEYS.filter((k) => !(k in YER_TUTUCULU)) // 15 anahtar: { } yok

describe('referanssiz hisse metinleri 12 dil kilidi (Gorev 10)', () => {
    it('pozitif bekci: 12 dil, 17 yol ve en dosyasinda hepsi dolu; yer tutuculu iki anahtar ile 15 duz metin', () => {
        expect(SUPPORTED_LANGS).toHaveLength(12)
        expect(KEYS).toHaveLength(17)
        expect(new Set(KEYS).size).toBe(17)
        expect(SUMEN_SIZ).toHaveLength(15)
        for (const k of KEYS) expect(typeof EN.get(k), k).toBe('string')
    })

    it.each(BEKLENEN)('%s: en ve tr spec metniyle birebir', (k, en, tr) => {
        expect(EN.get(k)).toBe(en)
        expect(TR.get(k)).toBe(tr)
    })

    describe.each(SUPPORTED_LANGS)('%s dil dosyasi', (kod) => {
        const m = flatOf(kod)

        it('17 anahtarin hepsi var, dolu ve ham anahtar yolu degil', () => {
            for (const k of KEYS) {
                const v = m.get(k)
                expect(typeof v, k).toBe('string')
                expect(v.trim(), k).not.toBe('')
                expect(v, k).not.toBe(k)
            }
        })

        it('yer tutucu yalniz body {cap} ve marketGap {pct}; digerlerinde yok', () => {
            for (const k of KEYS) expect(placeholders(m.get(k)), k).toEqual(YER_TUTUCULU[k] ?? [])
        })

        it('| @ < > yok; 15 duz metinde { } yok', () => {
            for (const k of KEYS) expect(m.get(k), k).not.toMatch(/[|@<>]/)
            for (const k of SUMEN_SIZ) expect(m.get(k), k).not.toMatch(/[{}]/)
        })

        it('marka adlari cevrilmeden yazilir: CoinGecko (body, bodySell, marketPrice, how), LCX Liberty DEX ve Chainlink (how)', () => {
            for (const k of ['stockUnref.body', 'stockUnref.bodySell', 'stockUnref.marketPrice', 'stockIssuer.diff.cell.how.lcxUnref']) {
                expect(m.get(k), k).toContain('CoinGecko')
            }
            expect(m.get('stockIssuer.diff.cell.how.lcxUnref')).toContain('LCX Liberty DEX')
            expect(m.get('stockIssuer.diff.cell.how.lcxUnref')).toContain('Chainlink')
        })

        it('body rakam tasimaz (tavan sayisi {cap} ile gelir); bodySell hicbir sayi, yer tutucu ya da tavan cumlesi tasimaz', () => {
            expect(m.get('stockUnref.body')).not.toMatch(/\d/)
            expect(m.get('stockUnref.bodySell')).not.toMatch(/\d/)
            expect(placeholders(m.get('stockUnref.bodySell'))).toEqual([])
            expect(m.get('stockUnref.bodySell')).not.toContain('{cap}')
        })

        it('etiket uzunluklari: badge en fazla 32, sellOnly en fazla 24 karakter', () => {
            expect([...m.get('stockUnref.badge')].length).toBeLessThanOrEqual(32)
            expect([...m.get('stockUnref.sellOnly')].length).toBeLessThanOrEqual(24)
        })
    })

    it('en disindaki 11 dilde (tr dahil) her deger en metninden FARKLI (cevrilmis); tr ayrica birebir kilitli', () => {
        for (const kod of SUPPORTED_LANGS.filter((k) => k !== 'en')) {
            const m = flatOf(kod)
            for (const k of KEYS) expect(m.get(k), `${kod} ${k}`).not.toBe(EN.get(k))
        }
    })
})
