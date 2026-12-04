// quoteAtsTransfer — /status + /quote birlesimi. Zincir okumasi YALNIZ kaynak zincirin
// kendisinde (56) yapilir; diger aglarda bakiye /status'un budget.srcBalance'indan gelir.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { lcxMaxTotalGas } from './lcx/gas.js'

const H = vi.hoisted(() => ({ state: {} }))

vi.mock('./sdk/gasless', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    GaslessClient: class {
      constructor(opts) { H.state.clientChainId = opts.chainId }
      status() { return Promise.resolve(H.state.status) }
      quote(gas, sender) { H.state.quoteArgs = { gas, sender }; return Promise.resolve(H.state.quote) }
    },
  }
})

vi.mock('ethers', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      JsonRpcProvider: class {
        estimateGas(tx) {
          (H.state.estimateArgs ||= []).push(tx)
          if (H.state.failTo && String(tx.to).toLowerCase() === H.state.failTo) return Promise.reject(new Error('execution reverted'))
          return Promise.resolve(40000n)
        }
        getFeeData() { return Promise.resolve({ maxPriorityFeePerGas: 100n, gasPrice: 5n }) }
        getBlock() { return Promise.resolve({ baseFeePerGas: 1000n }) }
        getCode() { return Promise.resolve(H.state.code ?? '0x') }
      },
      Contract: class {
        balanceOf() { return Promise.resolve(H.state.onChainBalance ?? 0n) }
      },
    },
  }
})

const { quoteAtsTransfer, readAtsStatus, _resetAtsStatusCache } = await import('./atsPaymaster')

const ADDR = '0x' + '1'.repeat(40)
const CALL = { to: '0x' + '9'.repeat(40), value: '0', data: '0x' }

const okStatus = (over = {}) => ({
  chainId: 8453, mode: 'crosschain', ready: true, delegated: false, delegation: 'none',
  nextSteps: [],
  budget: { srcBalance: '5000000000000000000', srcAllowance: '9000000000000000000', minChargeAts: '1' },
  ...over,
})

beforeEach(() => {
  _resetAtsStatusCache()
  H.state = {
    status: okStatus(),
    quote: { atsFee: '1000000000000000000', atsFeeCrosschain: '2000000000000000000', quoteId: 'Q' },
  }
})

