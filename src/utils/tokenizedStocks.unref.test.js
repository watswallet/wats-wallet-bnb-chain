// tokenizedStocks.js -- REFERANSSIZ LCX SATIRLARI (referanssiz hisseler, Gorev 12). Sunucu GET /lcx/stocks?v=2 satirlari:
// `referenced: false`, `priceUsd` HEP null; gorunen fiyat `marketUsd` (CoinGecko), alim modu `full` | `sell_only`.
// Katman yalniz geri-uyumlu genisler: referansli satirin 16 anahtarli bicimi ve eski yol AYNEN kalir.
import { describe, it, expect, beforeEach } from 'vitest'
import { getAddress } from 'ethers'
import { BSTOCKS, BSTOCKS_CHAIN_ID } from '../data/bStocks'
import {
  toLcxStockRow, setLcxStockRows, lcxStockRows, isLcxStock, _resetLcxStockRows, lcxUnrefConfig, isUnreferencedRow, isSellOnlyRow,
  stockEntry, isBridgeBlocked, isGeneralSwapExcluded,
} from './tokenizedStocks'
import { lcxStockLogo } from './lcx/stockLogos'

// Sunucunun referansli satir bicimi (tokenizedStocks.lcx.test.js ile ayni).
const TSLAC = Object.freeze({
  chainId: 8453,
  address: '0xb2000000000000000000001e800a7f5189430cD0',
  symbol: 'TSLAC',
  name: 'Tesla (Coinbase Tokenized Stocks)',
  decimals: 8,
  issuer: 'coinbase',
  underlying: 'TSLA',
  category: 'stocks',
  priceUsd: 388.61280861,
  priceSource: 'Chainlink Coinbase TSLA on Base',
  priceUpdatedAt: 1795071867,
  marketHours: 'us_equities',
  depthUsd: 252144.395038,
})

// Sunucunun referanssiz satir bicimi (server/utils/lcxUnreferenced.js buildUnreferencedRows): 13 v1 anahtari (priceUsd, priceSource,
// priceUpdatedAt null) + referenced:false, mode, marketUsd, marketUpdatedAt (saniye). Adres karisik harfli (EIP-55) ve uydurma:
// bakiye cagrisini dusurmesi umursanmaz, satir dogrulayici yalniz bicime bakar.
const HIMSC = Object.freeze({
  chainId: 8453,
  address: getAddress('0x' + 'c3'.repeat(20)),
  symbol: 'HIMSC',
  name: 'Hims & Hers Health (Coinbase Tokenized Stocks)',
  decimals: 8,
  issuer: 'coinbase',
  underlying: 'HIMS',
  category: 'stocks',
  priceUsd: null,
  priceSource: null,
  priceUpdatedAt: null,
  marketHours: 'us_equities',
  depthUsd: 31250.5,
  referenced: false,
  mode: 'full',
  marketUsd: 15.34,
  marketUpdatedAt: 1795361940,
})

const NOW = 1795362000000
const OPEN = { usEquitiesOpen: true, asOf: NOW, now: NOW }
const UNREF_CFG = { mode: 'on', capUsd: 1000, sellCapUsd: 0, maxSlippageBps: 200 }

const STAMP_MS = HIMSC.marketUpdatedAt * 1000
const at = (now) => ({ usEquitiesOpen: true, asOf: now, now })

const REFERENCED_KEYS = [
  'address', 'chainId', 'coingeckoId', 'decimals', 'image', 'isin', 'issuer', 'marketHours', 'marketOpen', 'name',
  'priceUpdatedAt', 'priceUsd', 'scaled', 'source', 'symbol', 'underlying',
]

beforeEach(() => _resetLcxStockRows())

