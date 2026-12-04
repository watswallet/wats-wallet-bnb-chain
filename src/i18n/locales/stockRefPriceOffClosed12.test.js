// Kapali piyasa referans reddi (REF_PRICE_OFF_CLOSED -> stockTrade.error.REF_PRICE_OFF_CLOSED), 12 dil kilidi.
// ABD piyasasi kapaliyken LCX referansi son kapanistir, havuzlar ise islem gormeye devam eder; sunucunun %1 korumasi alimlarin cogunu reddeder
// (marketOpen false). Ekran "daha kucuk tutar deneyin" DEMEZ: sebep tutar degil kapali piyasadir. Bu dosya anahtarin HER dilde bulunmasini,
// dolu olmasini, en / tr metinlerinin birebir oldugunu, diger 10 dilin cevrildigini ve vue-i18n bicim karakteri tasimadigini kilitler.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUPPORTED_LANGS } from '../languages'
import { flatten } from '../messageTools'

const here = dirname(fileURLToPath(import.meta.url))
const flatOf = (kod) => new Map(flatten(JSON.parse(readFileSync(join(here, `${kod}.json`), 'utf8'))))
const EN = flatOf('en')
const KEY = 'stockTrade.error.REF_PRICE_OFF_CLOSED'
const OLD_KEY = 'stockTrade.error.REF_PRICE_OFF'

describe('stockTrade.error.REF_PRICE_OFF_CLOSED 12 dil kilidi', () => {
    it('pozitif bekci: 12 dil; en ve tr metinleri birebir (brief)', () => {
        expect(SUPPORTED_LANGS).toHaveLength(12)
        expect(EN.get(KEY)).toBe('The market is closed. The price is checked against the last close and is more than 1% away right now. Try again when the market opens.')
        expect(flatOf('tr').get(KEY)).toBe("Borsa kapalı. Fiyat son kapanışa göre ölçülüyor ve şu an %1'den fazla uzakta. Borsa açılınca tekrar deneyin.")
    })

    describe.each(SUPPORTED_LANGS)('%s dil dosyasi', (kod) => {
        const m = flatOf(kod)

        it('anahtar var, dolu ve ham anahtar yolu degil', () => {
            const v = m.get(KEY)
            expect(typeof v, KEY).toBe('string')
            expect(v.trim(), KEY).not.toBe('')
            expect(v, KEY).not.toBe(KEY)
        })

        it('cevrilmis (en disindaki dillerde ingilizce metin birakilmaz) ve eski REF_PRICE_OFF metninden farkli', () => {
            if (kod !== 'en') expect(m.get(KEY)).not.toBe(EN.get(KEY))
            expect(m.get(KEY)).not.toBe(m.get(OLD_KEY))
        })

        it('yer tutucu / bicim karakteri tasimaz ({ } | @) ve yuzde 1 sinirini soyler', () => {
            const v = m.get(KEY)
            expect(v).not.toMatch(/[{}|@]/)
            expect(v).toMatch(/1/)
            expect(v).toMatch(/%|％/)
        })

        it('yuzde bicimi o dilin REF_PRICE_OFF metniyle ayni (bosluklu / bosluksuz / on ek)', () => {
            const pct = (s) => (/%\s?1(?!\d)/.test(s) ? 'on' : /1\s?(?:%|％)/.test(s) ? 'son-bitisik' : 'baska')
            const spaced = (s) => /1 %/.test(s)
            expect(pct(m.get(KEY)), kod).toBe(pct(m.get(OLD_KEY)))
            expect(spaced(m.get(KEY)), kod).toBe(spaced(m.get(OLD_KEY)))
        })
    })
})