// Canli bulgu 2026-11-20 (bkz. atsPaymaster.batchGas.test.js): ekran ucreti gonderilecek op ile AYNI gazla
// fiyatlanmali; bagli hesapta cok cagrili op EntryPoint -> hesap.executeBatch olarak olculur.
describe('quoteAtsTransfer — cok cagrili op gazi', () => {
  const EP = '0x4337084d9e255ff0702461cf8895ce9e3b5ff108'
  const DELEGATED = '0xef0100268d193d74d3b9a13a82da831302cf8dbdc9245a'
  const APPROVE = { to: '0x' + '5'.repeat(40), value: 0n, data: '0x095ea7b3' + '00'.repeat(64) }
  const fromEp = () => (H.state.estimateArgs || []).filter((tx) => String(tx.from).toLowerCase() === EP)

  it('bagli hesapta [approve, swap]: EntryPoint ten hesaba tek executeBatch tahmini', async () => {
    H.state.code = DELEGATED
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, calls: [APPROVE, CALL], opKind: 'swap' })
    expect(fromEp()).toHaveLength(1)
    expect(fromEp()[0].to).toBe(ADDR)
    // 40000 - 21000 = 19000, %25 marj
    expect(r.gas.callGasLimit).toBe((19000n * 125n) / 100n)
  })

  it('bagli olmayan hesapta eski cagri-cagri toplam', async () => {
    H.state.code = '0x'
    await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, calls: [APPROVE, CALL], opKind: 'swap' })
    expect(fromEp()).toHaveLength(0)
  })

  it('bagli olmayan hesapta approve tan sonraki tahmin edilemeyen cagri 1.000.000 yedek alir', async () => {
    H.state.code = '0x'
    H.state.failTo = CALL.to.toLowerCase()
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, calls: [APPROVE, CALL], opKind: 'swap' })
    // approve: 40000 - 21000 + 15000 = 34000; bagimli cagri: 1.000.000; %25 marj yukari yuvarlanir
    expect(r.gas.callGasLimit).toBe(((34000n + 1000000n) * 125n + 99n) / 100n)
  })

  // T7 (spec 4.3.3): swap cagrisindaki `lcxGas` tanimlayicisi. ONIZLEME (`standIn`): yer tutucu cagri (data 0x) OLCULMEZ, tum-batch
  // tahmini bagli hesapta bile atlanir, approve'lar gercekten tahmin edilir. `estimated` bu katmanda YOKTUR (atsSwapFeeQuote ekler).
  // Bu dosyanin sahte Contract'i getNonce'u bilmez: capraz-zincir tekliflerinde `findPrepaid` okumasi bir uyari basar (eski
  // testlerde de); yeni testlerin ciktisi temiz kalsin diye uyari burada susturulur.
  describe('lcxGas tanimlayicisi (T7)', () => {
    let uyari
    beforeEach(() => { uyari = vi.spyOn(console, 'warn').mockImplementation(() => {}) })
    afterEach(() => { uyari.mockRestore() })

    it('bagli hesap + onizleme tanimlayicisi: EntryPoint tahmini yok, callGasLimit = approve + standIn', async () => {
      H.state.code = DELEGATED
      const r = await quoteAtsTransfer({
        chainId: 8453, rpcUrl: 'http://x', address: ADDR, calls: [APPROVE, { ...CALL, lcxGas: { standIn: 1_000_000n } }], opKind: 'swap',
      })
      expect(fromEp()).toHaveLength(0)
      expect((H.state.estimateArgs || []).some((tx) => tx.to === CALL.to)).toBe(false) // yer tutucu olculmedi
      expect(r.callGasLimit).toBe('1292500') // (34_000n + 1_000_000n) x 1,25
      expect('estimated' in r).toBe(false)
    })

    it('tek native cagri + onizleme tanimlayicisi: standIn x 1,25, hicbir tahmin yok', async () => {
      const r = await quoteAtsTransfer({
        chainId: 8453, rpcUrl: 'http://x', address: ADDR, calls: [{ ...CALL, value: '1000', lcxGas: { standIn: 4_800_000n } }], opKind: 'swap',
      })
      expect(r.callGasLimit).toBe('6000000')
      expect(H.state.estimateArgs || []).toHaveLength(0)
      expect('estimated' in r).toBe(false)
    })

    it('gonderim tanimlayicisi (fallback) + router tahmini revert: yedek 2_000_000n -> callGasLimit 2_542_500n', async () => {
      H.state.code = '0x'
      H.state.failTo = CALL.to.toLowerCase()
      const r = await quoteAtsTransfer({
        chainId: 8453, rpcUrl: 'http://x', address: ADDR, opKind: 'swap',
        calls: [APPROVE, { ...CALL, lcxGas: { fallback: 2_000_000n, maxTotal: lcxMaxTotalGas(8453) } }],
      })
      expect(r.gas.callGasLimit).toBe(2_542_500n) // (34_000n + 2_000_000n) x 125 / 100
    })
  })
})

