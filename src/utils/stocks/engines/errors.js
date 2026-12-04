// Motor hata sozlesmesi (spec 7.5): CoW kodlari AYNEN + pancake'e ozgu eklemeler + LCX hisse (RWA) eklemeleri. Kapali kume.
import { COW_ERROR } from '../../cow/errors'

/** Yalniz pancake (bStocks) motorunun ekledigi kodlar; CoW ile ortak olanlar (NO_LIQUIDITY, AMOUNT_TOO_SMALL, ...) COW_ERROR'dadir. */
export const PANCAKE_ERROR_CODES = Object.freeze([
  'NO_ROUTE',
  'MULTIPLIER_UNREADABLE',
  'PRICE_IMPACT_HIGH',
  'ATS_BLOCKED',
  'SWAP_FAILED',
  'SWAP_REVERTED',
  'CHAIN_UNSUPPORTED',
])

/**
 * Yalniz LCX hisse (RWA) motorunun ekledigi kodlar (Bolum 2, Gorev 7). Eslesme tablosu lcxEngine.js'tedir; SWAP_REVERTED, NO_ROUTE,
 * QUOTE_EXPIRED, INSUFFICIENT_BALANCE ve STOCK_GATE mevcut kodlardir ve yeniden kullanilir. SLIPPAGE_LIMIT: kullanicinin kayma ayari LCX'in
 * en fazla %20'sini asiyor (arka plan LCX_SLIPPAGE_LIMIT); ayari dusurmek cozer. REF_PRICE_OFF_CLOSED: referans fiyat reddi (REF_PRICE_OFF) ABD
 * piyasasi kapaliyken (red govdesinde marketOpen === false) gelirse; referans son kapanistir, sebep tutar degil kapali piyasadir.
 * REFERANSSIZ HISSE (ozellik A, Gorev 16): UNREF_CAP islem basi tavan (sunucu unref_cap ya da arka plan LCX_UNREF_CAP), UNREF_PRICE_OFF havuz /
 * piyasa fiyati uyusmuyor (unref_price_off, pricing_unreliable), UNREF_COST toplam maliyet cok yuksek (unref_cost, impact_too_high),
 * UNREF_BUY_PAUSED alim durduruldu (unref_buy_paused; satis calisir), UNREF_ACK kullanici uyariyi onaylamadi (yerel ya da arka plan LCX_UNREF_ACK).
 */
export const LCX_ERROR_CODES = Object.freeze([
  'REF_PRICE_OFF',
  'REF_PRICE_OFF_CLOSED',
  'NO_REFERENCE_PRICE',
  'INSUFFICIENT_LIQUIDITY',
  'RWA_EXCLUDED',
  'ISSUER_MISMATCH',
  'LCX_UNAVAILABLE',
  'LCX_TX_REJECTED',
  'SLIPPAGE_LIMIT',
  'UNREF_CAP',
  'UNREF_PRICE_OFF',
  'UNREF_COST',
  'UNREF_BUY_PAUSED',
  'UNREF_ACK',
])

export const ENGINE_ERROR = Object.freeze({
  ...COW_ERROR,
  ...Object.fromEntries(PANCAKE_ERROR_CODES.map((k) => [k, k])),
  ...Object.fromEntries(LCX_ERROR_CODES.map((k) => [k, k])),
})

export const isEngineCode = (code) => typeof code === 'string' && Object.hasOwn(ENGINE_ERROR, code)

export const engineErrorKey = (code) => `stockTrade.error.${isEngineCode(code) ? code : 'UNKNOWN'}`