describe('referansli-satir-16-anahtar', () => {
  it('TSLAC tam 16 anahtar; referenced / mode / priceSource yok; priceUsd null olan referansli satir hala dusurulur', () => {
    const row = toLcxStockRow(TSLAC, OPEN)
    expect(Object.keys(row).sort()).toEqual(REFERENCED_KEYS)
    expect(row).not.toHaveProperty('referenced')
    expect(row).not.toHaveProperty('mode')
    expect(row).not.toHaveProperty('priceSource')
    expect(row.priceUsd).toBe(388.61280861)
    expect(Object.isFrozen(row)).toBe(true)
    expect(toLcxStockRow({ ...TSLAC, priceUsd: null }, OPEN)).toBeNull()
  })

  it('referenced: true satiri referansli yolda kalir: 16 anahtar, referenced anahtari yazilmaz', () => {
    const row = toLcxStockRow({ ...TSLAC, referenced: true }, OPEN)
    expect(Object.keys(row).sort()).toEqual(REFERENCED_KEYS)
  })
})

describe('referanssiz-satir', () => {
  it('HIMSC: 19 anahtarli, donmus; bugunku 16 + referenced:false, mode:full, priceSource:market', () => {
    const row = toLcxStockRow(HIMSC, OPEN)
    expect(Object.keys(row).sort()).toEqual([...REFERENCED_KEYS, 'mode', 'priceSource', 'referenced'].sort())
    expect(Object.isFrozen(row)).toBe(true)
    expect(row).toEqual({
      issuer: 'coinbase',
      chainId: 8453,
      symbol: 'HIMSC',
      name: 'Hims & Hers Health (Coinbase Tokenized Stocks)',
      address: HIMSC.address,
      decimals: 8,
      coingeckoId: null,
      image: null,
      isin: null,
      scaled: false,
      underlying: 'HIMS',
      source: 'lcx',
      priceUsd: 15.34,
      priceUpdatedAt: 1795361940,
      marketHours: 'us_equities',
      marketOpen: true,
      referenced: false,
      mode: 'full',
      priceSource: 'market',
    })
  })

  it('ad yoksa sembol kullanilir; always satirinda marketOpen null', () => {
    const row = toLcxStockRow({ ...HIMSC, name: '', marketHours: 'always' }, OPEN)
    expect(row.name).toBe('HIMSC')
    expect(row.marketHours).toBe('always')
    expect(row.marketOpen).toBeNull()
  })

  it('piyasa rozeti bayatligi referansli satirla ayni kural: 31 dk eski asOf -> marketOpen null', () => {
    const row = toLcxStockRow(HIMSC, { usEquitiesOpen: true, asOf: NOW - 31 * 60_000, now: NOW })
    expect(row.marketOpen).toBeNull()
    expect(row.priceUsd).toBe(15.34)
  })
})

