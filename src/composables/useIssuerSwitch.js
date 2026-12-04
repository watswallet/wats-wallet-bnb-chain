// Al/Sat ekraninda ihracci gecisi (bStocks / xStocks / LCX ihraccilari, AG BASINA N secenek). Spec 5.3, TK13.
//
// SOZLESME
// - Secenekler YALNIZ katalogdan gelir (`issuerOptions` -> `stockEntry`; LCX ihraccilari dinamik katmandan). Ekrandaki /
//   store'daki serbest adres hic kullanilmaz: hedef satir her zaman donuk katalog kaydidir. LCX satiri katalog kimligi
//   tasimaz: `selected_token_ref.id` / `selected_token_id` null yazilir (Home.openStock ile ayni).
// - CUZDANIN AKTIF AGI DEGISMEZ (kullanici karari 2026-10-23): ihracci degisince hedef satir baska
//   zincirde olsa bile `applyNetworkChange` CAGRILMAZ; yalniz `selected_token_ref` hedef satira yazilir.
//   Teklif, bakiye ve emir hissenin zincirinden calisir (StockTrade ag kilidi yok).
// - ILK ALIM KAPISI (Task 45, K34, K35): `eligibility` + `side` verilirse `options` Al'da YALNIZ uygun ihraccilari sunar, Sat'ta
//   uygunluk suzgeci uygulanmaz (tutulan uygun olmayan hisse Sat'ta kaybolmaz; `sell_only` kurali asagida). Yan etki YOK: yalniz
//   sunum suzgeci; `pick` bu listeden calistigi icin Al'da uygun olmayan ihracciya gecemez. Uygun kardese giris uzlastirmasi
//   `pickBuyRow` ile yapilir.
// - `sell_only` SATIR (referanssiz, alimi kapali; final inceleme cli-catalog-engine-2 karari, K5): Al'da HICBIR zaman ihracci secenegi ya da
//   ag satiri degildir (secili satir olsa bile). Sat'ta (ve `side` verilmediginde) YALNIZ secili satirsa secenek / ag satiridir: sahip ona
//   Hisseler listesinden ulasir (orada tutuldugu icin listelenir); tutulmayan `sell_only` kardes Sat'ta da sunulmaz. `pick` / `pickChain`
//   gorunen listeden calistigi icin gizli satira gecemez; `pickBuyRow` `sell_only` satiri her durumda reddeder.
// - `selected_token_ref` (+ `selected_token_id`) hedef satira yazilir ve `onSwitched`
//   ({ issuer, row, payToken }) atesler: ekran tutari, teklifi ve odeme tokenini sifirlar
//   (mevcut `setSide` kalibi). payToken hedef zincirin varsayilanidir (`defaultPayToken`).
import { computed, toValue } from 'vue'
import { networkStore } from '../store/network'
import { cryptoStore } from '../store/crypto'
import { LCX_ENABLED, XSTOCKS_ENABLED } from '../utils/featureFlags'
import { isSellOnlyRow, stockEntry } from '../utils/tokenizedStocks'
import { issuerOptions, companyRows } from '../utils/stocks/stockCompanies'
import { sameChainOptions } from '../utils/stocks/stockDetailModel'
import { defaultPayToken } from '../utils/stockTrade'

/** Home.openStock ile AYNI sekil: `crypto.selected_token_ref`. */
export function refOfRow(row) {
  return {
    id: row.coingeckoId,
    chainId: row.chainId,
    address: row.address,
    decimals: row.decimals,
    symbol: row.symbol,
  }
}

/**
 * @param {{ onSwitched?: (e:{issuer:string,row:object,payToken:object|null})=>void,
 *           xstocksEnabled?: boolean,
 *           lcxEnabled?: boolean,
 *           eligibility?: { isAvailable: (issuer:string)=>boolean, ready?: any },
 *           side?: () => ('buy'|'sell'),
 *           market?: () => ({state:'open'|'closed', nextChangeAt:string|null}|null),
 *           now?: () => Date }} [opts]
 *   `xstocksEnabled` / `lcxEnabled` testte enjekte edilir; uretimde varsayilan (bayrak) kullanilir. `lcxEnabled` kapaliyken LCX
 *   satirlari secenek, kardes satir ve ag secicide YOKTUR (dinamik katman yuklu olsa bile).
 *   `eligibility` + `side`: ikisi birlikte verilmezse suzgec YOK (eski davranis). `ready` false iken hicbir ihracci uygun
 *   sayilmaz (yukleme = gizli; useStockEligibility ile ayni kural).
 *   `market`: xStocks ihraccisinin piyasa durumu (marketStatus). null/bilinmiyor -> kilit YOK.
 */
