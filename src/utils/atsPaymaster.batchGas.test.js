// Cok cagrili op'un callGasLimit'i (estimateBatchCallGas / buildAtsGasParams).
//
// CANLI BULGU 2026-11-20 (BSC, tx 0x8ea6c275...): token girdili LCX takasi [approve, swapSplit] op'u
// zincirde success=false indi ve ATS ucreti yandi. Cagrilar TEK TEK tahmin ediliyordu: izin henuz
// verilmemisken swapSplit tahmini revert etti (TransferFromFailed 0x90b8ec18) ve 200.000'lik sabit yedege
// dusuldu. callGasLimit 319.224 oldu; batch'in gercek ihtiyaci ~395.000 (EntryPoint'ten hesabin
// executeBatch'i olculdu). Kural:
//   - Hesap BIZIM delegemize 7702 ile bagliysa ve op birden cok cagriysa: batch, zincirde kosacagi
//     gibi (EntryPoint -> hesap.executeBatch) TEK tahminle olculur; icsel 21.000 dusulur.
//   - Bagli degilse (o agdaki ilk op) ya da bu olcum basarisizsa: eski cagri-cagri toplam. Durum
//     gecersiz kilma (state override) KULLANILMAZ: olculen RPC'lerin cogu onu sessizce yok sayiyor ve
//     tahmin gercegin cok altinda cikiyor (2026-11-20, 8 LCX aginin 6'sinda).
//   - Tahmin edilemeyen bir LCX router cagrisi 200.000 yerine LCX_SWAP_GAS_FALLBACK (1.000.000) alir.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ethers } from 'ethers'
import {
  estimateBatchCallGas, buildAtsGasParams, EXECUTE_OVERHEAD_GAS, LCX_SWAP_GAS_FALLBACK,
  DEPENDENT_CALL_GAS_FALLBACK, buildOpCallData, assertLcxOpWithinTxCap, ATS_OP_ABOVE_TX_CAP,
  assertNoLcxPreviewOnSend, ATS_PREVIEW_ON_SEND,
} from './atsPaymaster'
import { buildBatchCallData } from './sdk/gasless'
import { LCX_ROUTERS } from './lcx/routers'
import {
  LCX_GAS_STANDIN_MAX, LCX_HINT_MAX, lcxGasCap, lcxMaxTotalGas, lcxSendFallback, lcxSendGas, lcxPreviewGas,
} from './lcx/gas.js'
import { KAPI_SONUCU } from '../test-utils/kapiSonucu.js'
import { inspectLcxSwapTx } from './lcx/routerGuard.js'
import makerFixture from './lcx/fixtures/maker-builds-arbitrum.json'

const EP = '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108'
const DELEGATE = '0x268D193D74D3B9a13a82DA831302cf8DBdC9245A'
const FROM = '0x80B0fa700545984aF65df8116ad329af7952E739'
const DELEGATED_CODE = '0xef0100' + DELEGATE.slice(2).toLowerCase()
const USD1 = '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d'
const ROUTER = LCX_ROUTERS[56]
const ERC20 = new ethers.Interface(['function approve(address spender, uint256 amount) returns (bool)'])
const APPROVE = { to: USD1, value: 0n, data: ERC20.encodeFunctionData('approve', [ROUTER, 57556843655699489n]) }
const SWAP = { to: ROUTER, value: 0n, data: '0xfc54261d' + '00'.repeat(32) }
const OTHER = { to: '0x' + '9'.repeat(40), value: 0n, data: '0xabcdef' }

// estimateGas(tx): `byTarget` hedefe gore yanit (bigint ya da Error), batch (EntryPoint'ten) ayri.
function fakeProvider({ code = DELEGATED_CODE, codeThrows = false, batch = 395583n, byTarget = {} } = {}) {
  const calls = []
  return {
    calls,
    getCode: vi.fn(async () => { if (codeThrows) throw new Error('rpc'); return code }),
    estimateGas: vi.fn(async (tx) => {
      calls.push(tx)
      const r = tx.from && tx.from.toLowerCase() === EP.toLowerCase() ? batch : byTarget[String(tx.to).toLowerCase()]
      if (r instanceof Error) throw r
      if (r === undefined) throw new Error('beklenmeyen tahmin hedefi ' + tx.to)
      return r
    }),
    getBalance: async () => 1n,
    getTransactionCount: async () => 1,
    getFeeData: async () => ({ maxPriorityFeePerGas: 1n, gasPrice: 1n }),
    getBlock: async () => ({ baseFeePerGas: 1n }),
  }
}
const reverted = () => Object.assign(new Error('execution reverted'), { data: '0x90b8ec18' })
const perCall = (e) => e - 21000n + EXECUTE_OVERHEAD_GAS

describe('estimateBatchCallGas: bagli hesapta batch tek tahminle olculur', () => {
  it('canli vaka: [approve, LCX swap] -> EntryPoint ten executeBatch tahmini - 21.000', async () => {
    const p = fakeProvider({ byTarget: { [USD1.toLowerCase()]: 46000n, [ROUTER.toLowerCase()]: reverted() } })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, SWAP], entryPoint: EP, delegate: DELEGATE })
    expect(g).toBe(395583n - 21000n)
    // TEK tahmin: EntryPoint -> hesap, veri = gonderilecek executeBatch'in AYNISI
    expect(p.calls).toEqual([{ from: EP, to: FROM, data: buildBatchCallData([APPROVE, SWAP]) }])
  })

  it('buildAtsGasParams uzerinden: callGasLimit gercek ihtiyacin (395.583) ustunde; eski yol 319.224 veriyordu', async () => {
    const p = fakeProvider({ byTarget: { [USD1.toLowerCase()]: 46000n, [ROUTER.toLowerCase()]: reverted() } })
    const { gas } = await buildAtsGasParams({
      provider: p, from: FROM, calls: [APPROVE, SWAP], crosschain: false, entryPoint: EP, delegate: DELEGATE,
    })
    expect(gas.callGasLimit).toBeGreaterThan(395583n)
    // %25 marj yukari yuvarlanir (withMargin)
    expect(gas.callGasLimit).toBe(((395583n - 21000n) * 125n + 99n) / 100n)
  })

  it('delege adresi harf duyarsiz karsilastirilir', async () => {
    const p = fakeProvider({ code: DELEGATED_CODE.toUpperCase().replace('0XEF', '0xef') })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, OTHER], entryPoint: EP, delegate: DELEGATE.toLowerCase() })
    expect(g).toBe(395583n - 21000n)
  })
})

describe('estimateBatchCallGas: eski cagri-cagri yola dusulen durumlar', () => {
  const targets = { [USD1.toLowerCase()]: 46000n, [OTHER.to.toLowerCase()]: 60000n }
  const oldSum = perCall(46000n) + perCall(60000n)

  for (const [name, opts] of [
    ['hesap bagli degil (kod yok: o agdaki ilk op)', { code: '0x' }],
    ['baska bir delegeye bagli', { code: '0xef0100' + '12'.repeat(20) }],
    ['kod okunamadi', { codeThrows: true }],
    ['batch tahmini revert etti', { batch: reverted() }],
  ]) {
    it(name, async () => {
      const p = fakeProvider({ ...opts, byTarget: targets })
      const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, OTHER], entryPoint: EP, delegate: DELEGATE })
      expect(g).toBe(oldSum)
    })
  }

  it('hesap bagli degilse EntryPoint ten tahmin HIC istenmez (kodsuz EOA ya cagri ucuz gorunur, yaniltir)', async () => {
    const p = fakeProvider({ code: '0x', byTarget: targets })
    await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, OTHER], entryPoint: EP, delegate: DELEGATE })
    expect(p.calls.some((tx) => tx.from && tx.from.toLowerCase() === EP.toLowerCase())).toBe(false)
  })

  it('tek cagrili op batch yoluna girmez (execute ile sarilir, bagimlilik yok)', async () => {
    const p = fakeProvider({ byTarget: targets })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [OTHER], entryPoint: EP, delegate: DELEGATE })
    expect(g).toBe(perCall(60000n))
    expect(p.getCode).not.toHaveBeenCalled()
  })

  it('entryPoint / delegate verilmezse bugunku davranis birebir (kod okunmaz)', async () => {
    const p = fakeProvider({ byTarget: targets })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, OTHER] })
    expect(g).toBe(oldSum)
    expect(p.getCode).not.toHaveBeenCalled()
  })
})

describe('tahmin edilemeyen LCX router cagrisi', () => {
  it('LCX_SWAP_GAS_FALLBACK 1.000.000', () => {
    expect(LCX_SWAP_GAS_FALLBACK).toBe(1000000n)
  })

  it('bagli olmayan hesapta [approve, LCX swap]: swap 200.000 degil 1.000.000 yedek alir', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [USD1.toLowerCase()]: 46000n, [ROUTER.toLowerCase()]: reverted() } })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, SWAP], entryPoint: EP, delegate: DELEGATE })
    expect(g).toBe(perCall(46000n) + LCX_SWAP_GAS_FALLBACK)
  })

  it('her iki LCX router adresi (harf duyarsiz) taninir', async () => {
    for (const router of new Set(Object.values(LCX_ROUTERS))) {
      const call = { to: router.toLowerCase(), value: 0n, data: '0xfc54261d' }
      const p = fakeProvider({ code: '0x', byTarget: { [router.toLowerCase()]: reverted() } })
      expect(await estimateBatchCallGas({ provider: p, from: FROM, calls: [call] }), router).toBe(LCX_SWAP_GAS_FALLBACK)
    }
  })

  it('LCX disi tahmin edilemeyen cagri bugunku 200.000 yedegi korur', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [OTHER.to.toLowerCase()]: reverted() } })
    expect(await estimateBatchCallGas({ provider: p, from: FROM, calls: [OTHER] })).toBe(200000n)
  })

  it('tahmin edilebilen LCX cagrisi yedege dusmez (native girdili takas)', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [ROUTER.toLowerCase()]: 600000n } })
    const call = { ...SWAP, value: 1000n }
    expect(await estimateBatchCallGas({ provider: p, from: FROM, calls: [call] })).toBe(perCall(600000n))
  })
})