describe('otuz-dakika-kurali', () => {
  it('fiyat tam 30 dk gecerli (15.34), 1 ms sonra null; satir kalir, priceUpdatedAt da null', () => {
    const edge = toLcxStockRow(HIMSC, at(STAMP_MS + 1_800_000))
    expect(edge.priceUsd).toBe(15.34)
    expect(edge.priceUpdatedAt).toBe(1795361940)

    const stale = toLcxStockRow(HIMSC, at(STAMP_MS + 1_800_001))
    expect(stale).not.toBeNull()
    expect(stale.priceUsd).toBeNull()
    expect(stale.priceUpdatedAt).toBeNull()
    expect(stale.symbol).toBe('HIMSC')
    expect(stale.mode).toBe('full')
  })

  it('gelecek damga: 300.000 ms kabul, 300.001 ms ret (saat payi)', () => {
    expect(toLcxStockRow(HIMSC, at(STAMP_MS - 300_000)).priceUsd).toBe(15.34)
    const future = toLcxStockRow(HIMSC, at(STAMP_MS - 300_001))
    expect(future).not.toBeNull()
    expect(future.priceUsd).toBeNull()
    expect(future.priceUpdatedAt).toBeNull()
  })

  it('milisaniye damgasi (>= 1e12) ayni kuralla: saniyeye cevrilir', () => {
    const row = toLcxStockRow({ ...HIMSC, marketUpdatedAt: STAMP_MS }, at(STAMP_MS + 1_800_000))
    expect(row.priceUsd).toBe(15.34)
    expect(row.priceUpdatedAt).toBe(1795361940)
    expect(toLcxStockRow({ ...HIMSC, marketUpdatedAt: STAMP_MS }, at(STAMP_MS + 1_800_001)).priceUsd).toBeNull()
  })

  it('milisaniye damgasinin kesirli saniyesi asagi yuvarlanir: ...940123 ms -> 1795361940 (tam sayi saniye)', () => {
    const row = toLcxStockRow({ ...HIMSC, marketUpdatedAt: STAMP_MS + 123 }, at(STAMP_MS + 60_000))
    expect(row.priceUsd).toBe(15.34)
    expect(row.priceUpdatedAt).toBe(1795361940)
    expect(Number.isInteger(row.priceUpdatedAt)).toBe(true)
  })

  it('gecersiz marketUsd / marketUpdatedAt (0, NaN, dize, null, eksik) -> fiyat null, satir kalir', () => {
    for (const bad of [0, NaN, '15.34', null, undefined, -1, Infinity]) {
      for (const field of ['marketUsd', 'marketUpdatedAt']) {
        const row = toLcxStockRow({ ...HIMSC, [field]: bad }, OPEN)
        expect(row, `${field}=${String(bad)}`).not.toBeNull()
        expect(row.priceUsd, `${field}=${String(bad)}`).toBeNull()
        expect(row.priceUpdatedAt, `${field}=${String(bad)}`).toBeNull()
      }
    }
  })

  it('ham priceUsd yok sayilir: taze piyasa fiyati kazanir, bayatsa 999 DEGIL null', () => {
    expect(toLcxStockRow({ ...HIMSC, priceUsd: 999 }, OPEN).priceUsd).toBe(15.34)
    expect(toLcxStockRow({ ...HIMSC, priceUsd: 999 }, at(STAMP_MS + 1_800_001)).priceUsd).toBeNull()
    expect(toLcxStockRow({ ...HIMSC, priceUsd: 999, marketUsd: null }, OPEN).priceUsd).toBeNull()
  })

  it('now verilmezse Date.now() kullanilir', () => {
    const nowSec = Math.floor(Date.now() / 1000)
    expect(toLcxStockRow({ ...HIMSC, marketUpdatedAt: nowSec - 60 }, { usEquitiesOpen: true }).priceUsd).toBe(15.34)
    expect(toLcxStockRow({ ...HIMSC, marketUpdatedAt: nowSec - 3600 }, { usEquitiesOpen: true }).priceUsd).toBeNull()
    expect(toLcxStockRow({ ...HIMSC, marketUpdatedAt: nowSec - 60 }).priceUsd).toBe(15.34)
  })
})

