// Al/Sat ekraninin MOTORA BAGLI kapilari (spec 5.3, T14). Motorun ALANLARINA bakar, kimligine degil (Bolum 2, Gorev 8):
// ATS ucreti `usesAts` olan her motorda (bStocks pancake, LCX) etkindir; fiyat etkisi onayi `hasPriceImpactGate` olanda.
// xStocks (cow) icin hicbir sey istemez ve hicbir kapi uretmez (extraBlock hep null).
//
//  1) ATS ucreti: hazir teklifin COZULMUS istegiyle (`quote.result.request`, index/slippage dahil) motorun
//     `atsPayload`i hesaplanir ve mevcut `useAtsOpFee` ile ATS_SWAP_FEE_QUOTE istenir (Swap.vue ile ayni yuk).
//     Ucret yalniz GECERLI TEKLIFE aittir: teklif kimligi degisince eski ucret SAYILMAZ (`loadedFor`).
//  2) Fiyat etkisi onayi (> %5): onay kutusu her yeni teklifte duser; olculemeyen etki (N/A) kilitlemez.
//
//  3) Referanssiz hisse onayi (spec 5.4): teklifin `display.unref` blogu varken kullanici uyariyi onaylamadan islem acilmaz; onay
//     chain:hisse:yon anahtarlidir ve teklif yenilenince silinmez.
//
// Ekran kapiyi `extraBlock` ile okur: null = ek engel yok. Sira: ucret kapilari, 'unref-ack', sonra fiyat etkisi onayi.
// Hesap yoktur: sayilar `useAtsOpFee` ve motorun `display`inden gelir.
import { computed, reactive, ref, watch } from 'vue'
import { useAtsOpFee } from './useAtsOpFee'
import { priceImpactBlocked } from '../utils/stocks/engines/pancakeQuote'
import { unrefAckValue } from '../utils/lcx/unrefGuard'

/**
 * @param {{ engine: import('vue').Ref<object|null>, quote: object, account?: import('vue').Ref<object|null> }} opts
 *   engine: engineFor(...) sonucu (ref). quote: reaktif useCowQuote cikisi (state, quoteId, result).
 *   account: aktif hesap (ATS kurulumu icin adres).
 */
export function useStockEngineGates({ engine, quote, account = ref(null) } = {}) {
  const ats = reactive(useAtsOpFee())
  const acknowledged = ref(false)
  // Ucreti YUKLENMIS son teklif kimligi: atsQuoted ve ats-loading karari bununla verilir.
  const loadedFor = ref(null)
  let lastPayload = null

  // ATS ucreti istenir ve `atsQuoted` ZORUNLUDUR (yoksa place ATS_BLOCKED der) yalniz motor `usesAts: true` diyorsa; tam `true` aranir.
  const usesAts = computed(() => engine.value?.usesAts === true)

  const payload = computed(() => {
    if (!usesAts.value || quote.state !== 'ready') return null
    const request = quote.result?.request
    return request ? engine.value.atsPayload(request) : null
  })

  async function loadFor(p, id) {
    lastPayload = p
    loadedFor.value = null
    await ats.load(p)
    // Bu arada yeni teklif/yuk geldiyse eski sonuc YENIYE sayilmaz.
    if (lastPayload === p && quote.quoteId === id) loadedFor.value = id
  }

  function resetFee() {
    lastPayload = null
    loadedFor.value = null
    ats.reset()
  }

  watch(
    payload,
    (p) => {
      if (p) {
        loadFor(p, quote.quoteId)
        return
      }
      // 'loading' ara durumunda eski ucret kalir (kart yanip sonmesin); karar yine de loadedFor'dadir.
      if (!usesAts.value || quote.state === 'idle' || quote.state === 'error' || quote.state === 'locked') resetFee()
    },
    { immediate: true },
  )
  // Motor degisince (nesne kimligi) onceki motorun ucreti yenisine SAYILMAZ.
  watch(() => engine.value, () => resetFee())
  watch(() => quote.quoteId, () => {
    acknowledged.value = false
  })

  const atsQuoted = computed(() =>
    usesAts.value && loadedFor.value !== null && loadedFor.value === quote.quoteId && ats.atsFee != null
      ? { transferFee: ats.atsFee, commissionFee: ats.commissionHuman }
      : null,
  )

  // null | 'ats-loading' | 'ats-insufficient' | 'ats-blocked'
  const atsBlock = computed(() => {
    if (!usesAts.value || quote.state !== 'ready') return null
    if (ats.loading || loadedFor.value !== quote.quoteId) return 'ats-loading'
    if (ats.atsFee != null && ats.insufficient) return 'ats-insufficient'
    if (!ats.ready || ats.atsFee == null) return 'ats-blocked'
    return null
  })
  const atsBlocked = computed(() => atsBlock.value === 'ats-insufficient' || atsBlock.value === 'ats-blocked')

  const impact = computed(() => quote.result?.display?.priceImpact ?? null)
  const gated = computed(() => engine.value?.hasPriceImpactGate === true && quote.state === 'ready')
  const priceImpactHigh = computed(() => gated.value && impact.value?.high === true)
  const priceImpactUnmeasured = computed(() => gated.value && impact.value?.unmeasured === true)
  const impactBlock = computed(() => (priceImpactHigh.value && priceImpactBlocked(impact.value, acknowledged.value).blocked ? 'price-impact' : null))

  // Referanssiz hisse onayi (spec 5.4): hazir teklifte `display.unref` DUZ NESNE ise teklif referanssizdir; dize, sayi, dizi ya da null
  // referanssiz sayilmaz, ama `{}` bile sayilir (kapali-basarisiz: onay istenir). Onay `chain:hisse:yon` anahtarlidir ve `acknowledged`dan AYRI tutulur: o her `quoteId`'de
  // duser, bu teklif yenilenince KALIR (yenileme loading araya girse de ayni anahtar yeniden belirir). Baska hisse / yon / zincir
  // icin verilen onay gecmez. Anahtar kurulamazsa (istek eksik/bozuk) onay yazilamaz ve okunamaz: engel kalir.
  const unref = computed(() => {
    if (quote.state !== 'ready') return null
    const raw = quote.result?.display?.unref
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
  })
  const unrefAckKey = computed(() => {
    if (unref.value === null) return null
    const request = quote.result?.request
    return unrefAckValue({ chainId: request?.chainId, stockAddress: request?.stockAddress, side: request?.side })
  })
  const unrefAcks = reactive(new Set())
  const unrefAck = computed({
    get: () => unrefAckKey.value !== null && unrefAcks.has(unrefAckKey.value),
    set: (v) => {
      const key = unrefAckKey.value
      if (key === null) return
      if (v === true) unrefAcks.add(key)
      else unrefAcks.delete(key)
    },
  })
  const unrefBlock = computed(() => (unref.value !== null && !unrefAck.value ? 'unref-ack' : null))

  const extraBlock = computed(() => atsBlock.value ?? unrefBlock.value ?? impactBlock.value)

  // ATS kurulumu (src-allowance/balance adimlari): ayni yukle calisir, sonra ucret tazelenir.
  async function startOnboarding() {
    const p = lastPayload
    const address = account.value?.address
    if (!p || !address) return false
    const ok = await ats.runOnboarding({ chainId: p.payload.chainId, address, index: p.payload.index })
    if (ok && lastPayload === p) await loadFor(p, quote.quoteId)
    return ok
  }

  return { ats, atsQuoted, atsBlock, atsBlocked, extraBlock, acknowledged, priceImpactHigh, priceImpactUnmeasured, unref, unrefAckKey, unrefAck, startOnboarding }
}
