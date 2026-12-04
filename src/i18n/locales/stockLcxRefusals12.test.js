// Hisse ekraninda uc yeni ret metni (stockTrade.error.OFF_REFERENCE / PRICING_UNRELIABLE / PREPARE_REFUSED), 12 dil kilidi
// (LCX ekibinin yaniti, Gorev T17). Ilke: cumlede sayi, yuzde ve bicim karakteri YOK; ne yapilacagini soyler.
//   - OFF_REFERENCE alinan hisse referans fiyatin belirgin ALTINDA islem goruyor (REF_PRICE_OFF'un ters yonu; kapali-piyasa donusumu yok).
//   - PRICING_UNRELIABLE havuz fiyatina guvenilemiyor: "daha kucuk tutar" DEMEZ (UNREF_PRICE_OFF'un yerine; o "daha kucuk tutar" der).
//   - PREPARE_REFUSED islem hazirlanamadi, hicbir sey gonderilmedi (build reddinde REFUSAL_CODE'da karsiligi olmayan her lcxCode).
// Bu dosya uc anahtarin HER dilde bulunmasini, en / tr metinlerinin spec ile birebir oldugunu, diger 10 dilin cevrildigini, eski metinlerden
// ayri kaldigini, anahtar sirasini ve motor kodu <-> metin eslesmesini kilitler.
// K32.2 / K32.3: "daha kucuk tutar" cumlesi her dilde UNREF_COST'un son cumlesidir (UNREF_CAP ayni cumleyle biter) ve PRICING_UNRELIABLE /
// OFF_REFERENCE / PREPARE_REFUSED onu icermez; uc deger genel ekranin swap.lcx cumleleriyle kapanis cumlelerini paylasir.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUPPORTED_LANGS } from '../languages'
import { flatten } from '../messageTools'
import { ENGINE_ERROR, LCX_ERROR_CODES, engineErrorKey } from '../../utils/stocks/engines/errors'
import { lcxReplyCode } from '../../utils/stocks/engines/lcxEngine'

const here = dirname(fileURLToPath(import.meta.url))
const jsonOf = (kod) => JSON.parse(readFileSync(join(here, `${kod}.json`), 'utf8'))
const flatOf = (kod) => new Map(flatten(jsonOf(kod)))
const EN = flatOf('en')

const UC = ['OFF_REFERENCE', 'PRICING_UNRELIABLE', 'PREPARE_REFUSED']
const yol = (kod) => `stockTrade.error.${kod}`

// K32.2 / K32.3: cumle yardimcilari (cumle sonu '.' ya da CJK tam durak U+3002). "Daha kucuk tutar" cumlesi dilin KENDI UNREF_COST cumlesinin son cumlesidir.
const cumleler = (s) => s.split(/(?<=[.。])\s*/).filter(Boolean).map((x) => x.trim())
const sonCumle = (s) => cumleler(s).at(-1)
const cekirdek = (s) => s.replace(/[.。]$/, '')

// Spec 4.6.3 (en ve tr bizden; birebir).
const SPEC = {
    OFF_REFERENCE: {
        en: 'This stock is trading well below its reference price right now, so the trade was stopped.',
        tr: 'Bu hisse şu an referans fiyatının belirgin şekilde altında işlem görüyor, bu yüzden işlem durduruldu.',
    },
    PRICING_UNRELIABLE: {
        en: 'The price of this stock cannot be trusted right now. Try again in a few minutes.',
        tr: 'Bu hissenin fiyatına şu an güvenilemiyor. Birkaç dakika sonra tekrar deneyin.',
    },
    PREPARE_REFUSED: {
        en: 'The trade could not be prepared. Nothing was sent. Try again or change the amount.',
        tr: 'İşlem hazırlanamadı. Hiçbir şey gönderilmedi. Tekrar deneyin ya da tutarı değiştirin.',
    },
}