describe('mod', () => {
  it("sell_only kalir; 'buy_only', 'FULL', '', undefined, null -> satir dusurulur", () => {
    expect(toLcxStockRow({ ...HIMSC, mode: 'sell_only' }, OPEN).mode).toBe('sell_only')
    for (const bad of ['buy_only', 'FULL', '', undefined, null, 1, true]) {
      expect(toLcxStockRow({ ...HIMSC, mode: bad }, OPEN), String(bad)).toBeNull()
    }
  })

  it("dayanak gecersizse (null, 'tsla', 12 harf) satir dusmez: underlying null + mode sell_only", () => {
    for (const bad of [null, 'tsla', 'TSLATSLATSLA', undefined, '', 5]) {
      const row = toLcxStockRow({ ...HIMSC, underlying: bad }, OPEN)
      expect(row, String(bad)).not.toBeNull()
      expect(row.underlying, String(bad)).toBeNull()
      expect(row.mode, String(bad)).toBe('sell_only')
      expect(row.referenced).toBe(false)
      expect(row.symbol).toBe('HIMSC')
    }
  })

  it("marketHours gecersizse (null, 'weekends') satir dusmez: marketHours null, marketOpen null, mode sell_only", () => {
    for (const bad of [null, 'weekends', undefined, 'US_EQUITIES']) {
      const row = toLcxStockRow({ ...HIMSC, marketHours: bad }, OPEN)
      expect(row, String(bad)).not.toBeNull()
      expect(row.marketHours, String(bad)).toBeNull()
      expect(row.marketOpen, String(bad)).toBeNull()
      expect(row.mode, String(bad)).toBe('sell_only')
    }
  })

  it('dusurme zaten sell_only olan satiri degistirmez; gecerli dayanak ve saatte full kalir', () => {
    expect(toLcxStockRow({ ...HIMSC, underlying: null, mode: 'sell_only' }, OPEN).mode).toBe('sell_only')
    expect(toLcxStockRow(HIMSC, OPEN).mode).toBe('full')
    expect(toLcxStockRow({ ...HIMSC, underlying: 'BRK.B' }, OPEN)).toMatchObject({ underlying: 'BRK.B', mode: 'full' })
  })

  it('zorunlu alanlar (chainId, address, symbol, decimals, issuer) bozuksa satir dusurulur', () => {
    const bad = {
      chainId: [1337, '8453', null, 8453.5],
      address: ['0x123', '', null, undefined, 5, '0x' + 'g'.repeat(40)],
      symbol: ['', null, undefined, 5],
      decimals: [-1, 37, 7.5, '8', null],
      issuer: [null, undefined, '!!', 5, 'bstocks', 'xstocks'],
    }
    for (const [field, values] of Object.entries(bad)) {
      for (const v of values) {
        expect(toLcxStockRow({ ...HIMSC, [field]: v }, OPEN), `${field}=${String(v)}`).toBeNull()
      }
    }
  })

  it('referansli ve referanssiz kurucu ayni kimlik kurallarini uygular (ortak lcxIdentity): bozuk zorunlu alan iki yolda da satiri dusurur', () => {
    const bad = {
      chainId: [1337, '8453', null, 8453.5],
      address: ['0x123', '', null, undefined, 5, '0x' + 'g'.repeat(40)],
      symbol: ['', null, undefined, 5],
      decimals: [-1, 37, 7.5, '8', null],
      issuer: [null, undefined, '!!', 5, 'bstocks', 'xstocks'],
    }
    // TSLAC referansli yoldan, HIMSC referanssiz yoldan gecer; ikisi de gecerli halde satir uretir.
    for (const base of [TSLAC, HIMSC]) {
      expect(toLcxStockRow(base, OPEN), base.symbol).not.toBeNull()
      for (const [field, values] of Object.entries(bad)) {
        for (const v of values) {
          expect(toLcxStockRow({ ...base, [field]: v }, OPEN), `${base.symbol} ${field}=${String(v)}`).toBeNull()
        }
      }
    }
    // Sinir degerleri iki yolda da gecerli: ondalik 0 ve 36; ihracci biciminin normallesmesi.
    for (const base of [TSLAC, HIMSC]) {
      expect(toLcxStockRow({ ...base, decimals: 0 }, OPEN)?.decimals, base.symbol).toBe(0)
      expect(toLcxStockRow({ ...base, decimals: 36 }, OPEN)?.decimals, base.symbol).toBe(36)
      expect(toLcxStockRow({ ...base, issuer: 'Coin Base' }, OPEN)?.issuer, base.symbol).toBe('coin-base')
    }
  })

  it('ad bos ya da dize degilse iki yolda da sembole duser; kimlik alanlarinin anahtar sirasi iki satirda ayni', () => {
    for (const base of [TSLAC, HIMSC]) {
      for (const name of ['', null, undefined, 5]) {
        expect(toLcxStockRow({ ...base, name }, OPEN)?.name, `${base.symbol} name=${String(name)}`).toBe(base.symbol)
      }
    }
    const identityKeys = ['issuer', 'chainId', 'symbol', 'name', 'address', 'decimals']
    expect(Object.keys(toLcxStockRow(TSLAC, OPEN)).slice(0, 6)).toEqual(identityKeys)
    expect(Object.keys(toLcxStockRow(HIMSC, OPEN)).slice(0, 6)).toEqual(identityKeys)
  })

  it("referenced yalniz tam false iken referanssiz dala girer: 'false', 0, undefined, true girmez", () => {
    // Gecerli referansli satir (TSLAC) bu degerlerle referansli yolda kalir: 16 anahtar, referenced / mode / priceSource YOK.
    for (const v of ['false', 0, undefined, true, null, '']) {
      const row = toLcxStockRow({ ...TSLAC, referenced: v }, OPEN)
      expect(row, String(v)).not.toBeNull()
      expect(Object.keys(row).sort(), String(v)).toEqual(REFERENCED_KEYS)
      expect(row, String(v)).not.toHaveProperty('referenced')
      expect(row, String(v)).not.toHaveProperty('mode')
      expect(row, String(v)).not.toHaveProperty('priceSource')
      expect(row.priceUsd, String(v)).toBe(388.61280861)
    }
    // Yalniz tam false referanssiz daldir: ayni TSLAC satiri referanssiz kurulur.
    expect(toLcxStockRow({ ...TSLAC, referenced: false, mode: 'full' }, OPEN)).toMatchObject({ referenced: false, mode: 'full', priceSource: 'market' })
    expect(toLcxStockRow({ ...HIMSC, referenced: false }, OPEN)).not.toBeNull()
  })

  it('girdi donmus degil ve degistirilmez', () => {
    const raw = { ...HIMSC }
    toLcxStockRow(raw, OPEN)
    expect(raw).toEqual(HIMSC)
  })
})