export function useIssuerSwitch({ onSwitched, xstocksEnabled = XSTOCKS_ENABLED, lcxEnabled = LCX_ENABLED, market = () => null, now = () => new Date(), eligibility = null, side = null } = {}) {
  const network = networkStore()
  const crypto = cryptoStore()

  const currentEntry = computed(() => {
    const r = crypto.selected_token_ref
    return r ? stockEntry(r.chainId, r.address) : null
  })
  // Ihracci gecisi YALNIZ sayfanin su anki aginda (secili satirin chainId'si; kullanici karari 2026-10-28).
  // `available`: o ihraccinin ayni hisse icin bu agda satiri var; yoksa secenek gorunur ama PASIF (row = issuerOptions satiri).
  // Pasif secenek yalniz bStocks / xStocks'tur (statik satir secili iken baska agdaki karsiligi); LCX ihraccilari ve LCX satiri
  // secili iken hicbir secenek pasif degildir: issuerOptions LCX icin yalniz ayni agdaki satirlari verir.
  // `sell_only` satir (referanssiz, alimi kapali) Al'da secenek de, ag de olamaz; Sat'ta (ya da `side` verilmediginde) yalniz SECILI satirsa
  // gorunur (bkz. SOZLESME). Satir kimligi zincir + adresle (kucuk harf) karsilastirilir: `sameRow` hem secili satir denetiminin
  // (isCurrentRow) hem giris uzlastirmasinin (pickBuyRow) TEK kuralidir; eksik satir hicbir satirla ayni degildir.
  const sameRow = (a, b) => Boolean(a) && Boolean(b)
    && Number(a.chainId) === Number(b.chainId) && a.address.toLowerCase() === b.address.toLowerCase()
  const buySide = () => typeof side === 'function' && side() === 'buy'
  const isCurrentRow = (row) => sameRow(row, currentEntry.value)
  const hiddenSellOnly = (row) => isSellOnlyRow(row) && (buySide() || !isCurrentRow(row))
  const allOptions = computed(() => {
    const cur = currentEntry.value
    return issuerOptions(cur, {
      xstocksEnabled,
      lcxEnabled,
      activeChainId: network.currentNetwork?.chainId ?? null,
    }).map((o) => {
      const same = cur
        ? companyRows(cur.underlying, { xstocksEnabled, lcxEnabled }).find((r) => r.issuer === o.issuer && Number(r.chainId) === Number(cur.chainId))
        : null
      return { ...o, available: Boolean(same) }
    }).filter((o) => !hiddenSellOnly(o.row))
  })
  const eligible = (issuer) => Boolean(eligibility) && toValue(eligibility.ready ?? true) !== false && eligibility.isAvailable(issuer)
  // Al'da yalniz uygun ihracci; Sat'ta uygunluk suzgeci yok (K34, K35; `sell_only` kurali allOptions'ta). Piyasa kilidi ve piyasa satiri
  // uygunluk suzgecinden gecmemis listeden okunur.
  const options = computed(() => (eligibility && side && side() === 'buy' ? allOptions.value.filter((o) => eligible(o.issuer)) : allOptions.value))
  // Secili hissenin AYNI sirket + AYNI zincirdeki tum ihracci satirlari (giris uzlastirmasi ve "Al sunulabilir mi" icin).
  const sameRows = computed(() => sameChainOptions(currentEntry.value, { xstocksEnabled, lcxEnabled }))
  const selected = computed(() => currentEntry.value?.issuer ?? null)

  // Ihracci piyasasi KAPALIYKEN xStocks icin 'alim kapali' notu (kullanici karari 2026-10-24; dugme aktif, satis acik).
  // Durum bilinmiyorsa (null) kilit yok: mevcut davranis. `kind`: kapali donem hafta sonuna denk mi.
  const xLock = computed(() => {
    const m = market()
    if (!m || m.state !== 'closed') return null
    if (!allOptions.value.some((o) => o.issuer === 'xstocks') && currentEntry.value?.issuer !== 'xstocks') return null
    const next = typeof m.nextChangeAt === 'string' ? new Date(m.nextChangeAt) : null
    const nextOk = next && Number.isFinite(next.getTime())
    const day = now().getDay()
    const weekend = day === 0 || day === 6 || Boolean(nextOk && next.getDay() === 1)
    return { issuer: 'xstocks', kind: weekend ? 'weekend' : 'market', nextChangeAt: nextOk ? m.nextChangeAt : null }
  })
  // xStocks secili ve piyasa kapali: ekran yalniz AL'i kilitler (Sat acik; kullanici karari 2026-10-24). Secici dugmesi pasiflenmez.
  // Kilit YALNIZ xStocks'tur: LCX (ya da bStocks) secili iken, listede xStocks secenegi olsa da `blocked` false kalir.
  const blocked = computed(() => Boolean(xLock.value) && selected.value === 'xstocks')

  // Ag secici: SECILI ihraccinin ayni dayanak icin katalogdaki tum satirlari (bStocks yalniz BSC; LCX ihraccisi kendi aglari).
  const chainRows = computed(() => {
    const cur = currentEntry.value
    if (!cur) return []
    return companyRows(cur.underlying, { xstocksEnabled, lcxEnabled }).filter((r) => r.issuer === cur.issuer && !hiddenSellOnly(r))
  })
  const chain = computed(() => (currentEntry.value ? Number(currentEntry.value.chainId) : null))

  function commit(row) {
    crypto.selected_token_ref = refOfRow(row)
    crypto.selected_token_id = row.coingeckoId
    onSwitched?.({ issuer: row.issuer, row, payToken: defaultPayToken(row.chainId) })
  }

  /** Yalniz hisse baglami (selected_token_ref) degisir; cuzdanin aktif agi DEGISMEZ. */
  function pickChain(chainId) {
    const cur = currentEntry.value
    const row = chainRows.value.find((r) => Number(r.chainId) === Number(chainId))
    if (!cur || !row) return { ok: false, reason: 'unknown-chain' }
    if (Number(row.chainId) === Number(cur.chainId)) return { ok: true, changed: false }
    commit(row)
    return { ok: true, changed: true, row }
  }

  /**
   * Eszamanlidir (ag beklemesi yok): ref ve olay ayni adimda yazilir.
   * @returns {{ok:true, changed:boolean, row?:object}|{ok:false, reason:'unknown-issuer'|'not-on-network'}}
   */
  function pick(issuer) {
    const start = currentEntry.value
    const option = options.value.find((o) => o.issuer === issuer)
    if (!start || !option) return { ok: false, reason: 'unknown-issuer' }
    if (option.issuer === start.issuer) return { ok: true, changed: false }

    // Hedef satir her zaman sayfanin AYNI agindaki satirdir; yoksa gecis yok (ag asla degismez).
    if (!option.available) return { ok: false, reason: 'not-on-network' }
    const row = option.row
    commit(row)
    return { ok: true, changed: true, row }
  }

  /**
   * Giris uzlastirmasi (PE21): secili satiri AYNI sirket + AYNI zincirdeki uygun kardese (offerable.buyRowFor secer) cevirir.
   * `commit` ile AYNI yazim ve olay (cuzdanin aktif agi DEGISMEZ). `pick` DEGIL: `pick` `options`'tan arar ve `options` Al'da
   * zaten uygun olanlara suzuludur; satira bu listenin disindan ulasmak icin bu islev vardir. Kardes yalniz `sameRows`'tan
   * (katalog) kabul edilir; baska sirketin / agin satiri reddedilir; `sell_only` satir da reddedilir (alim satiri olamaz).
   * @returns {{ok:true, changed:true, row:object}|{ok:false, reason:'unknown-row'}}
   */
  function pickBuyRow(row) {
    const cur = currentEntry.value
    const known = row && cur ? sameRows.value.find((r) => sameRow(r, row)) : null
    if (!known || isSellOnlyRow(known) || sameRow(known, cur)) return { ok: false, reason: 'unknown-row' }
    commit(known)
    return { ok: true, changed: true, row: known }
  }

  // Piyasa durumu okunacak xStocks satiri (yoksa null).
  const marketRow = computed(() => allOptions.value.find((o) => o.issuer === 'xstocks')?.row ?? null)

  return { options, selected, pick, pickBuyRow, sameRows, chainRows, chain, pickChain, xLock, blocked, marketRow }
}