// Inceleme bulgusu (2026-11-20): getCode ile estimateGas AYRI isteklerdir; yuk dengeleyicili bir RPC'de ilk op
// delegasyonu yazdiktan hemen sonra getCode guncel dugume, estimateGas geride kalan dugume gidebilir. Orada hesap
// kodsuzdur: calldata'li cagri hicbir sey calistirmadan basarili olur ve tahmin 21.000 + calldata maliyeti kadar
// cikar. Bu yuzden batch tahmini, kodsuz bir EOA'nin verebilecegi en yuksek degerin (21.000 + EIP-7623 tabani
// 10/jeton) ustunde ve cagri basina en az 2.600 (soguk hesap erisimi) fazla olmali; degilse reddedilir.
describe('batch tahmini makul alt sinir (gecikmeli dugum)', () => {
  const calls = [APPROVE, OTHER]
  const bytes = ethers.getBytes(buildBatchCallData(calls))
  const tokens = BigInt(bytes.filter((b) => b === 0).length + 4 * bytes.filter((b) => b !== 0).length)
  const ceilingNoCode = 21000n + 10n * tokens
  const threshold = ceilingNoCode + 2n * 2600n
  const targets = { [USD1.toLowerCase()]: 46000n, [OTHER.to.toLowerCase()]: 60000n }
  const oldSum = perCall(46000n) + perCall(60000n)

  for (const [name, batch] of [
    ['kodsuz EOA, EIP-7623 tabani (21.000 + 10/jeton)', ceilingNoCode],
    ['kodsuz EOA, standart calldata (21.000 + 4/jeton)', 21000n + 4n * tokens],
    ['esigin hemen alti', threshold - 1n],
  ]) {
    it(`${name}: reddedilir, eski cagri-cagri toplam`, async () => {
      const p = fakeProvider({ batch, byTarget: targets })
      const g = await estimateBatchCallGas({ provider: p, from: FROM, calls, entryPoint: EP, delegate: DELEGATE })
      expect(g).toBe(oldSum)
    })
  }

  // Ikinci inceleme: dugumlerin ikili aramasi tahmini ~%1-1,5 yukari tasir; 12 KB calldata'da kodsuz tahmin
  // 512.554, sabit payli esik 512.560 idi. Pay en az tavanin %2'si.
  it('buyuk calldata: kodsuz tahmin tavanin %1,5 ustunde olsa da reddedilir', async () => {
    const big = [APPROVE, { ...SWAP, data: '0xfc54261d' + '11'.repeat(12000) }]
    const b = ethers.getBytes(buildBatchCallData(big))
    const t = BigInt(b.filter((x) => x === 0).length + 4 * b.filter((x) => x !== 0).length)
    const ceiling = 21000n + 10n * t
    const p = fakeProvider({ batch: (ceiling * 1015n) / 1000n, byTarget: { [USD1.toLowerCase()]: 46000n, [ROUTER.toLowerCase()]: reverted() } })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: big, entryPoint: EP, delegate: DELEGATE })
    expect(g).toBe(perCall(46000n) + LCX_SWAP_GAS_FALLBACK)
  })

  it('esigin ustundeki kucuk ama gercek batch kabul edilir', async () => {
    const p = fakeProvider({ batch: threshold, byTarget: targets })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls, entryPoint: EP, delegate: DELEGATE })
    expect(g).toBe(threshold - 21000n)
  })
})

// Inceleme bulgusu: ayni hata sinifi LCX disinda da var. Cok cagrili op'ta ilk cagridan SONRA gelen bir cagri
// tahmin edilemiyorsa sebep buyuk olasilikla onceki cagriya (approve) bagimliliktir; 200.000 yedek kopru / baska
// takas yolu icin de yetmeyebilir. Gonderim ve teklif yollari DEPENDENT_CALL_GAS_FALLBACK verir; vermeyen cagiran
// (ATS satisi: sponsorun gaz tavani var) bugunku 200.000'de kalir.
describe('bagimli cagri yedegi (dependentFallback)', () => {
  it('DEPENDENT_CALL_GAS_FALLBACK 1.000.000', () => {
    expect(DEPENDENT_CALL_GAS_FALLBACK).toBe(1000000n)
  })

  it('bagli olmayan hesap, [approve, X] ve X tahmin edilemiyor: X 1.000.000 alir', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [USD1.toLowerCase()]: 46000n, [OTHER.to.toLowerCase()]: reverted() } })
    const g = await estimateBatchCallGas({
      provider: p, from: FROM, calls: [APPROVE, OTHER], entryPoint: EP, delegate: DELEGATE,
      dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
    })
    expect(g).toBe(perCall(46000n) + DEPENDENT_CALL_GAS_FALLBACK)
  })

  it('verilmezse bugunku 200.000 (ATS satisi degismez)', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [USD1.toLowerCase()]: 46000n, [OTHER.to.toLowerCase()]: reverted() } })
    const g = await estimateBatchCallGas({ provider: p, from: FROM, calls: [APPROVE, OTHER] })
    expect(g).toBe(perCall(46000n) + 200000n)
  })

  it('ilk cagri bagimli degildir: tahmin edilemezse 200.000 kalir', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [OTHER.to.toLowerCase()]: reverted(), [USD1.toLowerCase()]: 46000n } })
    const g = await estimateBatchCallGas({
      provider: p, from: FROM, calls: [OTHER, APPROVE], dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
    })
    expect(g).toBe(200000n + perCall(46000n))
  })

  it('buildAtsGasParams dependentFallback i gecirir', async () => {
    const p = fakeProvider({ code: '0x', byTarget: { [USD1.toLowerCase()]: 46000n, [OTHER.to.toLowerCase()]: reverted() } })
    const { gas } = await buildAtsGasParams({
      provider: p, from: FROM, calls: [APPROVE, OTHER], crosschain: true,
      entryPoint: EP, delegate: DELEGATE, dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
    })
    expect(gas.callGasLimit).toBe(((perCall(46000n) + DEPENDENT_CALL_GAS_FALLBACK) * 125n + 99n) / 100n)
  })
})

// ============================================================================================================
// T7 -- swap cagrisindaki `lcxGas` tanimlayicisi (spec 4.3.3) ve K25 islem siniri kapisi (spec 4.3.5).
//
// TANIMLAYICI ALGISI (estimateBatchCallGas ve assertLcxOpWithinTxCap AYNI kurali kullanir): YALNIZ listedeki SON cagrinin
// `lcxGas`'i, KENDI anahtarlarindan `standIn` (onizleme) ya da `fallback` (gonderim) tasiyorsa tanimlayicidir; cagrinin
// adresine bakilmaz. `{}`, `{ hint }`, `null` ve listedeki baska bir cagrinin `lcxGas`'i tanimlayici SAYILMAZ: o batch'ler
// eski yoldan BAYT BAYT ayni gider (ayni tahmin istekleri, ayni sonuc).
//
// Zincire bagli SAYILAR `KAPI_SONUCU`ndan ya da lcxGasCap() / lcxMaxTotalGas() / lcxSendFallback()'ten turetilir; bu dosyada
// yalniz asagidaki PIN blogu (grid kontrol sayilari ve izgara zincirleri) tabloya baglidir.
// ============================================================================================================
const swapWith = (lcxGas, over = {}) => ({ ...SWAP, ...over, lcxGas })