describe('liste-ayari', () => {
  it('gecerli ayarla referanssiz + referansli satir: 2 satir, lcxUnrefConfig() ayar', () => {
    expect(setLcxStockRows([HIMSC, TSLAC], { ...OPEN, unref: UNREF_CFG })).toBe(2)
    expect(lcxStockRows().map((r) => r.symbol)).toEqual(['HIMSC', 'TSLAC'])
    expect(lcxUnrefConfig()).toEqual(UNREF_CFG)
    expect(Object.isFrozen(lcxUnrefConfig())).toBe(true)
    expect(isLcxStock(8453, HIMSC.address)).toBe(true)
    expect(stockEntry(8453, HIMSC.address)).toMatchObject({ referenced: false, mode: 'full', source: 'lcx' })
  })

  it('ayar yok ya da gecersiz ({capUsd:0}, nesne degil): referanssiz satir atlanir, yalniz TSLAC; ayar null', () => {
    for (const unref of [undefined, null, {}, { capUsd: 0 }, { capUsd: -5 }, { capUsd: 1.5 }, { capUsd: '1000' }, 'x', [], { ...UNREF_CFG, capUsd: NaN }]) {
      _resetLcxStockRows()
      expect(setLcxStockRows([HIMSC, TSLAC], { ...OPEN, unref }), JSON.stringify(unref)).toBe(1)
      expect(lcxStockRows().map((r) => r.symbol)).toEqual(['TSLAC'])
      expect(lcxUnrefConfig(), JSON.stringify(unref)).toBeNull()
    }
  })

  it('opts hic verilmezse de referanssiz satir atlanir (eski cagri bicimi)', () => {
    expect(setLcxStockRows([HIMSC, TSLAC])).toBe(1)
    expect(lcxStockRows().map((r) => r.symbol)).toEqual(['TSLAC'])
    expect(lcxUnrefConfig()).toBeNull()
  })

  it('her cagri satirlari VE ayari birlikte degistirir', () => {
    setLcxStockRows([HIMSC, TSLAC], { ...OPEN, unref: UNREF_CFG })
    expect(lcxUnrefConfig()).toEqual(UNREF_CFG)

    expect(setLcxStockRows([TSLAC], OPEN)).toBe(1)
    expect(lcxUnrefConfig()).toBeNull()
    expect(lcxStockRows().map((r) => r.symbol)).toEqual(['TSLAC'])

    setLcxStockRows([HIMSC], { ...OPEN, unref: { ...UNREF_CFG, capUsd: 250 } })
    expect(lcxUnrefConfig()).toEqual({ ...UNREF_CFG, capUsd: 250 })
    expect(lcxStockRows().map((r) => r.symbol)).toEqual(['HIMSC'])
  })

  it('_resetLcxStockRows ayari da sifirlar', () => {
    setLcxStockRows([HIMSC], { ...OPEN, unref: UNREF_CFG })
    _resetLcxStockRows()
    expect(lcxUnrefConfig()).toBeNull()
    expect(lcxStockRows()).toEqual([])
  })

  it('ayarin bilinmeyen alanlari null kalir ama capUsd gecerliyse ayar tutulur', () => {
    setLcxStockRows([HIMSC], { ...OPEN, unref: { capUsd: 500 } })
    expect(lcxUnrefConfig()).toEqual({ mode: null, capUsd: 500, sellCapUsd: null, maxSlippageBps: null })
  })

  it('statik katalog adresli referenced:false ham satir atilir (statik kazanir, D-6); ayar yine tutulur', () => {
    const bstock = BSTOCKS[0]
    const raw = { ...HIMSC, chainId: BSTOCKS_CHAIN_ID, address: bstock.address, symbol: bstock.symbol }
    expect(setLcxStockRows([raw, HIMSC], { ...OPEN, unref: UNREF_CFG })).toBe(1)
    expect(lcxStockRows().map((r) => r.symbol)).toEqual(['HIMSC'])
    expect(isLcxStock(BSTOCKS_CHAIN_ID, bstock.address)).toBe(false)
    expect(stockEntry(BSTOCKS_CHAIN_ID, bstock.address).source).toBeUndefined()
  })

  it('ayni anahtar iki kez gelirse ilki kalir; gecersiz referanssiz satir ayari bozmaz', () => {
    const bad = { ...HIMSC, mode: 'buy_only' }
    expect(setLcxStockRows([HIMSC, { ...HIMSC, mode: 'sell_only' }, bad], { ...OPEN, unref: UNREF_CFG })).toBe(1)
    expect(lcxStockRows()[0].mode).toBe('full')
    expect(lcxUnrefConfig()).toEqual(UNREF_CFG)
  })

  it('referanssiz LCX satiri da genel takas ve koprudan dislanir (isLcxStock)', () => {
    setLcxStockRows([HIMSC], { ...OPEN, unref: UNREF_CFG })
    expect(isGeneralSwapExcluded(8453, HIMSC.address)).toBe(true)
    expect(isBridgeBlocked(8453, HIMSC.address)).toBe(true)
  })
})

