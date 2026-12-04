// Hisse kayma siniri ipucu (LCX_SLIPPAGE_LIMIT -> stockTrade.error.SLIPPAGE_LIMIT), 12 dil kilidi.
// LCX en fazla %20 kayma kabul eder; Takas ekranindaki kayma ayari bunu asarsa hisse ekrani "hizmet kullanilamiyor" yerine bunu soyler.
// allLocales.test.js yapisal butunlugu denetler ama bu anahtarin HER dilde bulunmasi GEREKTIGINI bilmez. Burada kilitli: 12 dilde var, dolu,
// en / tr birebir, diger 10 dil cevrilmis, yer tutucu / bicim karakteri tasimaz, 20 sinirini soyler.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUPPORTED_LANGS } from '../languages'
import { flatten } from '../messageTools'

const here = dirname(fileURLToPath(import.meta.url))
const flatOf = (kod) => new Map(flatten(JSON.parse(readFileSync(join(here, `${kod}.json`), 'utf8'))))
const EN = flatOf('en')
const KEY = 'stockTrade.error.SLIPPAGE_LIMIT'

describe('stockTrade.error.SLIPPAGE_LIMIT 12 dil kilidi', () => {
    it('pozitif bekci: 12 dil; en ve tr metinleri birebir (brief)', () => {
        expect(SUPPORTED_LANGS).toHaveLength(12)
        expect(EN.get(KEY)).toBe('Slippage tolerance is above 20%. This stock trades with at most 20% slippage; lower it in Swap settings.')
        expect(flatOf('tr').get(KEY)).toBe("Kayma toleransı %20'nin üzerinde. Bu hisse en fazla %20 kaymayla işlem görür; Takas ayarlarından düşürün.")
    })

    describe.each(SUPPORTED_LANGS)('%s dil dosyasi', (kod) => {
        const m = flatOf(kod)

        it('anahtar var, dolu ve ham anahtar yolu degil', () => {
            const v = m.get(KEY)
            expect(typeof v, KEY).toBe('string')
            expect(v.trim(), KEY).not.toBe('')
            expect(v, KEY).not.toBe(KEY)
        })

        it('cevrilmis (en disindaki dillerde ingilizce metin birakilmaz)', () => {
            if (kod !== 'en') expect(m.get(KEY)).not.toBe(EN.get(KEY))
        })

        it('yer tutucu / bicim karakteri tasimaz ve 20 sinirini soyler', () => {
            const v = m.get(KEY)
            expect(v).not.toMatch(/[{}|@<>]/)
            expect(v).toContain('20')
        })
    })
})
