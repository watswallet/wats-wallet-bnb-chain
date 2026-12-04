// REFERANSSIZ HISSE EKRAN MODELI (Gorev 17; spec 5.4). SAF modul: vue, chrome, ag, depo YOK; yalniz para bicimleyici ve satir yuklemleri.
// Ekranlar (trade karti, detay, liste) bu modelden anahtar ve metin alir; i18n cagrisi ve DOM burada degil.
//
//   - rozet: sell_only satir `stockUnref.sellOnly`, referanssiz tam satir `stockUnref.badge`; referansli / statik satir rozetsiz (null).
//   - kart: piyasa fiyati (CoinGecko) ve fark; piyasa yoksa ikisi de cizgi. Satimdaki uyarilar iki anahtara indirgenir.
import { formatMoney } from '../money'
import { isSellOnlyRow, isUnreferencedRow } from '../tokenizedStocks'

const DASH = '-'
const PRICE_WARNS = new Set(['band', 'cost', 'no_impact'])

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * Satir rozeti. `sell_only` ONCE bakilir (satir referanssiz de olsa gorunen etiket "Yalniz satis"); sonra referanssiz satir. Baska her
 * satir (referansli LCX, statik katalog, bozuk girdi) null.
 * @param {object|null|undefined} row
 * @returns {{ kind: 'badge'|'sellOnly', key: string }|null}
 */
export function unrefBadgeOf(row) {
    if (isSellOnlyRow(row)) return { kind: 'sellOnly', key: 'stockUnref.sellOnly' }
    if (isUnreferencedRow(row)) return { kind: 'badge', key: 'stockUnref.badge' }
    return null
}

/**
 * `display.unref.warnings` -> uyari metni anahtarlari. band | cost | no_impact tek fiyat uyarisina, no_market piyasa kontrolu
 * uyarisina iner; sira [fiyat, piyasa], tekrarsiz. Dizi degilse ya da bilinmeyen kodsa uyari yok.
 * @param {unknown} warnings
 * @returns {string[]}
 */
export function unrefWarnKeys(warnings) {
    if (!Array.isArray(warnings)) return []
    const keys = []
    if (warnings.some((w) => PRICE_WARNS.has(w))) keys.push('stockUnref.warn.price')
    if (warnings.includes('no_market')) keys.push('stockUnref.warn.noMarket')
    return keys
}

/**
 * Piyasa fiyatindan fark (baz puan -> yuzde): `+0.15%`. Pozitifte `+`, sifirda isaretsiz; sonlu sayi degilse '-'.
 * Isaret yuvarlanmis degerden alinir (-0.1 bps '-0.00%' olmasin).
 * @param {unknown} devBps
 * @returns {string}
 */
export function unrefGapText(devBps) {
    if (!isFiniteNumber(devBps)) return DASH
    const pct = Number((devBps / 100).toFixed(2))
    return `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`
}

/**
 * Piyasa fiyati (CoinGecko, USD) ekranin para birimiyle; yoksa ya da bicimlenemezse '-'.
 * @param {{ usd?: number }|null|undefined} market
 * @param {object} display ekranin para birimi nesnesi (money.js)
 * @param {string} locale
 * @returns {string}
 */
export function unrefMarketText(market, display, locale) {
    if (!isFiniteNumber(market?.usd)) return DASH
    return formatMoney(market.usd, display, { locale, style: 'price' }) ?? DASH
}

/**
 * Islem basina tavan (USD) ekranin para birimiyle. Pozitif sonlu sayi degilse '' (cagiran tavan cumlesini yazmaz).
 * @param {unknown} capUsd
 * @param {object} display
 * @param {string} locale
 * @returns {string}
 */
export function unrefCapText(capUsd, display, locale) {
    if (!isFiniteNumber(capUsd) || capUsd <= 0) return ''
    return formatMoney(capUsd, display, { locale }) ?? ''
}

/**
 * Teklif kartinin referanssiz bolumu. Piyasa metni cizgiyse (piyasa yok, `market` nesne ama `usd` sonlu degil ya da bicimlenemedi)
 * fark da cizgidir: devBps piyasaya bagli bir sayidir, gosterilen bir piyasa fiyati yokken tek basina yazilmaz.
 * @param {{ unref?: object|null, display?: object, locale?: string }} p
 * @returns {{ marketText: string, gapText: string, warnKeys: string[] }}
 */
export function unrefCardOf({ unref, display, locale } = {}) {
    const marketText = unrefMarketText(unref?.market, display, locale)
    return {
        marketText,
        gapText: marketText === DASH ? DASH : unrefGapText(unref.devBps),
        warnKeys: unrefWarnKeys(unref?.warnings),
    }
}