// LOGO (Gorev L1): iki kurucu `image`i depodaki logo tablosundan (utils/lcx/stockLogos.js) doldurur; tabloda olmayan satir ayni
// dayanakli baska bir LCX satirinin logosunu setLcxStockRows'ta odunc alir. Anahtar kumesi ve sirasi degismez, yalniz DEGER.
describe('logo', () => {
  // Gercek adresler (data/lcxStockLogos.json anahtarlari; sunucunun unref-candidates fiksturu).
  const HIMSC_REAL = Object.freeze({ ...HIMSC, address: '0xB20000000000000000000043a599976181Bcf336' })
  const TSLAON = Object.freeze({
    ...TSLAC, chainId: 1, address: '0xf6b1117ec07684D3958caD8BEb1b302bfD21103f', symbol: 'TSLAON', name: 'Tesla (Ondo Tokenized Stock)',
    decimals: 18, issuer: 'ondo',
  })
  // Tabloda olmayan uydurma adresler.
  const TSLA_NOLOGO = Object.freeze({ ...TSLAC, address: getAddress('0x' + 'd4'.repeat(20)), symbol: 'TSLAX2' })
  const SONY_NOLOGO = Object.freeze({ ...TSLAC, address: getAddress('0x' + 'd5'.repeat(20)), symbol: 'SONYC', underlying: 'SONY' })
  const keysOf = (row) => Object.keys(row)

  it('referansli satir: tablodaki anahtar -> image lcxStockLogo(...) ile ayni; 16 anahtar, sira degismez', () => {
    const row = toLcxStockRow(TSLAC, OPEN)
    expect(row.image).toEqual(lcxStockLogo(8453, TSLAC.address))
    expect(row.image).not.toBeNull()
    expect(keysOf(row)).toEqual(keysOf(toLcxStockRow(TSLA_NOLOGO, OPEN)))
    expect(keysOf(row)).toHaveLength(16)
    expect(Object.keys(row).sort()).toEqual(REFERENCED_KEYS)
    expect(Object.isFrozen(row)).toBe(true)
  })

  it('referanssiz satir: tablodaki anahtar -> image lcxStockLogo(...); anahtar sirasi uydurma adresli satirla ayni', () => {
    const row = toLcxStockRow(HIMSC_REAL, OPEN)
    expect(row.image).toEqual(lcxStockLogo(8453, HIMSC_REAL.address))
    expect(row.image).not.toBeNull()
    expect(keysOf(row)).toEqual(keysOf(toLcxStockRow(HIMSC, OPEN)))
    expect(toLcxStockRow(HIMSC, OPEN).image).toBeNull()
  })

  it('tabloda olmayan satir ayni dayanakli LCX satirinin logosunu odunc alir (listedeki ILK logolu kardes)', () => {
    setLcxStockRows([TSLA_NOLOGO, TSLAON, TSLAC], OPEN)
    const borrowed = stockEntry(8453, TSLA_NOLOGO.address)
    expect(borrowed.image).toEqual(lcxStockLogo(1, TSLAON.address))
    expect(Object.isFrozen(borrowed)).toBe(true)
    expect(keysOf(borrowed)).toEqual(keysOf(toLcxStockRow(TSLA_NOLOGO, OPEN)))
    expect(lcxStockRows()[0]).toBe(borrowed)
    expect(stockEntry(8453, TSLAC.address).image).toEqual(lcxStockLogo(8453, TSLAC.address))

    _resetLcxStockRows()
    setLcxStockRows([TSLAC, TSLA_NOLOGO, TSLAON], OPEN)
    expect(stockEntry(8453, TSLA_NOLOGO.address).image).toEqual(lcxStockLogo(8453, TSLAC.address))
  })

  it('ayni dayanakli logolu kardes yoksa image null kalir', () => {
    setLcxStockRows([SONY_NOLOGO, TSLAC], OPEN)
    expect(stockEntry(8453, SONY_NOLOGO.address).image).toBeNull()
    setLcxStockRows([SONY_NOLOGO, TSLA_NOLOGO], OPEN)
    expect(stockEntry(8453, SONY_NOLOGO.address).image).toBeNull()
    expect(stockEntry(8453, TSLA_NOLOGO.address).image).toBeNull()
  })

  it('dayanagi olmayan satir hic odunc almaz (sembolu kardesin dayanagina esit olsa da)', () => {
    const noUnderlying = { ...HIMSC, address: getAddress('0x' + 'd6'.repeat(20)), symbol: 'TSLA', underlying: 'tsla' }
    setLcxStockRows([noUnderlying, TSLAC], { ...OPEN, unref: UNREF_CFG })
    const row = stockEntry(8453, noUnderlying.address)
    expect(row.underlying).toBeNull()
    expect(row.image).toBeNull()
  })

  it('girdi satirlari degistirilmez', () => {
    const rows = [TSLA_NOLOGO, { ...TSLAON }, { ...TSLAC }]
    const before = structuredClone(rows)
    setLcxStockRows(rows, OPEN)
    expect(rows).toEqual(before)
    expect(rows[0]).toBe(TSLA_NOLOGO)
    expect(TSLA_NOLOGO).not.toHaveProperty('image')
  })
})

describe('isUnreferencedRow / isSellOnlyRow', () => {
  it('yalniz tam referenced:false ve mode:sell_only', () => {
    const unref = toLcxStockRow(HIMSC, OPEN)
    const sellOnly = toLcxStockRow({ ...HIMSC, mode: 'sell_only' }, OPEN)
    const ref = toLcxStockRow(TSLAC, OPEN)
    expect(isUnreferencedRow(unref)).toBe(true)
    expect(isUnreferencedRow(ref)).toBe(false)
    expect(isSellOnlyRow(unref)).toBe(false)
    expect(isSellOnlyRow(sellOnly)).toBe(true)
    expect(isSellOnlyRow(ref)).toBe(false)
    for (const v of [null, undefined, {}, 'x', 0, { referenced: 'false' }, { referenced: 0 }, { mode: 'SELL_ONLY' }]) {
      expect(isUnreferencedRow(v), String(v)).toBe(false)
      expect(isSellOnlyRow(v), String(v)).toBe(false)
    }
  })
})
