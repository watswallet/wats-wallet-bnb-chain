// LCX hisse tokenlerinin SIRKET LOGOSU (Gorev L1): saf modul; ag, chrome ve depo yok. Tek veri kaynagi data/lcxStockLogos.json
// ("<chainId>:<0xkucukadres>": "<CoinGecko large gorsel adresi>"); dosyayi sunucudaki betik uretir (server/scripts/lcx-stock-logos.mjs).
// Gorsel sunucusu bStocks katalogunun zaten kullandigi CoinGecko gorsel sunucusudur: yeni bir sunucu eklenmez.
//
// Sonuc bStocks katalogundaki `image` ile ayni bicimdedir: { large, small, thumb } (small / thumb, adresteki `/large/` yerine
// `/small/` / `/thumb/`). Kurala uymayan deger (baska sunucu, http:, `/large/` yok ya da birden cok, dize degil) logo sayilmaz: null.
import LCX_STOCK_LOGOS from '../../data/lcxStockLogos.json'

const LOGO_PREFIX = 'https://coin-images.coingecko.com/coins/images/'

/** Verilen tablodan logo: { large, small, thumb } (donmus) ya da null. Anahtar `<chainId>:<adres kucuk harf>`. */
export function lcxStockLogoFrom(table, chainId, address) {
    if (table === null || typeof table !== 'object') return null
    if (!Number.isInteger(chainId) || chainId <= 0) return null
    if (typeof address !== 'string' || address === '') return null
    const key = `${chainId}:${address.toLowerCase()}`
    if (!Object.hasOwn(table, key)) return null
    const large = table[key]
    if (typeof large !== 'string' || !large.startsWith(LOGO_PREFIX) || large.split('/large/').length !== 2) return null
    return Object.freeze({ large, small: large.replace('/large/', '/small/'), thumb: large.replace('/large/', '/thumb/') })
}

/** Depodaki tablodan logo (bkz. lcxStockLogoFrom). */
export const lcxStockLogo = (chainId, address) => lcxStockLogoFrom(LCX_STOCK_LOGOS, chainId, address)