// Bu bloktaki testler tahmin basarisizligi yolunu (console.warn) bilerek calistirir; cikti temiz kalsin.
function sessizUyari() {
  let spy
  beforeEach(() => { spy = vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  afterEach(() => { spy.mockRestore() })
}

const routerHedefi = ROUTER.toLowerCase()
const usd1Hedefi = USD1.toLowerCase()
const isEntryPointTahmini = (tx) => !!tx.from && tx.from.toLowerCase() === EP.toLowerCase()
const bes = (gas) => gas.callGasLimit + gas.verificationGasLimit + gas.preVerificationGas
  + gas.paymasterVerificationGasLimit + gas.paymasterPostOpGasLimit
const estimate = (p, calls, extra = {}) => estimateBatchCallGas({ provider: p, from: FROM, calls, entryPoint: EP, delegate: DELEGATE, ...extra })

// lcxGasCap'in her FARKLI degeri icin bir ag (T6 gas.test.js ile ayni turetme): bugun [1, 100, 137].
const LCX_AGLARI = Object.keys(LCX_ROUTERS).map(Number)
const IZGARA_AGLARI = (() => {
  const gorulen = new Set()
  const out = []
  for (const c of LCX_AGLARI) {
    const cap = lcxGasCap(c)
    if (!gorulen.has(cap)) { gorulen.add(cap); out.push(c) }
  }
  return out
})()
// ---- TABLOYA BAGLI SAYILAR (tek duzenleme noktasi: KAPI_SONUCU + bu blok) ----
const PIN = {
  izgaraAglari: [1, 100, 137],
  p1Kontrol: 18_870, // OZELLIK P1: 3.145 (ag, P, F) x 6 whole degeri
  p2Kontrol: 3_145, // OZELLIK P2: (ag, P, F)
  gridKontrol: 80, // K25 izgarasi: 8 ag x 10 senaryo
  gridIstisna: [{ zincir: 56, senaryo: 6, fazla: 49_999n }],
  onayKontrol: 72, // K25 onay durumlari izgarasi (K34.4): 8 ag x 3 onay sekli x 3 senaryo
}

describe('estimateBatchCallGas: onizleme tanimlayicisi (lcxGas.standIn)', () => {
  sessizUyari()
  const yalnizApprove = () => ({ [usd1Hedefi]: 46000n })

  it('bagli hesap [approve, swap]: tum-batch tahmini ATLANIR, router OLCULMEZ, toplam = approve + standIn', async () => {
    const p = fakeProvider({ byTarget: yalnizApprove() })
    const g = await estimate(p, [APPROVE, swapWith({ standIn: 1_000_000n })])
    expect(g).toBe(1_040_000n) // perCall(46000n) = 40_000n
    expect(g).toBe(perCall(46000n) + 1_000_000n)
    expect(p.calls.some(isEntryPointTahmini)).toBe(false)
    expect(p.getCode).not.toHaveBeenCalled()
    expect(p.calls.map((tx) => String(tx.to).toLowerCase())).toEqual([usd1Hedefi]) // yer tutucu router cagrisi tahmin EDILMEDI
  })

  it('bagli olmayan hesapta da ayni: yer tutucu (data 0x) hicbir kosulda olculmez', async () => {
    const p = fakeProvider({ code: '0x', byTarget: yalnizApprove() })
    expect(await estimate(p, [APPROVE, swapWith({ standIn: 1_000_000n })])).toBe(1_040_000n)
    expect(p.calls.map((tx) => String(tx.to).toLowerCase())).toEqual([usd1Hedefi])
  })

  it('tek native cagri: standIn aynen donur ve HICBIR tahmin istenmez', async () => {
    const p = fakeProvider()
    expect(await estimate(p, [swapWith({ standIn: 4_800_000n }, { value: 1000n })])).toBe(4_800_000n)
    expect(p.calls).toEqual([])
  })

  it('learnedTotal toplamdan buyukse taban olur; kucukse ya da bigint degilse degismez', async () => {
    const p = () => fakeProvider({ byTarget: yalnizApprove() })
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 1_000_000n, learnedTotal: 2_500_000n })])).toBe(2_500_000n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 1_000_000n, learnedTotal: 100n })])).toBe(1_040_000n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 1_000_000n, learnedTotal: 1_040_000n })])).toBe(1_040_000n)
    for (const bozuk of [2_500_000, '2500000', null, undefined, -1n, 0n]) {
      expect(await estimate(p(), [APPROVE, swapWith({ standIn: 1_000_000n, learnedTotal: bozuk })]), String(bozuk)).toBe(1_040_000n)
    }
  })

  it('gecersiz standIn (bigint degil, LCX_SWAP_GAS_FALLBACK altinda ya da LCX_GAS_STANDIN_MAX ustu) yer tutucuyu OLCMEDEN 1.000.000 sayilir', async () => {
    for (const bozuk of [0n, -5n, 25_000_000n, 12, '5', null, undefined, 1n, 999_999n]) {
      const p = fakeProvider({ byTarget: yalnizApprove() })
      const g = await estimate(p, [APPROVE, swapWith({ standIn: bozuk })])
      expect(g, String(bozuk)).toBe(perCall(46000n) + 1_000_000n)
      expect(p.calls.map((tx) => String(tx.to).toLowerCase()), String(bozuk)).toEqual([usd1Hedefi])
    }
  })

  it('standIn siniri: LCX_SWAP_GAS_FALLBACK .. LCX_GAS_STANDIN_MAX gecerli; LCX_SWAP_GAS_FALLBACK - 1n ve LCX_GAS_STANDIN_MAX + 1n gecersiz (1.000.000 sayilir)', async () => {
    const p = () => fakeProvider({ byTarget: yalnizApprove() })
    expect(await estimate(p(), [swapWith({ standIn: LCX_GAS_STANDIN_MAX })])).toBe(LCX_GAS_STANDIN_MAX)
    expect(await estimate(p(), [swapWith({ standIn: LCX_SWAP_GAS_FALLBACK + 1n })])).toBe(1_000_001n)
    expect(await estimate(p(), [swapWith({ standIn: LCX_SWAP_GAS_FALLBACK })])).toBe(1_000_000n)
    expect(await estimate(p(), [swapWith({ standIn: LCX_SWAP_GAS_FALLBACK - 1n })])).toBe(1_000_000n) // gecersiz: 0n ve 25_000_000n ile AYNI sonuc
    expect(await estimate(p(), [swapWith({ standIn: 1n })])).toBe(1_000_000n)
    expect(await estimate(p(), [swapWith({ standIn: LCX_GAS_STANDIN_MAX + 1n })])).toBe(1_000_000n)
    // [approve, swap]: ayni sinirlar (approve payi 40_000n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 999_999n })])).toBe(1_040_000n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 1_000_001n })])).toBe(1_040_001n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: LCX_GAS_STANDIN_MAX })])).toBe(24_040_000n)
    expect(await estimate(p(), [APPROVE, swapWith({ standIn: 4_800_000n })])).toBe(4_840_000n)
    // buildAtsGasParams (:363 testinin kalibi): gecersiz standIn 1_000_000n sayilir, callGasLimit 1_040_000n x 1,25
    const { gas } = await buildAtsGasParams({
      provider: p(), from: FROM, calls: [APPROVE, swapWith({ standIn: 999_999n })], crosschain: true, entryPoint: EP, delegate: DELEGATE,
    })
    expect(gas.callGasLimit).toBe(1_300_000n)
  })

  it('learnedTotal LCX_GAS_STANDIN_MAX i asarsa YOK SAYILIR; sinirda ve altinda taban olur (K34.6)', async () => {
    const t = (learnedTotal) => estimate(fakeProvider({ byTarget: yalnizApprove() }), [APPROVE, swapWith({ standIn: 1_000_000n, learnedTotal })])
    expect(await t(LCX_GAS_STANDIN_MAX)).toBe(LCX_GAS_STANDIN_MAX)
    expect(await t(LCX_GAS_STANDIN_MAX - 1n)).toBe(23_999_999n)
    expect(await t(LCX_GAS_STANDIN_MAX + 1n)).toBe(1_040_000n)
    expect(await t(10n ** 30n)).toBe(1_040_000n)
  })

  // Onizleme gonderimden kucuk kalmamali: ikinci bir onayin tahmini basarisiz olursa gonderim yolu ona
  // dependentFallback verir; onizleme de AYNI yedegi (fallbackFor) kullanir.
  it('onaylarin yedegi gonderimle AYNI: ilk cagri 200.000, sonrakiler dependentFallback', async () => {
    const OTHER_APPROVE = { ...APPROVE, to: OTHER.to }
    const hedefler = { [usd1Hedefi]: 46000n, [OTHER.to.toLowerCase()]: reverted() }
    const standIn = 1_000_000n
    const onizleme = await estimate(fakeProvider({ code: '0x', byTarget: hedefler }), [APPROVE, OTHER_APPROVE, swapWith({ standIn })], { dependentFallback: DEPENDENT_CALL_GAS_FALLBACK })
    expect(onizleme).toBe(perCall(46000n) + DEPENDENT_CALL_GAS_FALLBACK + standIn)
    const varsayilan = await estimate(fakeProvider({ code: '0x', byTarget: hedefler }), [APPROVE, OTHER_APPROVE, swapWith({ standIn })])
    expect(varsayilan).toBe(perCall(46000n) + 200_000n + standIn)
    const ilkBasarisiz = await estimate(fakeProvider({ code: '0x', byTarget: { [usd1Hedefi]: reverted() } }), [APPROVE, swapWith({ standIn })])
    expect(ilkBasarisiz).toBe(200_000n + standIn)
    // gonderim: ayni onay yedekleri, swap payi yedek
    const gonderim = await estimate(
      fakeProvider({ code: '0x', byTarget: { ...hedefler, [routerHedefi]: reverted() } }),
      [APPROVE, OTHER_APPROVE, swapWith({ fallback: standIn, maxTotal: KAPI_SONUCU.maxTotal24m })],
      { dependentFallback: DEPENDENT_CALL_GAS_FALLBACK },
    )
    expect(onizleme).toBeGreaterThanOrEqual(gonderim)
    expect(onizleme).toBe(gonderim)
  })

  it('buildAtsGasParams onizleme: [approve, standIn 1.000.000] icin callGasLimit 1_300_000n', async () => {
    const p = fakeProvider({ byTarget: yalnizApprove() })
    const { gas } = await buildAtsGasParams({
      provider: p, from: FROM, calls: [APPROVE, swapWith({ standIn: 1_000_000n })], crosschain: true, entryPoint: EP, delegate: DELEGATE,
    })
    expect(gas.callGasLimit).toBe(1_300_000n) // 1_040_000n x 1,25
  })

  it('callData bayt kimligi: lcxGas tasiyan cagri ile tasimayan AYNI baytlari verir (kodlayicilar yalniz to/value/data okur)', () => {
    expect(buildBatchCallData([APPROVE, swapWith({ standIn: 1_000_000n })])).toBe(buildBatchCallData([APPROVE, SWAP]))
    expect(buildBatchCallData([APPROVE, swapWith({ fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m, maker: true })])).toBe(buildBatchCallData([APPROVE, SWAP]))
    expect(buildOpCallData({ calls: [swapWith({ standIn: 4_800_000n })] })).toBe(buildOpCallData({ calls: [SWAP] }))
    expect(buildOpCallData({ calls: [APPROVE, swapWith({ fallback: 2_000_000n, maxTotal: 1n })] })).toBe(buildOpCallData({ calls: [APPROVE, SWAP] }))
  })
})

describe('estimateBatchCallGas: tanimlayicisiz swap cagrisi eski yoldan BAYT BAYT ayni gider', () => {
  sessizUyari()
  const tanimlayicisizlar = [undefined, null, {}, { hint: 1n }, { maker: true }, { maxTotal: 1n }, { learnedTotal: 5n }]
  const yollar = [
    ['bagli hesap, tum-batch', { byTarget: { [usd1Hedefi]: 46000n, [routerHedefi]: reverted() } }],
    ['bagli degil, cagri cagri, router revert', { code: '0x', byTarget: { [usd1Hedefi]: 46000n, [routerHedefi]: reverted() } }],
    ['bagli degil, cagri cagri, router olculur', { code: '0x', byTarget: { [usd1Hedefi]: 46000n, [routerHedefi]: 600_000n } }],
  ]
  for (const [ad, secenekler] of yollar) {
    it(`${ad}: sonuc ve provider istekleri lcxGas'siz ile ayni`, async () => {
      const taban = fakeProvider(secenekler)
      const beklenen = await estimate(taban, [APPROVE, SWAP])
      for (const lcxGas of tanimlayicisizlar) {
        const p = fakeProvider(secenekler)
        expect(await estimate(p, [APPROVE, swapWith(lcxGas)]), JSON.stringify(lcxGas, (k, v) => (typeof v === 'bigint' ? `${v}n` : v))).toBe(beklenen)
        expect(p.calls).toEqual(taban.calls)
      }
    })
  }

  it('tek native cagri: { hint } tek basina ipucu yukseltmesi DEGILDIR (tanimlayici sayilmaz)', async () => {
    const p = () => fakeProvider({ byTarget: { [routerHedefi]: 600_000n } })
    const beklenen = await estimate(p(), [{ ...SWAP, value: 1000n }])
    expect(beklenen).toBe(perCall(600_000n))
    expect(await estimate(p(), [swapWith({ hint: 1_800_000n }, { value: 1000n })])).toBe(beklenen)
  })

  it('tanimlayici SON olmayan cagrida: yok sayilir, sonuc ayni cagrilarin lcxGas\'siz sonucuna esit', async () => {
    const hedefler = { [routerHedefi]: reverted(), [OTHER.to.toLowerCase()]: 60_000n }
    const taban = fakeProvider({ code: '0x', byTarget: hedefler })
    const beklenen = await estimate(taban, [SWAP, OTHER])
    for (const lcxGas of [
      { fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m },
      { fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m, maker: true },
      { standIn: 4_800_000n },
    ]) {
      const p = fakeProvider({ code: '0x', byTarget: hedefler })
      expect(await estimate(p, [swapWith(lcxGas), OTHER])).toBe(beklenen)
      expect(p.calls).toEqual(taban.calls)
    }
  })
})