describe('quoteAtsTransfer', () => {
  it('crosschain modunda atsFeeCrosschain i ucret olarak dondurur', async () => {
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.isCrosschain).toBe(true)
    expect(r.feeRaw).toBe('2000000000000000000')
    expect(r.transferFee).toBe(2)
  })

  // T7 (R5): gizli mod ucret teklifi agir rota siniri icin op'un callGasLimit'ini bildirir (yalniz ekleme).
  it('callGasLimit i string olarak dondurur (gaz kurulumunun callGasLimit i)', async () => {
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(typeof r.callGasLimit).toBe('string')
    expect(r.callGasLimit).toMatch(/^[0-9]+$/)
    expect(r.callGasLimit).toBe(r.gas.callGasLimit.toString())
  })

  it('bakiyeyi budget.srcBalance ten (BSC) okur, hedef zincirden DEGIL', async () => {
    H.state.onChainBalance = 777n // hedef zincirdeki ATSOFT — kullaniciya hic acilmaz
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.atsBalance).toBe(5)
  })

  it('kaynak zincirin kendisinde (56) bakiyeyi ZINCIRDEN okur', async () => {
    // Belge 05: chainId 56'da budget.srcBalance her zaman "0" doner.
    H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
    H.state.onChainBalance = 3000000000000000000n
    const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.atsBalance).toBe(3)
    expect(r.feeRaw).toBe('1000000000000000000')
  })

  it('gaz alanlarini modun crosschain bayragiyla kurar', async () => {
    await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(H.state.quoteArgs.gas.paymasterPostOpGasLimit).toBe(0n)
    expect(H.state.quoteArgs.sender).toBe(ADDR)   // quoteId kilidi icin ZORUNLU
  })

  it('ready:false ise decision uretir ve quote yine de denenir', async () => {
    H.state.status = okStatus({ ready: false, blocker: 'src-allowance-missing', mode: undefined })
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.ready).toBe(false)
    expect(r.decision).toMatchObject({ action: 'run-onboarding' })
    expect(r.nextSteps).toEqual([])
  })

  // Bootstrap modunda gonderim IKI op'tur (approve + transfer) ve her biri AYRI AYRI
  // tahsil edilir. Ekran/butce op1'i bilmeden yalniz transfer uzerinden hesaplarsa, bakiyesi
  // tam transfer'e yeten kullaniciya "yeterli" gosterilir ve op1 odendikten sonra op2
  // bakiyeden duser: para gitmis, transfer gonderilmemis olur.
  it('bootstrap modunda opCount 2 doner (transferFee PER-OP kalir)', async () => {
    H.state.status = okStatus({ chainId: 56, mode: 'bootstrap', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
    const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.opCount).toBe(2)
    expect(r.transferFee).toBe(1)   // per-op NORMAL ucret; toplam = transferFee + bootstrapFee
  })

  // op1 (approve + 7702) backend'de TABANSIZ PATH 2'den fiyatlanir: /quote.atsFeeBootstrap.
  // Normal op'un $1 tabanli atsFee'siyle fiyatlamak ekranda ucreti IKIYE KATLIYORDU
  // (canli BSC: 41.74 ATS gosterildi, gercek ust sinir ~21.76).
  describe('bootstrap op1 ucreti (ayni zincir)', () => {
    const BSC_BOOT = () => okStatus({ chainId: 56, mode: 'bootstrap', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1000000000000000000' } })

    it('op1 ucreti atsFeeBootstrap tan gelir, transferFee PER-OP normal fiyat kalir', async () => {
      H.state.status = BSC_BOOT()
      H.state.quote = { atsFee: '1000000000000000000', atsFeeBootstrap: '40000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.opCount).toBe(2)
      expect(r.transferFee).toBe(1)                    // onay siniri buna bakar — degismedi
      expect(r.bootstrapFeeRaw).toBe('40000000000000000')
      expect(r.bootstrapFee).toBeCloseTo(0.04)
    })

    it('eski backend alani dondurmezse op1 normal fiyattan sayilir (muhafazakar)', async () => {
      H.state.status = BSC_BOOT()
      H.state.quote = { atsFee: '1000000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.bootstrapFeeRaw).toBe('1000000000000000000')
      expect(r.bootstrapFee).toBe(1)
    })

    it('normal modda op1 yoktur', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
      H.state.quote = { atsFee: '1000000000000000000', atsFeeBootstrap: '40000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.bootstrapFeeRaw).toBe('0')
      expect(r.bootstrapFee).toBe(0)
    })

    it('maxAtsSellRaw op1 i KENDI fiyatiyla duser, normal fiyatin ikinci kopyasiyla degil', async () => {
      H.state.status = BSC_BOOT()
      H.state.onChainBalance = 10n * 10n ** 18n
      H.state.quote = { atsFee: '1000000000000000000', atsFeeBootstrap: '40000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.maxAtsSellRaw).toBe(String(10n * 10n ** 18n - 10n ** 18n - 4n * 10n ** 16n))
    })
  })

  // "en fazla" yalniz iade GERCEKTEN mumkunse. Normal yolda ucret minChargeAts tabanindaysa
  // kontrat postOp'ta da tabani uygular: iade SIFIR. Capraz-zincirde postOp hic yoktur.
  describe('feeRefundable', () => {
    it('ayni zincir, ucret tam tabanda: false', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '20870291140561411267' } })
      H.state.quote = { atsFee: '20870291140561411267' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.feeRefundable).toBe(false)
    })

    it('ayni zincir, ucret tabanin ustunde: true', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
      H.state.quote = { atsFee: '1000000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.feeRefundable).toBe(true)
    })

    it('capraz-zincir: her zaman false', async () => {
      const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.isCrosschain).toBe(true)
      expect(r.feeRefundable).toBe(false)
    })

    // /status 30 sn onbellekli; keeper arada tabani YUKSELTTIYSE taze /quote ucreti (yeni taban)
    // bayat tabandan buyuk gorunur ve kart var olmayan bir iadeyi vaat ederdi. /quote tabani
    // ayni yanitta donduruyorsa O kazanir.
    it('/quote un kendi tabani bayat /status tabanina ustun gelir', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '20000000000000000000' } })
      H.state.quote = { atsFee: '20870291140561411267', minChargeAts: '20870291140561411267' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.feeRefundable).toBe(false)
    })

    it('/quote tabani vermezse /status a duser (eski backend)', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
      H.state.quote = { atsFee: '1000000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.feeRefundable).toBe(true)
    })

    it('/status tabani vermezse false', async () => {
      H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0' } })
      H.state.quote = { atsFee: '1000000000000000000' }
      const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
      expect(r.feeRefundable).toBe(false)
    })
  })

  it('normal ve crosschain modlarinda opCount 1 doner', async () => {
    const xc = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(xc.opCount).toBe(1)
    _resetAtsStatusCache()
    H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
    const n = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(n.opCount).toBe(1)
  })

  // background.js'in atsRunOnboarding'i "Taze /status sart" diyordu ama 30 sn'lik onbellegin
  // icinden geciyordu: bayat bir nextSteps zaten yapilmis bir adimi tekrar gonderir.
  it('force:true /status onbellegini ATLAR', async () => {
    const q = (over = {}) => quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, ...over })
    await q()   // onbellegi doldur
    // Uc tarafta durum degisti (kullanici baska bir cihazda adim attı / yeni adim gerekti).
    H.state.status = okStatus({
      nextSteps: [{ chainId: 56, action: 'approve-collector', sponsored: true, suggestedAmount: '1' }],
    })
    expect((await q()).nextSteps).toEqual([])              // bayat cevap: yeni adim GORUNMEZ
    expect((await q({ force: true })).nextSteps).toHaveLength(1)   // taze cevap
  })

  it('ucret izni asiyorsa needsTopUp true', async () => {
    H.state.status = okStatus({ budget: { srcBalance: '5000000000000000000', srcAllowance: '1', minChargeAts: '1' } })
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.needsTopUp).toBe(true)
  })

  // Kaynak-zincir izni YALNIZ capraz-zincir yolunda harcanir. Belge 05: kaynak zincirin
  // KENDISINDE srcAllowance her kosulda "0" doner — suzmezsek BSC'deki HER transfer sahte
  // bir "butce tazeleme" karti ile bloklanirdi. Suzgeci zincire tasirken kaybolmamasi
  // gereken kenar durum budur.
  it('kaynak zincirde (56) srcAllowance "0" olsa bile needsTopUp FALSE', async () => {
    H.state.status = okStatus({ chainId: 56, mode: 'normal', budget: { srcBalance: '0', srcAllowance: '0', minChargeAts: '1' } })
    const r = await quoteAtsTransfer({ chainId: 56, rpcUrl: 'http://x', address: ADDR, call: CALL })
    expect(r.needsTopUp).toBe(false)
  })

  // GERCEK VAKA (2026-08-10, chainId 1). Bu testin ESKI hali "mod normal/bootstrap ise
  // kaynak izni bu op'u ilgilendirmez" diyordu ve tam da BU varsayim yanlisti:
  //   /status -> mode:"bootstrap", ready:true, srcAllowance:"0"
  //   /sponsor -> src-allowance-missing (op olur, ekran yesildi)
  // `mode` HEDEF zincirdeki sponsorluk seklidir; tahsilatin NEREDE oldugunu SOYLEMEZ.
  // Kullanicinin ATS'si yalniz BSC'de durdugu icin 56 disindaki HER agda kaynak izni
  // harcanir — suzgec ZINCIR olmali, mod degil.
  it("mode 'bootstrap'/'normal' olsa bile hedef zincirde srcAllowance yetmiyorsa needsTopUp TRUE", async () => {
    for (const mode of ['normal', 'bootstrap']) {
      H.state.status = okStatus({ mode, budget: { srcBalance: '5000000000000000000', srcAllowance: '1', minChargeAts: '1' } })
      const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, force: true })
      expect(r.needsTopUp, mode).toBe(true)
      expect(r.isCrosschain, mode).toBe(true)
    }
  })
})

