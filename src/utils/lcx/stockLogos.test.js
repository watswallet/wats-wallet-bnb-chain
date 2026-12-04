// stockLogos.js -- LCX hisse tokenlerinin CoinGecko logo adresleri (Gorev L1). Saf modul: ag, chrome ve depo yok.
// Veri dosyasi (data/lcxStockLogos.json) sunucudaki betikle uretilir (server/scripts/lcx-stock-logos.mjs); anahtarlari sunucunun
// piyasa kimligi haritasindan (server/data/lcxMarketIds.json) gelir: bu dosya iki tablonun ayrismasini yakalar.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { lcxStockLogo, lcxStockLogoFrom } from './stockLogos.js'
import LOGOS from '../../data/lcxStockLogos.json'

const require = createRequire(import.meta.url)
const MARKET_IDS = require('../../../../server/data/lcxMarketIds.json')

const IMG = 'https://coin-images.coingecko.com/coins/images/'
const ADDR = '0x' + 'ab'.repeat(20)
const KEY = `8453:${ADDR}`
const TABLE = Object.freeze({ [KEY]: `${IMG}9/large/tslac.png?1789234081` })

describe('lcxStockLogoFrom (verilen tablo)', () => {
    it('eslesen anahtar: large, small, thumb (small / thumb /large/ yerine)', () => {
        expect(lcxStockLogoFrom(TABLE, 8453, ADDR)).toEqual({
            large: 'https://coin-images.coingecko.com/coins/images/9/large/tslac.png?1789234081',
            small: 'https://coin-images.coingecko.com/coins/images/9/small/tslac.png?1789234081',
            thumb: 'https://coin-images.coingecko.com/coins/images/9/thumb/tslac.png?1789234081',
        })
    })

    it('adres harf duyarsiz: buyuk ve karisik harf ayni sonucu verir', () => {
        const lower = lcxStockLogoFrom(TABLE, 8453, ADDR)
        expect(lcxStockLogoFrom(TABLE, 8453, ADDR.toUpperCase().replace('0X', '0x'))).toEqual(lower)
        expect(lcxStockLogoFrom(TABLE, 8453, '0x' + 'aB'.repeat(20))).toEqual(lower)
    })

    it('anahtar yoksa null (baska zincir, baska adres)', () => {
        expect(lcxStockLogoFrom(TABLE, 1, ADDR)).toBeNull()
        expect(lcxStockLogoFrom(TABLE, 8453, '0x' + 'cd'.repeat(20))).toBeNull()
    })

    it('kurala uymayan deger null: baska sunucu, http:, /large/ yok, iki /large/, sayi', () => {
        for (const value of [
            'https://evil.example/coins/images/9/large/tslac.png',
            'http://coin-images.coingecko.com/coins/images/9/large/tslac.png',
            `${IMG}9/small/tslac.png`,
            `${IMG}9/large/a/large/tslac.png`,
            7,
            null,
            { large: `${IMG}9/large/tslac.png` },
        ]) {
            expect(lcxStockLogoFrom({ [KEY]: value }, 8453, ADDR), String(value)).toBeNull()
        }
    })

    it("bozuk chainId ('1', 0, NaN) ya da adres (null, '') null", () => {
        const table = { ...TABLE, [`1:${ADDR}`]: `${IMG}1/large/x.png` }
        expect(lcxStockLogoFrom(table, 1, ADDR)).not.toBeNull()
        for (const chainId of ['1', 0, NaN, -1, 1.5, null, undefined]) {
            expect(lcxStockLogoFrom(table, chainId, ADDR), String(chainId)).toBeNull()
        }
        for (const address of [null, '', undefined, 7]) {
            expect(lcxStockLogoFrom(TABLE, 8453, address), String(address)).toBeNull()
        }
    })

    it('tablo nesne degilse ya da anahtar prototipten geliyorsa null', () => {
        expect(lcxStockLogoFrom(null, 8453, ADDR)).toBeNull()
        expect(lcxStockLogoFrom(Object.create({ [KEY]: TABLE[KEY] }), 8453, ADDR)).toBeNull()
    })
})

describe('lcxStockLogo (depodaki veri)', () => {
    it('TSLAC (Base): gercek adres -> uc adres', () => {
        expect(lcxStockLogo(8453, '0xb2000000000000000000001e800a7f5189430cD0')).toEqual({
            large: 'https://coin-images.coingecko.com/coins/images/102178285/large/tsla-200.png?1789234081',
            small: 'https://coin-images.coingecko.com/coins/images/102178285/small/tsla-200.png?1789234081',
            thumb: 'https://coin-images.coingecko.com/coins/images/102178285/thumb/tsla-200.png?1789234081',
        })
    })

    it('veri kilidi: bos degil; her anahtar <zincir>:<kucuk adres>, her deger kurala uyar ve okunur', () => {
        const entries = Object.entries(LOGOS)
        expect(entries.length).toBeGreaterThan(0)
        for (const [key, value] of entries) {
            expect(key).toMatch(/^[1-9]\d*:0x[0-9a-f]{40}$/)
            expect(typeof value, key).toBe('string')
            expect(value.startsWith(IMG), key).toBe(true)
            expect(value.split('/large/').length, key).toBe(2)
            const [chainId, address] = key.split(':')
            expect(lcxStockLogo(Number(chainId), address)?.large, key).toBe(value)
        }
    })

    it('her anahtar sunucunun piyasa kimligi haritasinda da var (server/data/lcxMarketIds.json)', () => {
        for (const key of Object.keys(LOGOS)) expect(Object.hasOwn(MARKET_IDS, key), key).toBe(true)
    })
})