describe('estimateBatchCallGas: gonderim tanimlayicisi (lcxGas.fallback)', () => {
  sessizUyari()
  const MX = KAPI_SONUCU.maxTotal24m
  const split = (over = {}) => swapWith({ fallback: 2_000_000n, maxTotal: MX, ...over })
  const baglanmamis = (byTarget) => fakeProvider({ code: '0x', byTarget })
  const approveVeRevert = () => ({ [usd1Hedefi]: 46000n, [routerHedefi]: reverted() })

  it('swapSplit, bagli degil, router tahmini revert: approve + yedek (2_000_000n); ikiye katlanmaz', async () => {
    expect(await estimate(baglanmamis(approveVeRevert()), [APPROVE, split()])).toBe(2_040_000n)
  })

  it('swapSplit, router tahmini basarili (600_000n): olculen figur AYNEN, yedege ya da maxTotal\'a yukselmez', async () => {
    const p = baglanmamis({ [usd1Hedefi]: 46000n, [routerHedefi]: 600_000n })
    expect(await estimate(p, [APPROVE, split()])).toBe(perCall(46000n) + perCall(600_000n))
  })

  it('swapSplit, bagli hesapta tum-batch: olculen figur (whole) aynen, yedegin altinda kalabilir (bilerek)', async () => {
    expect(await estimate(fakeProvider({ batch: 5_000_000n }), [APPROVE, split()])).toBe(4_979_000n)
    expect(await estimate(fakeProvider({ batch: 300_000n }), [APPROVE, split()])).toBe(279_000n)
  })

  // OLCULEN figur hicbir zaman sikistirilmaz: CAGRI CAGRI yolda da (hesap bagli degil ya da tek native cagri) router'in OLCULEN
  // figuru maxTotal'in USTUNDEYSE aynen kalir. Kirpmak op'u olculen ihtiyacin altinda butcelerdi ve takas ucret alindiktan sonra
  // gazsiz kalirdi; dogru sonuc, figurun aynen donmesi ve executeAtsTransfer'deki K25 kapisinin ucretten ONCE reddetmesidir
  // (send.test.js, 'K25 islem siniri kapisi'). Ham tahmin 14_000_000n -> yerel 13_994_000n; maxTotal 16,48 M sinifinda 12_381_772n.
  it('cagri cagri yolda OLCULEN router figuru maxTotal ustundeyse sikistirilmaz (swapSplit ve maker, ipucu dahil)', async () => {
    const mx = KAPI_SONUCU.maxTotal16m
    const ham = 14_000_000n
    expect(perCall(ham) > mx).toBe(true) // olculen yerel figur maxTotal'i asiyor
    const tek = () => fakeProvider({ byTarget: { [routerHedefi]: ham } })
    const iki = () => baglanmamis({ [usd1Hedefi]: 46000n, [routerHedefi]: ham })
    // tek native cagri: ipucu yok ve ipucu LCX_HINT_MAX
    expect(await estimate(tek(), [swapWith({ fallback: 2_000_000n, maxTotal: mx }, { value: 1000n })])).toBe(perCall(ham))
    expect(await estimate(tek(), [swapWith({ fallback: 2_000_000n, maxTotal: mx, hint: LCX_HINT_MAX }, { value: 1000n })])).toBe(perCall(ham))
    // hesap bagli degil, [approve, swapSplit]
    expect(await estimate(iki(), [APPROVE, swapWith({ fallback: 2_000_000n, maxTotal: mx })])).toBe(perCall(46000n) + perCall(ham))
    // ayni liste, makerSwap tanimlayicisiyla
    expect(await estimate(iki(), [APPROVE, swapWith({ fallback: 3_000_000n, maxTotal: mx, maker: true })])).toBe(perCall(46000n) + perCall(ham))
    // tek cagrilik maker listesi: butce maxTotal'a sikistirilmaz (13_994_000n; mx 12_381_772n)
    expect(await estimate(tek(), [swapWith({ fallback: 3_000_000n, maxTotal: mx, maker: true }, { value: 1000n })])).toBe(perCall(ham))
  })

  describe('ipucu (hint): yalniz YUKSELTIR, 2 x yerel ve maxTotal ile sinirli', () => {
    const HINT = 1_800_000n
    // `lcxSendGas` T12'nin tek girisidir: tanimlayici ONDAN gelir (ipucu tasiyan swapSplit, 1 sicrama, 24 M sinifi).
    const ipucu = (hint) => lcxSendGas({ fn: 'swapSplit', poolHops: 1, hint, chainId: KAPI_SONUCU.chain.c24m }).lcxGas
    const native = (lcxGas) => swapWith(lcxGas, { value: 1000n })

    it('lcxSendGas tanimlayicisi elle yazilan ile ayni', () => {
      expect(ipucu(HINT)).toEqual({ fallback: 1_000_000n, maxTotal: MX, hint: HINT })
    })

    it('est 600_000n, hint 1_800_000n -> 1_188_000n (2 x yerel sinirinda durur)', async () => {
      const p = fakeProvider({ byTarget: { [routerHedefi]: 600_000n } })
      expect(await estimate(p, [native(ipucu(HINT))])).toBe(1_188_000n)
      expect(1_188_000n).toBe(2n * perCall(600_000n))
    })

    it('hint 100_000n (yerelin altinda) degistirmez: 594_000n', async () => {
      const p = fakeProvider({ byTarget: { [routerHedefi]: 600_000n } })
      expect(await estimate(p, [native(ipucu(100_000n))])).toBe(594_000n)
    })

    it('basarisiz tahmin + hint 1_800_000n -> 1_434_000n = max(yedek, min(ipucu, 2 x yedek, maxTotal)); yedek 2_000_000n olsaydi 2_000_000n', async () => {
      const p = () => fakeProvider({ byTarget: { [routerHedefi]: reverted() } })
      expect(await estimate(p(), [native(ipucu(HINT))])).toBe(1_434_000n)
      expect(await estimate(p(), [native({ fallback: 2_000_000n, maxTotal: MX, hint: HINT })])).toBe(2_000_000n)
    })

    it('ipucu maxTotal\'i asamaz (uc yonlu min): kucuk maxTotal ipucu yukseltmesini kirpar', async () => {
      const p = fakeProvider({ byTarget: { [routerHedefi]: 8_000_000n } })
      const g = await estimate(p, [native({ fallback: 1_000_000n, maxTotal: 9_000_000n, hint: 30_000_000n })])
      expect(g).toBe(9_000_000n) // min(23_994_000, 2 x 7_994_000, 9_000_000)
    })

    it('iki cagrili listede ipucu yok sayilir', async () => {
      const p = baglanmamis({ [usd1Hedefi]: 46000n, [routerHedefi]: 600_000n })
      expect(await estimate(p, [APPROVE, swapWith({ fallback: 1_000_000n, maxTotal: MX, hint: HINT })])).toBe(perCall(46000n) + perCall(600_000n))
    })
  })

  describe('makerSwap: max(olculen, min(max(2 x olculen, yedek), maxTotal)); olculen figur hic sikistirilmaz', () => {
    const fb = lcxSendFallback('makerSwap', 30, 28) // 17_900_000n
    const maker = (over = {}) => swapWith({ fallback: fb, maxTotal: MX, maker: true, ...over })

    it('kayitli (30, 28): yedek 17_900_000n', () => {
      expect(fb).toBe(17_900_000n)
    })

    it('bagli hesap, whole = 15_200_000n: 2 x whole maxTotal\'da durur -> maxTotal (eski kural 30_400_000n)', async () => {
      const p = fakeProvider({ batch: 15_200_000n + 21_000n })
      expect(await estimate(p, [APPROVE, maker()])).toBe(MX)
      expect(2n * 15_200_000n > MX).toBe(true) // 2 x whole maxTotal'i asar: sinir devrede
    })

    it('bagli hesap, whole 20_000_000n (maxTotal ustu, OLCULEN): sikistirilmaz, 20_000_000n', async () => {
      expect(await estimate(fakeProvider({ batch: 20_000_000n + 21_000n }), [APPROVE, maker()])).toBe(20_000_000n)
    })

    it('bagli degil + router tahmini revert: approve + 17_900_000n (yedek ikiye katlanmaz)', async () => {
      expect(await estimate(baglanmamis(approveVeRevert()), [APPROVE, maker()])).toBe(perCall(46000n) + 17_900_000n)
    })

    it('bagli degil + router tahmini basarili 700 bin: yedege yukselir, maxTotal\'i asmaz', async () => {
      const p = baglanmamis({ [usd1Hedefi]: 46000n, [routerHedefi]: 721_000n })
      expect(await estimate(p, [APPROVE, maker()])).toBe(perCall(46000n) + fb)
    })

    it('gecersiz maxTotal (0n) + whole 15_200_000n: en dar kural, yedeginde durur -> 17_900_000n', async () => {
      const p = fakeProvider({ batch: 15_200_000n + 21_000n })
      expect(await estimate(p, [APPROVE, maker({ maxTotal: 0n })])).toBe(17_900_000n)
    })

    it('gecersiz fallback -> 1_000_000n tabani (bagli degil, router revert)', async () => {
      for (const bozuk of [0n, -5n, '2000000', null, undefined]) {
        const g = await estimate(baglanmamis(approveVeRevert()), [APPROVE, maker({ fallback: bozuk })])
        expect(g, String(bozuk)).toBe(perCall(46000n) + 1_000_000n)
      }
    })

    it('swapSplit tanimlayicisinda maker bayragi yoksa tum-batch figuru degistirilmez', async () => {
      expect(await estimate(fakeProvider({ batch: 15_200_000n + 21_000n }), [APPROVE, split({ fallback: fb })])).toBe(15_200_000n)
    })
  })

  // OZELLIK P1 (tum-batch yolu): gercek estimateBatchCallGas, bagli hesap. `whole` gercek fonksiyonun gecerli girdisi olmali:
  // 0 ve 100 bin makul alt siniri (est < ceilingNoCode + margin) gecmez ve cagri cagri yola duser: yalniz saf lcxMakerBudget
  // izgarasinda (gas.test.js) kullanilir.
  it('OZELLIK P1: sonuc >= yedek, >= whole, whole <= maxTotal iken <= maxTotal (18_870 kontrol, 0 ihlal)', async () => {
    const ihlaller = []
    let kontrol = 0
    for (const chainId of IZGARA_AGLARI) {
      const maxTotal = lcxMaxTotalGas(chainId)
      const wholes = [1_000_000n, 5_000_000n, 12_000_000n, 15_200_000n, maxTotal, maxTotal + 1_000_000n]
      const saglayicilar = wholes.map((w) => fakeProvider({ batch: w + 21_000n }))
      for (let P = 1; P <= 64; P++) {
        for (let F = 0; F <= 64; F++) {
          const yedek = lcxSendFallback('makerSwap', P, F)
          if (yedek > maxTotal) continue
          const calls = [APPROVE, swapWith({ fallback: yedek, maxTotal, maker: true })]
          for (let i = 0; i < wholes.length; i++) {
            const whole = wholes[i]
            const got = await estimate(saglayicilar[i], calls)
            kontrol++
            if (got < yedek || got < whole || (whole <= maxTotal && got > maxTotal)) ihlaller.push({ chainId, P, F, whole, got })
          }
        }
      }
    }
    expect(ihlaller).toEqual([])
    expect(kontrol).toBe(PIN.p1Kontrol)
  })

  // OZELLIK P2 (cagri cagri yolu): toplam swap payi + approve payidir; sinir SWAP PAYINA uygulanir. Approve gazi (<= ~100 bin)
  // 250 bin'lik sabit bosluga girer (spoke aglar; bkz. K25 izgarasi).
  it('OZELLIK P2: bagli degil, approve 46_000n, router revert: swap payi [yedek, maxTotal] icinde (3_145 kontrol, 0 ihlal)', async () => {
    const ihlaller = []
    let kontrol = 0
    for (const chainId of IZGARA_AGLARI) {
      const maxTotal = lcxMaxTotalGas(chainId)
      const p = baglanmamis(approveVeRevert())
      for (let P = 1; P <= 64; P++) {
        for (let F = 0; F <= 64; F++) {
          const yedek = lcxSendFallback('makerSwap', P, F)
          if (yedek > maxTotal) continue
          const sonuc = await estimate(p, [APPROVE, swapWith({ fallback: yedek, maxTotal, maker: true })])
          const swapPayi = sonuc - (46_000n - 21_000n + 15_000n)
          kontrol++
          if (swapPayi < yedek || swapPayi > maxTotal) ihlaller.push({ chainId, P, F, sonuc })
        }
      }
    }
    expect(ihlaller).toEqual([])
    expect(kontrol).toBe(PIN.p2Kontrol)
  })

  it('izgara zincirleri tablodan turetilir ve PIN ile ayni', () => {
    expect(IZGARA_AGLARI).toEqual(PIN.izgaraAglari)
    expect(LCX_AGLARI).toHaveLength(8)
  })

  // Onizleme gonderimden KUCUK olmamali (ucret ekranda gosterilenin altinda tahsil edilmesin ve kullaniciya gereksiz
  // "izin yenile" gostermesin): ayni sahte saglayici (bagli degil, approve 46_000n, router revert).
  it('onizleme >= gonderim: h = 1, 2, 3, 5, 11, 34 (swapSplit, 137)', async () => {
    for (const h of [1, 2, 3, 5, 11, 34]) {
      const standIn = lcxPreviewGas({ chainId: 137, tokenIn: USD1, hops: h, usdIn: 1_000_000, chains: [] })
      const { lcxGas, fallback } = lcxSendGas({ fn: 'swapSplit', poolHops: h, chainId: 137 }) // h <= 2: lcxGas null (1 M tabani)
      const onizleme = await estimate(baglanmamis(approveVeRevert()), [APPROVE, swapWith({ standIn })])
      const gonderim = await estimate(baglanmamis(approveVeRevert()), [APPROVE, swapWith(lcxGas)])
      expect(onizleme >= gonderim, `h=${h}`).toBe(true)
      expect(gonderim, `h=${h}`).toBe(perCall(46000n) + fallback)
    }
  })

  it('maker satiri: onizleme >= gonderim (42161, 34 sicrama; yedek P + F = 27 + 27)', async () => {
    const standIn = lcxPreviewGas({ chainId: 42161, tokenIn: USD1, hops: 34, usdIn: 1_000_000, chains: [42161] })
    const yedek = lcxSendFallback('makerSwap', 27, 27)
    expect(standIn >= yedek).toBe(true)
    const onizleme = await estimate(baglanmamis(approveVeRevert()), [APPROVE, swapWith({ standIn })])
    const gonderim = await estimate(
      baglanmamis(approveVeRevert()),
      [APPROVE, swapWith({ fallback: yedek, maxTotal: lcxMaxTotalGas(42161), maker: true })],
    )
    expect(onizleme >= gonderim).toBe(true)
    expect(gonderim).toBe(perCall(46000n) + yedek)
  })
})