describe('stockTrade.error uc yeni ret metni 12 dil kilidi', () => {
    it('pozitif bekci: 12 dil; en ve tr metinleri spec ile birebir (uc anahtar)', () => {
        expect(SUPPORTED_LANGS).toHaveLength(12)
        const tr = flatOf('tr')
        for (const kod of UC) {
            expect(EN.get(yol(kod)), `en ${kod}`).toBe(SPEC[kod].en)
            expect(tr.get(yol(kod)), `tr ${kod}`).toBe(SPEC[kod].tr)
        }
    })

    describe.each(SUPPORTED_LANGS)('%s dil dosyasi', (dil) => {
        const m = flatOf(dil)

        it.each(UC)('%s: var, dolu, ham anahtar yolu degil; sayi, yuzde ve bicim karakteri yok; en disinda en den farkli; en cok 200 karakter', (kod) => {
            const v = m.get(yol(kod))
            expect(typeof v, yol(kod)).toBe('string')
            expect(v.trim(), yol(kod)).not.toBe('')
            expect(v, yol(kod)).not.toBe(yol(kod))
            if (dil !== 'en') expect(v, yol(kod)).not.toBe(EN.get(yol(kod)))
            expect(v, yol(kod)).not.toMatch(/[{}|@<>]/)
            expect(v, yol(kod)).not.toMatch(/\d/)
            expect(v, yol(kod)).not.toMatch(/[%％]/)
            expect(Array.from(v).length, yol(kod)).toBeLessThanOrEqual(200)
        })

        it('ayrilik: OFF_REFERENCE != REF_PRICE_OFF ve REF_PRICE_OFF_CLOSED; PRICING_UNRELIABLE != UNREF_PRICE_OFF; PREPARE_REFUSED != LCX_UNAVAILABLE', () => {
            expect(m.get(yol('OFF_REFERENCE'))).not.toBe(m.get(yol('REF_PRICE_OFF')))
            expect(m.get(yol('OFF_REFERENCE'))).not.toBe(m.get(yol('REF_PRICE_OFF_CLOSED')))
            expect(m.get(yol('PRICING_UNRELIABLE'))).not.toBe(m.get(yol('UNREF_PRICE_OFF')))
            expect(m.get(yol('PREPARE_REFUSED'))).not.toBe(m.get(yol('LCX_UNAVAILABLE')))
        })

        it('uc deger birbirinden farkli', () => {
            expect(new Set(UC.map((kod) => m.get(yol(kod)))).size).toBe(3)
        })

        it('"daha kucuk tutar" cumlesi: UNREF_COST ve UNREF_CAP ayni kapanis cumlesini tasir; PRICING_UNRELIABLE, OFF_REFERENCE ve PREPARE_REFUSED onu ICERMEZ (K32.2)', () => {
            const e = jsonOf(dil).stockTrade.error
            const kucult = sonCumle(e.UNREF_COST)
            expect(cumleler(e.UNREF_COST)).toHaveLength(2)
            expect(sonCumle(e.UNREF_CAP)).toBe(kucult)
            for (const kod of ['PRICING_UNRELIABLE', 'OFF_REFERENCE', 'PREPARE_REFUSED']) {
                expect(e[kod], yol(kod)).not.toContain(cekirdek(kucult))
            }
        })

        it('iki ekran ayni cumleleri kurar: hisse anahtarlari genel ekranin swap.lcx anahtarlariyla kapanis cumlelerini paylasir (K32.3)', () => {
            const j = jsonOf(dil)
            const e = j.stockTrade.error
            const L = j.swap.lcx
            // PREPARE_REFUSED uc cumle: ilk cumle ekrana ozel; son iki cumle ("hicbir sey gonderilmedi" ve "tekrar dene") swap.lcx.refused ile ayni.
            expect(cumleler(e.PREPARE_REFUSED)).toHaveLength(3)
            expect(cumleler(L.refused)).toHaveLength(3)
            expect(cumleler(e.PREPARE_REFUSED).slice(1)).toEqual(cumleler(L.refused).slice(1))
            // PRICING_UNRELIABLE iki cumle; kapanis cumlesi swap.lcx.pricingUnreliable ile ayni.
            expect(cumleler(e.PRICING_UNRELIABLE)).toHaveLength(2)
            expect(cumleler(L.pricingUnreliable)).toHaveLength(2)
            expect(sonCumle(e.PRICING_UNRELIABLE)).toBe(sonCumle(L.pricingUnreliable))
            // OFF_REFERENCE tek cumle.
            expect(cumleler(e.OFF_REFERENCE)).toHaveLength(1)
            // Iki ekranin "daha kucuk tutar" cumlesi ayni.
            expect(sonCumle(e.UNREF_COST)).toBe(sonCumle(L.impactTooHigh))
        })

        it('stockTrade.error anahtar sirasi: son dort tam UNREF_ACK, OFF_REFERENCE, PRICING_UNRELIABLE, PREPARE_REFUSED (LCX_ERROR_CODES sirasi)', () => {
            expect(Object.keys(jsonOf(dil).stockTrade.error).slice(-4)).toEqual(['UNREF_ACK', 'OFF_REFERENCE', 'PRICING_UNRELIABLE', 'PREPARE_REFUSED'])
        })
    })

    describe('motor kodu <-> metin anahtari', () => {
        it('LCX_ERROR_CODES son uc kodu bu uc kod; her biri kendi stockTrade.error anahtarina gider', () => {
            expect(LCX_ERROR_CODES.slice(-3)).toEqual(UC)
            for (const kod of UC) {
                expect(ENGINE_ERROR[kod]).toBe(kod)
                expect(engineErrorKey(kod)).toBe(`stockTrade.error.${kod}`)
            }
        })

        it('davranis kilidi: uc kod gercekten uretilir (lcxReplyCode: LCX_REFUSED ve build reddi LCX_UNAVAILABLE + lcxCode)', () => {
            expect(lcxReplyCode({ code: 'LCX_REFUSED', lcxCode: 'off_reference' })).toBe('OFF_REFERENCE')
            expect(lcxReplyCode({ code: 'LCX_REFUSED', lcxCode: 'pricing_unreliable' })).toBe('PRICING_UNRELIABLE')
            expect(lcxReplyCode({ code: 'LCX_UNAVAILABLE', lcxCode: 'slippage_mismatch' })).toBe('PREPARE_REFUSED')
        })
    })
})