describe('readAtsStatus onbellegi', () => {
  it('ayni zincir+adres icin ucu IKINCI KEZ cagirmaz', async () => {
    _resetAtsStatusCache()
    let n = 0
    const client = { status: async () => { n++; return { ready: true } } }
    await readAtsStatus({ client, address: ADDR, chainId: 8453 })
    await readAtsStatus({ client, address: ADDR, chainId: 8453 })
    expect(n).toBe(1)
  })
  it('farkli zincir ayri kayittir', async () => {
    _resetAtsStatusCache()
    let n = 0
    const client = { status: async () => { n++; return { ready: true } } }
    await readAtsStatus({ client, address: ADDR, chainId: 8453 })
    await readAtsStatus({ client, address: ADDR, chainId: 42161 })
    expect(n).toBe(2)
  })
  it('force:true onbellegi atlar (onboarding sonrasi sart)', async () => {
    _resetAtsStatusCache()
    let n = 0
    const client = { status: async () => { n++; return { ready: true } } }
    await readAtsStatus({ client, address: ADDR, chainId: 8453 })
    await readAtsStatus({ client, address: ADDR, chainId: 8453, force: true })
    expect(n).toBe(2)
  })
})

// Izin, GONDERILECEK TUM op'lari karsilamali. Bootstrap'ta iki op gider ve ikisi de ayri
// ayri tahsil edilir. Per-op ucretle karsilastirmak, izni 1x ile 2x arasinda olan kullaniciya
// yesil ekran gosterir: op1 iner ve ODENIR, op2 izin yetmediginden duser — para gitmis,
// transfer hic gonderilmemis olur. Capraz-zincirde op1 de TAM capraz-zincir ucretinden
// kesilir (atsFeeBootstrap orada gecersiz), yani toplam 2x kalir.
describe('needsTopUp — izin TUM op sayisina gore olculur', () => {
  const allowanceFor = (x) => String(x)
  it('bootstrap (2 op): izin tek op a yetip ikisine yetmiyorsa needsTopUp TRUE', async () => {
    // H.state.quote.atsFeeCrosschain sabitine gore: tek op < izin < iki op araligi.
    H.state.status = okStatus({
      mode: 'bootstrap',
      budget: { srcBalance: '1000000000000000000000', srcAllowance: allowanceFor(3n * 10n ** 18n), minChargeAts: '1' },
    })
    // /quote atsFeeBootstrap'i capraz-zincirde de DONDURUR; kullanilirsa op1 ~0.04 sayilir,
    // toplam ~2.04 < 3 izin olur ve kart yesil yanar. Alan burada BILEREK var.
    H.state.quote = { atsFee: '2000000000000000000', atsFeeCrosschain: '2000000000000000000', atsFeeBootstrap: '40000000000000000' }
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, force: true })
    expect(r.opCount).toBe(2)
    expect(r.bootstrapFeeRaw).toBe('2000000000000000000')   // op1 = tam capraz-zincir ucreti
    expect(r.needsTopUp).toBe(true)   // 2 x 2 ATS = 4 > 3 izin
    expect(r.maxAtsSellRaw).toBe(String(10n ** 21n - 4n * 10n ** 18n))
  })

  // Capraz-zincirde BSC'den TEK seferde cekilen tutar ucret + komisyondur (paymaster
  // quote-lock.ts xcCollectAmount) ve /sponsor izni bu TOPLAMLA olcer (crosschain.ts
  // assertSourceFunded -> 'src-allowance-low'). Komisyonu saymayan kontrol, izni yalniz
  // ucrete yeten swap kullanicisina yesil ekran gosterir; op GONDERIMDEN SONRA reddedilir.
  it('capraz-zincirde komisyon da izne sayilir', async () => {
    H.state.status = okStatus({
      mode: 'crosschain',
      budget: { srcBalance: '1000000000000000000000', srcAllowance: allowanceFor(25n * 10n ** 17n), minChargeAts: '1' },
    })
    H.state.quote = { atsFee: '2000000000000000000', atsFeeCrosschain: '2000000000000000000', commissionAts: '1000000000000000000' }
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, force: true })
    expect(r.commissionAts).toBe('1000000000000000000')
    expect(r.needsTopUp).toBe(true)   // 2 ucret + 1 komisyon = 3 > 2.5 izin
  })

  it('ESLENMIS: izin ucret + komisyona TAM yetiyorsa needsTopUp FALSE', async () => {
    H.state.status = okStatus({
      mode: 'crosschain',
      budget: { srcBalance: '1000000000000000000000', srcAllowance: allowanceFor(3n * 10n ** 18n), minChargeAts: '1' },
    })
    H.state.quote = { atsFee: '2000000000000000000', atsFeeCrosschain: '2000000000000000000', commissionAts: '1000000000000000000' }
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, force: true })
    expect(r.needsTopUp).toBe(false)
  })

  it('ayni izin TEK op luk modda yeterlidir', async () => {
    H.state.status = okStatus({
      mode: 'normal',
      budget: { srcBalance: '1000000000000000000000', srcAllowance: allowanceFor(3n * 10n ** 18n), minChargeAts: '1' },
    })
    H.state.quote = { atsFee: '2000000000000000000', atsFeeCrosschain: '2000000000000000000' }
    const r = await quoteAtsTransfer({ chainId: 8453, rpcUrl: 'http://x', address: ADDR, call: CALL, force: true })
    expect(r.opCount).toBe(1)
    expect(r.needsTopUp).toBe(false)  // 1 x 2 ATS = 2 < 3 izin
  })
})