// ---- K25: islem siniri kapisi, SAF kisim ----
describe('K25 kapisi: assertLcxOpWithinTxCap (saf)', () => {
  sessizUyari() // B10'un router tahmini revert eder: tahmin yolu console.warn basar
  // Alan adlari buildGasParams ciktisi gibi; degerler bigint. Sabit pay (%25 marjli DEFAULTS): dogrulama 375.000 + on dogrulama
  // 125.000 + paymaster dogrulama 250.000 = 750.000; BSC'de ayrica postOp 250.000 (cagri gazindan cikarilan toplam sabit 1.000.000).
  const gasOf = (toplam, postOp = 0n) => ({
    callGasLimit: toplam - 750_000n - postOp,
    verificationGasLimit: 375_000n,
    preVerificationGas: 125_000n,
    paymasterVerificationGasLimit: 250_000n,
    paymasterPostOpGasLimit: postOp,
  })
  const postOpOf = (chainId) => (chainId === 56 ? 250_000n : 0n)
  const gonderim = [APPROVE, swapWith({ fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m })]
  const firlat = (fn) => { try { fn() } catch (e) { return e } return undefined }
  const kapi = (gas, calls, chainId) => firlat(() => assertLcxOpWithinTxCap({ gas, calls, chainId }))
  const ret = { code: ATS_OP_ABOVE_TX_CAP, permanent: true }
  const adi = (lcxGas) => JSON.stringify(lcxGas, (k, v) => (typeof v === 'bigint' ? `${v}n` : v))

  it('hata kodu dis API: ATS_OP_ABOVE_TX_CAP', () => {
    expect(ATS_OP_ABOVE_TX_CAP).toBe('ATS_OP_ABOVE_TX_CAP')
  })

  for (const chainId of [1, 56, 100, 137, 42161]) {
    it(`zincir ${chainId}: toplam lcxGasCap FIRLATMAZ, lcxGasCap + 1n permanent + kodla FIRLATIR`, () => {
      const cap = lcxGasCap(chainId)
      expect(kapi(gasOf(cap, postOpOf(chainId)), gonderim, chainId)).toBeUndefined()
      expect(kapi(gasOf(cap - 1n, postOpOf(chainId)), gonderim, chainId)).toBeUndefined()
      const hata = kapi(gasOf(cap + 1n, postOpOf(chainId)), gonderim, chainId)
      expect(hata).toBeInstanceOf(Error)
      expect(hata).toMatchObject(ret)
    })
  }

  it('gercek buildAtsGasParams ile BSC\'de TAM cap + 1 ulasilir; bir eksigi cap - 1', async () => {
    const cap = lcxGasCap(56)
    const olc = async (callGas) => {
      const { gas } = await buildAtsGasParams({
        provider: fakeProvider({ batch: callGas + 21_000n }), from: FROM, calls: gonderim, crosschain: false, entryPoint: EP, delegate: DELEGATE,
      })
      return gas
    }
    const ust = await olc(KAPI_SONUCU.maxTotal16m + 1n)
    expect(bes(ust)).toBe(cap + 1n)
    expect(kapi(ust, gonderim, 56)).toMatchObject(ret)
    const alt = await olc(KAPI_SONUCU.maxTotal16m)
    expect(bes(alt)).toBe(cap - 1n)
    expect(kapi(alt, gonderim, 56)).toBeUndefined()
  })

  it('eksik paymasterPostOpGasLimit (ve eksik paymaster alanlari) 0 sayilir: cap gecer, cap + 1 durdurur', () => {
    const cap = lcxGasCap(42161)
    const eksik = (g) => { const { paymasterPostOpGasLimit, ...kalan } = g; return kalan }
    expect(kapi(eksik(gasOf(cap)), gonderim, 42161)).toBeUndefined()
    expect(kapi(eksik(gasOf(cap + 1n)), gonderim, 42161)).toMatchObject(ret)
    const paymasterSiz = { callGasLimit: cap, verificationGasLimit: 0n, preVerificationGas: 0n }
    expect(kapi(paymasterSiz, gonderim, 42161)).toBeUndefined()
    expect(kapi({ ...paymasterSiz, callGasLimit: cap + 1n }, gonderim, 42161)).toMatchObject(ret)
  })

  it('tanimlayici yok / {} / { hint } / onizleme { standIn }: devasa toplamda bile FIRLATMAZ (kapi LCX gonderim yoluna ozel)', () => {
    const dev = gasOf(lcxGasCap(42161) * 10n)
    for (const lcxGas of [undefined, null, {}, { hint: 1n }, { maker: true }, { maxTotal: 1n }, { standIn: 1_000_000n }]) {
      expect(kapi(dev, [APPROVE, swapWith(lcxGas)], 42161), adi(lcxGas)).toBeUndefined()
    }
    expect(kapi(dev, [APPROVE, SWAP], 42161)).toBeUndefined()
    expect(kapi(dev, [SWAP], 42161)).toBeUndefined()
  })

  it('fallback tasiyan tanimlayici SON olmayan cagrida: yok sayilir, FIRLATMAZ', () => {
    const dev = gasOf(lcxGasCap(42161) * 10n)
    expect(kapi(dev, [{ ...SWAP, lcxGas: { fallback: 1n } }, OTHER], 42161)).toBeUndefined()
  })

  it('tanimlayici algisi anahtar varligidir, gecerlilik degil: gecersiz fallback ve maker bayragi kapiyi acik tutar', () => {
    const cap = lcxGasCap(42161)
    for (const lcxGas of [{ fallback: 0n }, { fallback: null }, { fallback: undefined }, { fallback: 'x', maker: true }]) {
      expect(kapi(gasOf(cap + 1n), [APPROVE, swapWith(lcxGas)], 42161), adi(lcxGas)).toMatchObject(ret)
    }
  })

  // Ikisini birden tasiyan tanimlayici (standIn VE fallback): GONDERIM kazanir (K34.2). Tahmin gonderim sayar (router olculur: kapi
  // olculen figuru gorur), kapi da gonderim sayar (`fallback` anahtari); executeAtsTransfer standIn anahtarli her nesneyi zaten
  // reddeder (send.test.js). Uretici yok; oncelik burada sabitlenir (lcxDescriptorOf yorumu).
  it('standIn VE fallback birlikte: tahmin GONDERIM sayar (router olculur), kapi gonderim sayar (cap + 1n reddedilir)', async () => {
    const cap = lcxGasCap(42161)
    const ikisi = swapWith({ standIn: 1_000_000n, fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m })
    const hedefler = { [usd1Hedefi]: 46000n, [routerHedefi]: 600_000n }
    const p = fakeProvider({ code: '0x', byTarget: hedefler })
    expect(await estimate(p, [APPROVE, ikisi])).toBe(perCall(46000n) + perCall(600_000n)) // 634_000n; onizleme sayilsaydi 1_040_000n
    expect(p.calls.map((tx) => String(tx.to).toLowerCase())).toContain(routerHedefi)
    // anahtar VARLIGI sayilir: { standIn, fallback: undefined } da GONDERIM
    const q = fakeProvider({ code: '0x', byTarget: hedefler })
    expect(await estimate(q, [APPROVE, swapWith({ standIn: 1_000_000n, fallback: undefined })])).toBe(634_000n)
    expect(kapi(gasOf(cap), [APPROVE, ikisi], 42161)).toBeUndefined()
    expect(kapi(gasOf(cap + 1n), [APPROVE, ikisi], 42161)).toMatchObject(ret)
  })

  it('"toString" ve tabloda olmayan her zincir kimligi lcxGasCap ten EN DAR sinifi alir (KAPI_SONUCU.capGnosis); dize kimlik ("56") tabloyu okur', () => {
    expect(kapi(gasOf(KAPI_SONUCU.capGnosis), gonderim, 'toString')).toBeUndefined()
    expect(kapi(gasOf(KAPI_SONUCU.capGnosis + 1n), gonderim, 'toString')).toMatchObject(ret)
    expect(kapi(gasOf(LCX_GAS_STANDIN_MAX), gonderim, 'toString')).toMatchObject(ret) // eskiden 24 M varsayilani gecirirdi
    expect(kapi(gasOf(lcxGasCap(56) + 1n, 250_000n), gonderim, '56')).toMatchObject(ret)
  })

  it('kapi chainId yi Number() ile okur: yazim bicimleri ayni agdir (Base cap i); bozuk kimlik EN DAR sinifa duser (K34.3)', () => {
    const base = lcxGasCap(8453)
    for (const c of [8453, '8453', '0x2105', ' 8453', '8453 ', '8453.0', '08453', '8.453e3', 8453n]) {
      expect(kapi(gasOf(base), gonderim, c), String(c)).toBeUndefined()
      expect(kapi(gasOf(base + 1n), gonderim, c), String(c)).toMatchObject(ret)
    }
    for (const c of ['toString', '__proto__', undefined, null, 'abc', 999999, NaN]) {
      expect(kapi(gasOf(KAPI_SONUCU.capGnosis), gonderim, c), String(c)).toBeUndefined()
      expect(kapi(gasOf(KAPI_SONUCU.capGnosis + 1n), gonderim, c), String(c)).toMatchObject(ret)
    }
    expect(kapi(gasOf(24_000_000n), gonderim, '0xa4b1')).toBeUndefined()
    expect(kapi(gasOf(24_000_001n), gonderim, '0xa4b1')).toMatchObject(ret) // 42161'in onaltilik yazimi 24 M sinifinda kalir
  })

  it('miras alinan standIn / fallback anahtari tanimlayici SAYILMAZ (hasOwn): tahmin lcxGas siz sonuca esit, kapi susar', async () => {
    const hedefler = { [usd1Hedefi]: 46000n, [routerHedefi]: reverted() }
    const taban = fakeProvider({ code: '0x', byTarget: hedefler })
    const beklenen = await estimate(taban, [APPROVE, SWAP])
    expect(beklenen).toBe(1_040_000n) // router yedegi LCX_SWAP_GAS_FALLBACK
    for (const lcxGas of [Object.create({ fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m }), Object.create({ standIn: 4_800_000n })]) {
      const p = fakeProvider({ code: '0x', byTarget: hedefler })
      expect(await estimate(p, [APPROVE, swapWith(lcxGas)])).toBe(beklenen)
      expect(p.calls).toEqual(taban.calls)
    }
    expect(kapi(gasOf(lcxGasCap(42161) * 10n), [APPROVE, swapWith(Object.create({ fallback: 1n }))], 42161)).toBeUndefined()
  })

  it('hata mesaji ASCII ve toplam ile siniri yazar', () => {
    const cap = lcxGasCap(42161)
    const hata = kapi(gasOf(cap + 100n), gonderim, 42161)
    expect(hata.message).toMatch(/^[\x20-\x7e]+$/)
    expect(hata.message).toContain(String(cap + 100n))
    expect(hata.message).toContain(String(cap))
  })
})

describe('K34.2: assertNoLcxPreviewOnSend (saf): onizleme tanimlayicisi gonderim yoluna giremez', () => {
  const reddet = (calls) => { try { assertNoLcxPreviewOnSend({ calls }) } catch (e) { return e } return undefined }

  it('hata: kalici, ATS_PREVIEW_ON_SEND, yalniz bu iki alan, ASCII ve rakamsiz mesaj', () => {
    expect(ATS_PREVIEW_ON_SEND).toBe('ATS_PREVIEW_ON_SEND')
    const e = reddet([APPROVE, swapWith({ standIn: 1_000_000n })])
    expect(e).toBeInstanceOf(Error)
    expect(e).toMatchObject({ code: ATS_PREVIEW_ON_SEND, permanent: true })
    expect(Object.keys(e)).toEqual(['permanent', 'code'])
    expect(e.message).toMatch(/^[\x20-\x7e]+$/)
    expect(e.message).not.toMatch(/[0-9]/)
  })

  it('reddedilenler ve gecenler', () => {
    const ret = [
      [swapWith({ standIn: 1n })],
      [APPROVE, swapWith({ standIn: 1n, fallback: 2n })],
      [APPROVE, swapWith({ standIn: undefined })],
      [APPROVE, swapWith({ standIn: 0n })],
      [APPROVE, { ...swapWith({ standIn: 1_000_000n }), data: '0x' }],
      [undefined, null, APPROVE, swapWith({ standIn: 1_000_000n })],
      // ARKADA falsy girdi (K43): suzme kurali opCalls ile AYNI olmali; suzulmezse son girdi null olur ve tanimlayici gorulmez
      [APPROVE, swapWith({ standIn: 1_000_000n }), null],
      [APPROVE, swapWith({ standIn: 1_000_000n }), undefined, 0, ''],
    ]
    for (const calls of ret) expect(reddet(calls)).toMatchObject({ code: ATS_PREVIEW_ON_SEND, permanent: true })
    const gecer = [
      [APPROVE, swapWith({ fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m })],
      [APPROVE, swapWith({})],
      [APPROVE, swapWith({ hint: 1n })],
      [APPROVE, swapWith(null)],
      [APPROVE, SWAP],
      [swapWith({ standIn: 1_000_000n }), APPROVE], // SON olmayan cagri
      [APPROVE, swapWith(Object.create({ standIn: 1_000_000n }))],
      // KENDI fallback'i ve MIRAS standIn'i olan gonderim tanimlayicisi gecer (hasOwn: 'standIn' in lcx mutanti yalniz bu satirda kirilir)
      [APPROVE, swapWith(Object.assign(Object.create({ standIn: 1_000_000n }), { fallback: 2_000_000n, maxTotal: KAPI_SONUCU.maxTotal24m }))],
      [APPROVE, swapWith(['standIn'])],
      [],
      undefined,
    ]
    for (const calls of gecer) expect(reddet(calls)).toBeUndefined()
  })
})

// ---- K25: izgara ----
describe('K25 izgarasi: varsayimsal butceler kapidan gecer, bilinen istisna sabitlenir', () => {
  sessizUyari()

  // Gaz kurulumu + K25 kapisi TEK yerde: izgara, onay durumlari ve ilk-reddedilen taramasi AYNI yapilandirmayla surer (bir kopya
  // sessizce baska bir yapilandirmayi sinamasin). Sonuc { gas, red }: red kapi reddettiyse ATS_OP_ABOVE_TX_CAP hatasi (kodu burada
  // sinanir), gectiyse undefined. Saglayici cagirandan gelir: her cagri kendi taze saglayicisini verir.
  const kapiKarari = async ({ chainId, calls, provider }) => {
    const { gas } = await buildAtsGasParams({
      provider, from: FROM, calls, crosschain: Number(chainId) !== 56,
      entryPoint: EP, delegate: DELEGATE, dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
    })
    try {
      assertLcxOpWithinTxCap({ gas, calls, chainId })
      return { gas, red: undefined }
    } catch (e) {
      expect(e.code).toBe(ATS_OP_ABOVE_TX_CAP)
      return { gas, red: e }
    }
  }

  // 8 ag x 10 senaryo = 80 kontrol. Gercek buildAtsGasParams (gercek %25 marj ve sabit paylar) + gercek assertLcxOpWithinTxCap.
  // Beklenen sonuc PLAN/dogrula/k25/grid.mjs ile HESAPLANDI (tahmin degil): 80'in 79'u gecer; reddedilen TAM OLARAK bir kume:
  // BSC (56) x senaryo 6 (cagri cagri maker KISKAC + OLCULEN approve): callGasLimit 15_527_215n, toplam 16_527_215n = cap + 49_999n.
  // NEDEN: BSC'de sabit pay 1_000_000n = LCX_OP_FIXED_GAS (postOp var), approve payina BOSLUK YOK; capraz-zincir aglarda sabit pay
  // 750_000n oldugundan 250_000n toplam gaz (cagri gazi biriminde 200_000n) approve'a yeter (olculen approve 40_000n; tahmin
  // basarisizsa 200_000n yedek de tam sigar). Bu birlesim ERC-20'de BEKLENMEZ: approve gereken batch'te router cagrisi tek basina
  // tahmin edilemez (tahmin revert eder, butce yedege iner). K25: sabitler AYARLANMAZ, istisna sabitlenir ve bildirilir (K27/3).
  it('80 kontrolun 79\'u gecer; reddedilen yalniz BSC x senaryo 6 (fazla 49_999n)', async () => {
    const reddedilenler = []
    const kalanlar = [] // { zincir, senaryo, kalan }: cap - toplam
    let kontrol = 0
    for (const chainId of LCX_AGLARI) {
      const cap = lcxGasCap(chainId)
      const mx = lcxMaxTotalGas(chainId)
      let Pmax = 0
      while (lcxSendFallback('swapSplit', Pmax + 1) <= mx) Pmax++
      let PFmax = 0
      while (lcxSendFallback('makerSwap', PFmax + 1, 0) <= mx) PFmax++
      const bolunme = swapWith({ fallback: lcxSendFallback('swapSplit', Pmax), maxTotal: mx })
      const maker = (yedek) => swapWith({ fallback: yedek, maxTotal: mx, maker: true })
      const makerPFmax = maker(lcxSendFallback('makerSwap', PFmax, 0))
      const makerKiskac = maker(lcxSendFallback('makerSwap', 5, 0))

      const kos = async (senaryo, calls, provider) => {
        const { gas, red } = await kapiKarari({ chainId, calls, provider })
        kontrol++
        if (red) reddedilenler.push({ zincir: chainId, senaryo, fazla: bes(gas) - cap })
        else kalanlar.push({ zincir: chainId, senaryo, kalan: cap - bes(gas) })
      }
      // cagri cagri: hesap bagli degil, router tahmini revert; approve yok ya da bir approve (ham tahmin 46_000n = 40_000n)
      const bagsiz = (approveVar) => fakeProvider({ code: '0x', byTarget: { ...(approveVar ? { [usd1Hedefi]: 46000n } : {}), [routerHedefi]: reverted() } })
      await kos(1, [bolunme], bagsiz(false))
      await kos(2, [APPROVE, bolunme], bagsiz(true))
      await kos(3, [makerPFmax], bagsiz(false))
      await kos(4, [APPROVE, makerPFmax], bagsiz(true))
      // maker KISKAC: ham router tahmini mx / 2 + 30_000 + 6_000 (cagri gazi mx / 2 + 30_000); lcxMakerBudget swap payini mx'e kisar
      const kiskacHedefi = { [routerHedefi]: mx / 2n + 30_000n + 6_000n }
      await kos(5, [makerKiskac], fakeProvider({ code: '0x', byTarget: kiskacHedefi }))
      await kos(6, [APPROVE, makerKiskac], fakeProvider({ code: '0x', byTarget: { ...kiskacHedefi, [usd1Hedefi]: 46000n } }))
      // tum-batch (bagli hesap, approve'li): swapSplit W = mx; maker W = mx; maker W = mx / 2 + 30_000 (2 x kiskaci)
      await kos(7, [APPROVE, bolunme], fakeProvider({ batch: mx + 21_000n }))
      await kos(8, [APPROVE, makerPFmax], fakeProvider({ batch: mx + 21_000n }))
      await kos(9, [APPROVE, makerPFmax], fakeProvider({ batch: mx / 2n + 30_000n + 21_000n }))
      // tek native cagri, ipucu LCX_HINT_MAX, ham router tahmini 8_000_000n: ipucu yukseltmesi maxTotal'da durur
      await kos(10, [swapWith({ fallback: lcxSendFallback('swapSplit', Pmax), maxTotal: mx, hint: LCX_HINT_MAX }, { value: 1000n })], fakeProvider({ byTarget: { [routerHedefi]: 8_000_000n } }))
    }
    expect(kontrol).toBe(PIN.gridKontrol)
    expect(reddedilenler).toEqual(PIN.gridIstisna)
    // Tum-batch senaryolarinda (7-9) olculen figur approve'u zaten icerir ve kiskac maxTotal'da kalir: her agda cap'e en az 1 gaz kalir.
    const tumBatch = kalanlar.filter((x) => x.senaryo >= 7 && x.senaryo <= 9)
    expect(tumBatch).toHaveLength(LCX_AGLARI.length * 3)
    for (const k of tumBatch) expect(k.kalan >= 1n, `zincir ${k.zincir} senaryo ${k.senaryo}`).toBe(true)
    // BSC'de bosluk tam 1 gazdir (sabit pay 1_000_000n = LCX_OP_FIXED_GAS; toplam cap - 1).
    for (const k of tumBatch.filter((x) => x.zincir === 56)) expect(k.kalan, `senaryo ${k.senaryo}`).toBe(1n)
  })

  // K34.4: yukaridaki 80 kontrol yalniz "onay yok" ve "bir OLCULEN onay" icerir. LCX isi [approve(0), approve(N), swap] de uretir ve
  // USDT benzeri tokenda ikinci onay tek basina olculemez (1 M bagimli yedek; T7 saldiri raporu F5). Uc sekil: a = tek onay olculemez
  // (200_000n yedek), b = iki olculen onay (40_000n + 40_000n), c = ikinci onay olculemez (40_000n + 1_000_000n). Her ag ve sekil icin
  // uc senaryo: swapSplit (Pmax), maker (PFmax), maker KISKAC. Reddedilen kume TAM yazilir (aralik kurali degil). NEDEN: ikinci onay
  // olculemezse 1 M yedek her agda en ust sicramada kapiya takilir (c); BSC'de postOp payi yuzunden tek basarisiz onay (a/maker: 22_784n)
  // ve iki olculen onayla kiskac (b/kiskac: 99_999n) de reddedilir. Hepsi ucretten ONCE ret; SABIT AYARLANMAZ (K25, K27/3).
  it('onay durumlari izgarasi: 72 kontrolun 27 si reddedilir ve TAM kume sabitlenir (sabit ayarlanmaz)', async () => {
    const OTHER_APPROVE = { ...APPROVE, to: OTHER.to }
    const otherHedefi = OTHER.to.toLowerCase()
    const sekiller = [
      { id: 'a', calls: [APPROVE], hedef: { [usd1Hedefi]: reverted() } },
      { id: 'b', calls: [APPROVE, OTHER_APPROVE], hedef: { [usd1Hedefi]: 46000n, [otherHedefi]: 46000n } },
      { id: 'c', calls: [APPROVE, OTHER_APPROVE], hedef: { [usd1Hedefi]: 46000n, [otherHedefi]: reverted() } },
    ]
    const reddedilenler = []
    let kontrol = 0
    for (const chainId of LCX_AGLARI) {
      const cap = lcxGasCap(chainId)
      const mx = lcxMaxTotalGas(chainId)
      let Pmax = 0
      while (lcxSendFallback('swapSplit', Pmax + 1) <= mx) Pmax++
      let PFmax = 0
      while (lcxSendFallback('makerSwap', PFmax + 1, 0) <= mx) PFmax++
      const bolunme = swapWith({ fallback: lcxSendFallback('swapSplit', Pmax), maxTotal: mx })
      const maker = (yedek) => swapWith({ fallback: yedek, maxTotal: mx, maker: true })
      const makerPFmax = maker(lcxSendFallback('makerSwap', PFmax, 0))
      const makerKiskac = maker(lcxSendFallback('makerSwap', 5, 0))
      for (const sekil of sekiller) {
        const kos = async (senaryo, swap, hedef) => {
          const { gas, red } = await kapiKarari({ chainId, calls: [...sekil.calls, swap], provider: fakeProvider({ code: '0x', byTarget: hedef }) })
          kontrol++
          if (red) reddedilenler.push([chainId, `${sekil.id}/${senaryo}`, bes(gas) - cap])
        }
        await kos('swapSplit', bolunme, { ...sekil.hedef, [routerHedefi]: reverted() })
        await kos('maker', makerPFmax, { ...sekil.hedef, [routerHedefi]: reverted() })
        await kos('kiskac', makerKiskac, { ...sekil.hedef, [routerHedefi]: mx / 2n + 30_000n + 6_000n })
      }
    }
    expect(kontrol).toBe(PIN.onayKontrol)
    const c16m = [['c/swapSplit', 572_784n], ['c/maker', 822_784n], ['c/kiskac', 1_049_999n]]
    const beklenenAg = {
      1: c16m,
      10: c16m,
      25: c16m,
      56: [['a/maker', 22_784n], ['a/kiskac', 249_999n], ['b/kiskac', 99_999n], ['c/swapSplit', 822_784n], ['c/maker', 1_072_784n], ['c/kiskac', 1_299_999n]],
      100: [['c/swapSplit', 850_000n], ['c/maker', 725_000n], ['c/kiskac', 1_050_000n]],
      137: [['c/swapSplit', 1_050_000n], ['c/maker', 800_000n], ['c/kiskac', 1_050_000n]],
      8453: c16m,
      42161: [['c/swapSplit', 1_050_000n], ['c/maker', 800_000n], ['c/kiskac', 1_050_000n]],
    }
    const beklenen = LCX_AGLARI.flatMap((c) => beklenenAg[c].map(([senaryo, fazla]) => [c, senaryo, fazla]))
    expect(reddedilenler).toHaveLength(27)
    expect(reddedilenler).toEqual(beklenen)
  })

  it('ikinci onay olculemezse kapinin gectigi en buyuk sicrama ve ilk reddedilenin fazlasi (swapSplit P, maker P+F)', async () => {
    const OTHER_APPROVE = { ...APPROVE, to: OTHER.to }
    const hedef = { [usd1Hedefi]: 46000n, [OTHER.to.toLowerCase()]: reverted(), [routerHedefi]: reverted() }
    const sonuc = {}
    for (const chainId of LCX_AGLARI) {
      const cap = lcxGasCap(chainId)
      const mx = lcxMaxTotalGas(chainId)
      const karar = async (swap) => {
        const { gas, red } = await kapiKarari({ chainId, calls: [APPROVE, OTHER_APPROVE, swap], provider: fakeProvider({ code: '0x', byTarget: hedef }) })
        return { gecti: !red, fazla: bes(gas) - cap }
      }
      const tara = async (yedekOf, ek) => {
        const kararlar = []
        for (let n = 1; yedekOf(n) <= mx; n++) kararlar.push(await karar(swapWith({ fallback: yedekOf(n), maxTotal: mx, ...ek })))
        const ilkRed = kararlar.findIndex((k) => !k.gecti)
        expect(ilkRed, `zincir ${chainId}`).toBeGreaterThan(0)
        expect(kararlar.slice(0, ilkRed).every((k) => k.gecti)).toBe(true) // kararlar sicrama sayisinda tekduzedir:
        expect(kararlar.slice(ilkRed).every((k) => !k.gecti)).toBe(true) // gecenler, sonra reddedilenler
        return [ilkRed, kararlar[ilkRed].fazla] // ilkRed = son gecen sayi (n = ilkRed + 1 ilk reddedilen)
      }
      const [sonGecenP, fazlaP] = await tara((P) => lcxSendFallback('swapSplit', P), {})
      const [sonGecenPF, fazlaPF] = await tara((n) => lcxSendFallback('makerSwap', n, 0), { maker: true })
      expect(fazlaP, `zincir ${chainId}`).toBe(fazlaPF) // iki ilk reddedilenin fazlasi birbirine esittir
      sonuc[chainId] = [sonGecenP, sonGecenPF, fazlaP]
    }
    const c16m = [28, 36, 72_784n]
    expect(sonuc).toEqual({
      1: c16m, 10: c16m, 25: c16m, 8453: c16m,
      56: [28, 36, 322_784n],
      100: [25, 32, 350_000n],
      137: [43, 56, 50_000n],
      42161: [43, 56, 50_000n],
    })
  })

  it('senaryo 10: ipucu yukseltmesi maxTotal\'da durur (gercek yol, uc yonlu min)', async () => {
    // ham router tahmini 8_000_000n -> yerel 7_994_000n; ipucu 30 M -> lcxHintToCallGas 23_994_000n; 2 x yerel 15_988_000n.
    for (const chainId of IZGARA_AGLARI) {
      const mx = lcxMaxTotalGas(chainId)
      const { gas } = await buildAtsGasParams({
        provider: fakeProvider({ byTarget: { [routerHedefi]: 8_000_000n } }), from: FROM,
        calls: [swapWith({ fallback: 1_000_000n, maxTotal: mx, hint: LCX_HINT_MAX }, { value: 1000n })],
        crosschain: Number(chainId) !== 56, entryPoint: EP, delegate: DELEGATE, dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
      })
      const beklenen = 15_988_000n < mx ? 15_988_000n : mx
      expect(gas.callGasLimit, `zincir ${chainId}`).toBe((beklenen * 125n + 99n) / 100n)
    }
  })
})

// ---- T14: makerSwap satirlari, gercek fiksturler (Arbitrum) ----
// (fn, P, F) gercek build govdelerinden GERCEK korumayla (inspectLcxSwapTx) okunur; gaz sayilari lcxSendGas / lcxPreviewGas'tan
// (gonderim yedegi, onizleme), bagli hesapta tum-batch figuru ve ag basina red. rebuild-0/1/2 AYNI teklifin uc build'idir
// (maker, swapSplit kardesi, maker). Zincire bagli esikler KAPI_SONUCU'ndan ve lcxMaxTotalGas()'tan turetilir.
describe('makerSwap satirlari: gercek fiksturler (T14, Arbitrum)', () => {
  sessizUyari()
  const ARB = 42161
  const ROWS = [
    { id: 'usdc-weth', fn: 'makerSwap', P: 27, F: 27, fallback: 16_700_000n, preview: 20_900_000n },
    { id: 'usdc-wbtc', fn: 'makerSwap', P: 30, F: 28, fallback: 17_900_000n, preview: 22_700_000n },
    { id: 'usdt-weth', fn: 'makerSwap', P: 21, F: 21, fallback: 13_100_000n, preview: 23_900_000n },
    { id: 'rebuild-0', fn: 'makerSwap', P: 21, F: 21, fallback: 13_100_000n, preview: 21_500_000n },
    { id: 'rebuild-1', fn: 'swapSplit', P: 35, F: 0, fallback: 14_000_000n, preview: null },
    { id: 'rebuild-2', fn: 'makerSwap', P: 24, F: 24, fallback: 14_900_000n, preview: 21_500_000n },
  ]
  const MAKERS = ROWS.filter((r) => r.fn === 'makerSwap')
  const fx = (id) => makerFixture.builds.find((b) => b.id === id)
  const sendOf = (r, chainId = ARB) => lcxSendGas({ fn: r.fn, poolHops: r.P, fallbackHops: r.F, chainId })
  const previewOf = (r, chainId = ARB) => lcxPreviewGas({ chainId, tokenIn: fx(r.id).quote.input.token, hops: fx(r.id).quote.routeHops, usdIn: 1_000_000, chains: [chainId] })

  it('tablodaki (fn, P, F) gercek govdelerden korumayla okunanla ayni (6 build)', () => {
    expect(ROWS.map((r) => r.id)).toEqual(makerFixture.builds.map((b) => b.id))
    for (const r of ROWS) {
      const b = fx(r.id)
      const res = inspectLcxSwapTx({
        chainId: ARB,
        tx: b.build.swap,
        expect: { tokenIn: b.quote.input.token, tokenOut: b.quote.output.token, amountIn: BigInt(b.quote.input.amount), minOut: BigInt(b.quote.output.minimumAmount), recipient: makerFixture.recipient },
        now: (Number(b.build.deadline) - 299) * 1000,
      })
      expect(res, r.id).toMatchObject({ fn: r.fn, poolHops: r.P, fallbackHops: r.F })
    }
  })

  it('gonderim yedegi: 16_700_000n, 17_900_000n, 13_100_000n, 13_100_000n, 14_900_000n (maker), swapSplit kardesi 14_000_000n; hicbiri tooLarge degil, bes tanimlayici maker', () => {
    for (const r of ROWS) {
      const send = sendOf(r)
      expect(send.fallback, r.id).toBe(r.fallback)
      expect(send.tooLarge, r.id).toBe(false)
      expect(send.fallback <= send.maxTotal, r.id).toBe(true)
      expect(send.lcxGas.fallback, r.id).toBe(r.fallback)
      expect(send.lcxGas.maker === true, r.id).toBe(r.fn === 'makerSwap')
    }
    expect(MAKERS.map((r) => sendOf(r).fallback)).toEqual([16_700_000n, 17_900_000n, 13_100_000n, 13_100_000n, 14_900_000n])
  })

  it('onizleme (usdIn 1_000_000, chains [42161]): 20_900_000n, 22_700_000n, 23_900_000n, 21_500_000n, 21_500_000n; her biri gonderim yedegine esit ya da ustunde', () => {
    expect(MAKERS.map((r) => previewOf(r))).toEqual([20_900_000n, 22_700_000n, 23_900_000n, 21_500_000n, 21_500_000n])
    for (const r of ROWS) expect(previewOf(r) >= sendOf(r).fallback, r.id).toBe(true)
  })

  it('bagli hesap: whole = 254_000n x (P + F) + 500_000n; her maker satiri maxTotal e sikisir (callGasLimit 23_000_000n), swapSplit kardesi (whole 9_390_000n) olcusuyle kalir', async () => {
    const maxTotal = lcxMaxTotalGas(ARB)
    expect(maxTotal).toBe(18_400_000n)
    for (const r of ROWS) {
      const whole = 254_000n * BigInt(r.P + r.F) + 500_000n
      const calls = [APPROVE, swapWith(sendOf(r).lcxGas)]
      const provider = () => fakeProvider({ batch: whole + 21_000n })
      const got = await estimate(provider(), calls)
      const { gas } = await buildAtsGasParams({
        provider: provider(), from: FROM, calls, crosschain: true, entryPoint: EP, delegate: DELEGATE, dependentFallback: DEPENDENT_CALL_GAS_FALLBACK,
      })
      if (r.fn === 'makerSwap') {
        expect(2n * whole > maxTotal, r.id).toBe(true) // ikiye katlama terimi sinira takilir
        expect(got, r.id).toBe(maxTotal)
        expect(gas.callGasLimit, r.id).toBe(23_000_000n)
      } else {
        expect(whole).toBe(9_390_000n)
        expect(got, r.id).toBe(whole)
        expect(gas.callGasLimit, r.id).toBe((whole * 125n + 99n) / 100n)
      }
    }
  })

  it('ag basina red: bes maker govdesi Arbitrum ve Polygon da 0/5, Ethereum, BSC, Base, Cronos ve Gnosis te 5/5 tooLarge; en kucuk zemin iki sinirin da ustunde', () => {
    const reddedilen = (chainId) => MAKERS.filter((r) => sendOf(r, chainId).tooLarge).length
    for (const chainId of [ARB, KAPI_SONUCU.chain.c24m]) expect(reddedilen(chainId), String(chainId)).toBe(0)
    for (const chainId of [1, 56, KAPI_SONUCU.chain.c16m, 25, KAPI_SONUCU.chain.gnosis]) expect(reddedilen(chainId), String(chainId)).toBe(5)
    const enKucuk = MAKERS.map((r) => r.fallback).reduce((a, b) => (a < b ? a : b))
    expect(enKucuk).toBe(13_100_000n)
    expect(enKucuk > KAPI_SONUCU.maxTotal16m).toBe(true)
    expect(enKucuk > KAPI_SONUCU.maxTotalGnosis).toBe(true)
  })

  it('daha kucuk maker rotalari (P + F = ilk reddedilen - 1: 39 / 34 / 59) sekiz agin KENDI satirlariyla gecer, ilk reddedilen reddedilir', () => {
    const FIRST = KAPI_SONUCU.makerFirstRefused
    const SINIFLAR = [[1, FIRST.c16m], [56, FIRST.c16m], [10, FIRST.c16m], [KAPI_SONUCU.chain.c16m, FIRST.c16m], [25, FIRST.c16m], [KAPI_SONUCU.chain.gnosis, FIRST.gnosis], [KAPI_SONUCU.chain.c24m, FIRST.c24m], [ARB, FIRST.c24m]]
    expect(SINIFLAR.map(([c]) => c).sort((a, b) => a - b)).toEqual(Object.keys(LCX_ROUTERS).map(Number).sort((a, b) => a - b))
    const bol = (toplam) => [Math.floor(toplam / 2), Math.ceil(toplam / 2)]
    for (const [chainId, ilkRed] of SINIFLAR) {
      const [pGecen, fGecen] = bol(ilkRed - 1)
      const [pRed, fRed] = bol(ilkRed)
      expect(lcxSendGas({ fn: 'makerSwap', poolHops: pGecen, fallbackHops: fGecen, chainId }).tooLarge, `zincir ${chainId} P+F ${ilkRed - 1}`).toBe(false)
      expect(lcxSendGas({ fn: 'makerSwap', poolHops: pRed, fallbackHops: fRed, chainId }).tooLarge, `zincir ${chainId} P+F ${ilkRed}`).toBe(true)
    }
    expect([FIRST.c16m - 1, FIRST.gnosis - 1, FIRST.c24m - 1]).toEqual([39, 34, 59])
  })
})
