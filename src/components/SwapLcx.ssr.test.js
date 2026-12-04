// Takas ekraninda LCX YOLU -- gercek render (plan: docs/superpowers/plans/2026-11-19-lcx-bolum1-takas-stablecoin.md, Gorev 8).
//
// Olculen:
//  (1) arka planin dondurdugu `lcxQuote` ekranda TASINIR ve onayda giden SWAP mesajina AYNI nesne (deger esitligi: ekran durumu Vue sarmali tasir) olarak girer; ATS ucret
//      teklifinin yukune de girer. Yalniz `routerType.name === 'lcx'` iken: TON ve bugunku EVM yanitinda `lcxQuote` alani YOK.
//      Motor lcx diyor ama teklif yoksa SWAP HIC gonderilmez (arka plan yoksa bugunku motoru farkli fiyata calistirirdi).
//  (2) LCX_REFUSED reddi: kod -> cumle (swap.lcx.*), dugme kapali; `lcxDetails` GUVENILMEZ sunucu verisidir, yalniz
//      `fillsUpTo` okunur ve girdi tokeninin ondaligiyla bicimlenir; gecersizse "en fazla {max}" yerine mevcut "miktar cok
//      buyuk" karti cizilir. Bilinmeyen kod ve kodsuz hata mevcut "teklif alinamadi" kartina duser, BASKA MOTORA DUSULMEZ.
//  (3) SWAP yaniti: LCX_REQUOTE / LCX_QUOTE_MISMATCH -> yeni SWAP_QUOTE + "fiyat degisti" notu, ekranda KALIR; diger LCX
//      yurutme kodlari ekranda hata metniyle kalir (ana sayfaya gidilmez). LCX DISI retler (kodsuz { error }, tanimsiz kod)
//      bugunku yol gibi ana sayfaya gider: islem karti sebebiyle orada (M3).
//  (4) Teklif gaz tahmini tasimiyorsa (totalCost null) native gaz uyarisi SWAP_GAS_FALLBACK x gaz fiyatiyla kurulur (M1).
//  (5) BUILD reddi (LCX_UNAVAILABLE + dize lcxCode) ve SWAP yaniti LCX_REFUSED ekranda KALIR: ayni hesap / mod, ag, cift ve miktarda teklif
//      yenilemesi silmez; yanit beklenirken bu kapsam degistiyse gec gelen red yazilmaz (K32.4, K32.5).
//  (6) Ekran SWAP yaniti beklenirken kapandiysa (onUnmounted) gec gelen yanit teklif zamanlayicisini YENIDEN KURMAZ (K38.3).
//  (7) SWAP yaniti beklenirken (ya da basis sirasinda depo okunurken) hesap / mod, ag, cift ya da miktar degistiyse HICBIR bildirim yazilmaz; kapsam
//      GONDERILEN mesajdan kurulur (K44).
//  (8) Teklif kartinda "Minimum received" satiri (T28, K57): deger swapData.minimumReceived'in KENDISI (yuvarlanmaz) + cikti sembolu, etiket stockTrade.confirm.minReceive.
//
// Iddialar CEVRILMIS (en) metin uzerinde; SSR sablon yorumlarini ciktiya bastigi icin yorumlar atilir.
// 'vue' mock'u BURADA, dosyanin KENDISINDE olmak ZORUNDA (bkz. test-utils/ssrRender.js).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { yorumsuz } from '../test-utils/kaynakTarama'

vi.mock('vue', async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, onMounted: actual.onServerPrefetch }
})

// EVM saglayicisi (native gaz kontrolu: getBalance + getFeeData) aga cikmaz. Varsayilan: ikisi de reddeder (cevrimdisi); yalniz
// gaz uyarisini olcen testler (M1) yanit verir. Diger her ethers ogesi gercektir.
const rpc = vi.hoisted(() => ({ getBalance: vi.fn(), getFeeData: vi.fn() }))
vi.mock('ethers', async (importOriginal) => {
    const real = await importOriginal()
    class FakeProvider {
        constructor(url) { this.url = url }
        getBalance(...a) { return rpc.getBalance(...a) }
        getFeeData(...a) { return rpc.getFeeData(...a) }
    }
    return { ...real, JsonRpcProvider: FakeProvider, ethers: { ...real.ethers, JsonRpcProvider: FakeProvider } }
})

// Fiyat sorgusu gercek aga cikmasin (SwapAtsSale.ssr.test.js ile AYNI mock seti).
vi.mock('../composables/useUsdPrice', async () => (await import('../test-utils/offlineMocks.js')).usdPriceOfflineModule())
const useTokenBalanceMock = vi.fn(async () => 1000)
vi.mock('../composables/useTokenBalance', () => ({ useTokenBalance: (...args) => useTokenBalanceMock(...args) }))
vi.mock('../utils/ton/tonIdentity', () => ({
    ensureTonAddress: async () => 'UQTestTonAddress000000000000000000000000000000',
}))
vi.mock('../composables/useTonFee', async () => {
    const { ref } = await import('vue')
    return {
        useTonFee: () => ({
            atsMaxFee: ref(null), atsMaxFeeRaw: ref(null), relayActive: ref(false), statusUnreadable: ref(false),
            ready: ref(false), decision: ref(null), quote: ref(null), budget: ref(null),
            loading: ref(false), onboarding: ref(false), error: ref(null),
            load: async () => {}, stop: () => {}, runOnboarding: async () => {},
        }),
    }
})

// ATS ucreti HAZIR kullanici (BSC'de her takas ATS ister): ucret karari engel uretmez, `load` cagrilari kaydedilir.
const atsLoad = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../composables/useAtsOpFee', async () => {
    const { ref } = await import('vue')
    return {
        useAtsOpFee: () => ({
            atsFee: ref(0.5), atsSymbol: ref('ATS'), atsBalance: ref(100), opCount: ref(1),
            bootstrapFee: ref(0), feeRefundable: ref(false), prepaid: ref(null),
            ready: ref(true), decision: ref(null),
            nextSteps: ref([]), loading: ref(false), error: ref(null), errorCode: ref(null), blocked: ref(false),
            commissionAts: ref('0'), commissionHuman: ref(0), commissionRegion: ref('local'), commissionTreasury: ref(null),
            hasCommission: ref(false), totalAtsCost: ref(0.5), maxAtsSellRaw: ref(null),
            exceedsAtsCap: () => false,
            insufficient: ref(false),
            requiredAtsFor: (extra = 0) => 0.5 + Number(extra || 0),
            insufficientFor: () => false,
            load: atsLoad, runOnboarding: async () => true, reset: () => {},
        }),
    }
})

import { createApp, render, captureInstance, installChromeStub, createTestPinia, createTestI18n } from '../test-utils/ssrRender.js'
import { networkStore } from '../store/network'
import { pageStore } from '../store/pageStore'
import { cryptoStore } from '../store/crypto'
import Swap from './Swap.vue'
import supported_chains from '../data/supported_chains.json'
import en from '../i18n/locales/en.json'
import trDil from '../i18n/locales/tr.json'
import { lcxSwapData } from '../utils/lcx/mapQuote.js'
import stableTeklif from '../utils/lcx/fixtures/stable-quote-base-usdc-usdt.json'
import settleBodies from '../utils/lcx/fixtures/settle-bodies.json'
import { LCX_EXEC_CODES, LCX_SHARED_CODES } from '../utils/lcx/calls'
import { SWAP_GAS_FALLBACK } from '../utils/nativeReserve'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const BSC_CHAIN = supported_chains.find((c) => c.chainId === 56)
const TON_CHAIN = supported_chains.find((c) => c.chainId === -239)
const token = (symbol, address, decimals = 18) => ({
    name: symbol, symbol, address, decimals, chainId: 56, image: { thumb: '', large: '' },
})
const CAKE = token('cake', '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82')
const USDT = token('usdt', '0x55d398326f99059fF775485246999027B3197955')
const USDC6 = token('usdc', '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 6)
const HESAP = '0xAbCdEf0000000000000000000000000000000001'

// Arka planin LCX teklif yaniti (lcxSwapData): bilinen alanlar + opak `lcxQuote` (ekran DOKUNMADAN geri tasir).
const LCX_QUOTE = {
    kind: 'swap', quoteId: 'q-1', slippageBps: 50, minOut: '4990000000000000000', spender: '0x' + '11'.repeat(20),
    expiresAt: 1790000000, receivedAt: 1,
}
const TAKAS_VERISI = { expectedOutput: '5', exchangeRate: '1', priceImpact: '0.10%', depthGateWarning: false }
const LCX_VERISI = { ...TAKAS_VERISI, routerType: { name: 'lcx' }, lcxQuote: LCX_QUOTE }
const YENI_LCX_VERISI = { ...LCX_VERISI, expectedOutput: '4.9', lcxQuote: { ...LCX_QUOTE, quoteId: 'q-2' } }

const T = (anahtar) => anahtar.split('.').reduce((o, p) => o?.[p], en)
// SSR metni HTML-kacisli basar (apostrof vb.): iddialar kacisli metinle yapilir.
const KACIS = { '"': '&quot;', '&': '&amp;', "'": '&#39;', '<': '&lt;', '>': '&gt;' }
const esc = (s) => String(s).replace(/["&'<>]/g, (c) => KACIS[c])
const gorunen = (html) => html.replace(/<!--[\s\S]*?-->/g, '')

const mesajlar = []
// Her tur icin sirayla yanit: dizi verilirse sirayla tuketilir, SON yanit tekrarlanir.
let yanitlar
const VARSAYILAN_YANITLAR = () => ({
    teklif: [{ success: true, data: LCX_VERISI }],
    takas: [{ success: true, hash: '0xuserop' }],
})
const siradaki = (liste) => (liste.length > 1 ? liste.shift() : liste[0])
const zamanlayici = vi.fn(() => 7)

const cevrimdisiRpc = () => {
    rpc.getBalance.mockReset()
    rpc.getFeeData.mockReset()
    rpc.getBalance.mockRejectedValue(new Error('cevrimdisi'))
    rpc.getFeeData.mockRejectedValue(new Error('cevrimdisi'))
}
cevrimdisiRpc()

afterEach(() => {
    vi.unstubAllGlobals()
    delete globalThis.chrome
    mesajlar.length = 0
    yanitlar = VARSAYILAN_YANITLAR()
    atsLoad.mockClear()
    zamanlayici.mockClear()
    useTokenBalanceMock.mockClear()
    cevrimdisiRpc()
})
yanitlar = VARSAYILAN_YANITLAR()

async function ciz({ inToken = CAKE, outToken = USDT, amount = 5, swapData = LCX_VERISI, chain = BSC_CHAIN, onCapture, locale = 'en' } = {}) {
    vi.stubGlobal('setInterval', zamanlayici)
    vi.stubGlobal('clearInterval', () => {})
    const stub = installChromeStub({
        currentNetwork: chain,
        active_account: { address: HESAP, key: 'acc1', type: 'hd', derivationPath: "m/44'/60'/0'/0/0" },
    })
    stub.setSendMessage(async (msg) => {
        mesajlar.push(msg)
        // Yanit bir Error ise istek reddedilir (sendMessage firlatir).
        if (msg.type === 'SWAP_QUOTE' || msg.type === 'SWAP') {
            const yanit = siradaki(msg.type === 'SWAP_QUOTE' ? yanitlar.teklif : yanitlar.takas)
            if (yanit instanceof Error) throw yanit
            return yanit
        }
        return {}
    })

    const app = createApp(Swap)
    app.use(createTestPinia())
    app.use(createTestI18n(locale))
    networkStore().currentNetwork = chain
    pageStore().currentPage = 'swap'
    const crypto = cryptoStore()
    crypto.swap.inToken = inToken
    crypto.swap.outToken = outToken

    const holder = captureInstance(app, 'Swap', (instance) => {
        instance.setupState.inTokenAmount = amount
        instance.setupState.swapData = swapData
        onCapture?.(instance.setupState)
    })
    const html = gorunen(await render(app))
    return { html, state: holder.instance.setupState }
}

const swapSayisi = () => mesajlar.filter((m) => m.type === 'SWAP').length
const teklifSayisi = () => mesajlar.filter((m) => m.type === 'SWAP_QUOTE').length
const gonderilenSwap = () => mesajlar.find((m) => m.type === 'SWAP')

// Durumu (islem sonu) taze bir cizimle gosterir: SSR tek seferliktir, bu yuzden islemden sonra elde edilen DEGERLER
// yeni bir ekrana yazilip metin orada olculur.
const gorunum = async (yaz, opts = {}) => (await ciz({ swapData: null, onCapture: yaz, ...opts })).html

describe('Swap.vue (SSR) -- LCX: lcxQuote tasima', () => {
    it('teklif yaniti ekrana yazilir: lcxQuote AYNI nesne (deger esitligi)', async () => {
        const { state } = await ciz({ swapData: null })
        await state.getSwapData()
        expect(state.swapData.routerType).toEqual({ name: 'lcx' })
        expect(state.swapData.lcxQuote).toEqual(LCX_QUOTE)
        expect(state.quoteError).toBeNull()
    })

    it('onayda giden SWAP mesajinda message.lcxQuote AYNI nesnedir; basari ana sayfaya doner', async () => {
        const { state } = await ciz()
        expect(state.isValid()).toBe(true)
        await state.swap()
        expect(swapSayisi()).toBe(1)
        expect(gonderilenSwap().message.lcxQuote).toEqual(LCX_QUOTE)
        expect(pageStore().currentPage).toBe('home')
    })

    it('ATS ucret teklifinin yukunde de lcxQuote var (ATS_SWAP_FEE_QUOTE ayni yukle gider)', async () => {
        const { state } = await ciz()
        await state.refreshAtsOpFee()
        expect(atsLoad).toHaveBeenCalledTimes(1)
        const { kind, payload } = atsLoad.mock.calls[0][0]
        expect(kind).toBe('swap')
        expect(payload.lcxQuote).toEqual(LCX_QUOTE)
        expect(payload).toMatchObject({ chainId: 56, inTokenAddress: CAKE.address, outTokenAddress: USDT.address, amount: '5' })
    })

    it('bugunku EVM yaniti (lcxQuote YOK): SWAP mesajinda ve ATS yukunde lcxQuote alani YOK', async () => {
        const { state } = await ciz({ swapData: TAKAS_VERISI })
        await state.refreshAtsOpFee()
        expect('lcxQuote' in atsLoad.mock.calls[0][0].payload).toBe(false)
        await state.swap()
        expect('lcxQuote' in gonderilenSwap().message).toBe(false)
        expect(pageStore().currentPage).toBe('home')
    })

    it('routerType lcx DEGILSE lcxQuote tasinmaz (baska motorun teklifi LCX gibi gonderilmez)', async () => {
        const { state } = await ciz({ swapData: { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' }, lcxQuote: LCX_QUOTE } })
        await state.refreshAtsOpFee()
        expect('lcxQuote' in atsLoad.mock.calls[0][0].payload).toBe(false)
        await state.swap()
        expect('lcxQuote' in gonderilenSwap().message).toBe(false)
    })

    it('TON: tonQuote mesaji degismedi, lcxQuote alani YOK', async () => {
        const TON_NATIVE = { ...token('ton', '0x0000000000000000000000000000000000000000', 9), chainId: -239 }
        const TON_USDT = { ...token('usdt', 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', 6), chainId: -239 }
        const tonQuote = { router: 'EQRouter', receivedAt: 1 }
        // Sahte TON adresi gecersiz: ekran acilista bakiye okuyamaz ve bunu console.error ile bildirir (beklenen).
        const konsol = vi.spyOn(console, 'error').mockImplementation(() => {})
        const { state } = await ciz({
            chain: TON_CHAIN, inToken: TON_NATIVE, outToken: TON_USDT,
            swapData: { ...TAKAS_VERISI, tonQuote },
        })
        expect(konsol).toHaveBeenCalledWith(expect.stringContaining('okunamadi'), expect.anything())
        konsol.mockRestore()
        // TON bakiyesi bu ortamda okunamaz: onay kapisi acilsin diye bakiye elle yazilir.
        state.inBalance = 1000
        await state.swap()
        const mesaj = gonderilenSwap()
        expect(mesaj).toBeTruthy()
        expect(mesaj.message.tonQuote).toEqual(tonQuote)
        expect('lcxQuote' in mesaj.message).toBe(false)
    })

    // R26.4: teklif, LCX guard'inda anlik goruntuye alinir. Guard'dan SONRAKI ilk await (depo okumasi) sirasinda swapData
    // baska bir (LCX olmayan) teklifle degisse bile LCX yolundaki SWAP ASLA lcxQuote'suz gitmez.
    describe('teklif anlik goruntusu (R26.4)', () => {
        const depoOkumasindaDegistir = (state, yeni) => {
            const get = globalThis.chrome.storage.local.get
            globalThis.chrome.storage.local.get = async (...a) => { state.swapData = yeni; return get(...a) }
        }

        it('swapData guard ile gonderim arasinda LCX olmayan teklife donerse SWAP yine O ANKI lcxQuote ile gider', async () => {
            const { state } = await ciz()
            depoOkumasindaDegistir(state, TAKAS_VERISI)
            await state.swap()
            expect(swapSayisi()).toBe(1)
            expect(gonderilenSwap().message.lcxQuote).toEqual(LCX_QUOTE)
        })

        it('swapData guard ile gonderim arasinda silinirse (null) SWAP yine goruntudeki lcxQuote ile gider, hata firlatmaz', async () => {
            const { state } = await ciz()
            depoOkumasindaDegistir(state, null)
            await state.swap()
            expect(gonderilenSwap().message.lcxQuote).toEqual(LCX_QUOTE)
        })

        it('baska bir LCX teklifiyle degisirse de onay anindaki GORUNEN teklif gider (yeni teklif gizlice yerine gecmez)', async () => {
            const { state } = await ciz()
            depoOkumasindaDegistir(state, YENI_LCX_VERISI)
            await state.swap()
            expect(gonderilenSwap().message.lcxQuote).toEqual(LCX_QUOTE)
            expect(gonderilenSwap().message.lcxQuote.quoteId).toBe('q-1')
        })

        it('LCX olmayan yolda guard devreye girmez: degisen swapData LCX alani EKLEMEZ', async () => {
            const { state } = await ciz({ swapData: TAKAS_VERISI })
            depoOkumasindaDegistir(state, LCX_VERISI)
            await state.swap()
            expect('lcxQuote' in gonderilenSwap().message).toBe(false)
        })
    })

    it('routerType lcx ama lcxQuote YOK: SWAP HIC gonderilmez, "takas servisi yanit vermiyor" yazar, ekranda kalinir', async () => {
        const { state } = await ciz({ swapData: { ...TAKAS_VERISI, routerType: { name: 'lcx' } } })
        await state.swap()
        expect(swapSayisi()).toBe(0)
        expect(pageStore().currentPage).toBe('swap')
        expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.unavailable' })
        const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
        expect(html).toContain(esc(T('swap.lcx.unavailable')))
        // Teklif yenileme dongusu yeniden kurulur (10 sn, degismedi).
        expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
    })
})

describe('Swap.vue (SSR) -- LCX: red (LCX_REFUSED)', () => {
    const red = (lcxCode, lcxDetails) => ({
        error: `LCX reddetti: ${lcxCode}`, code: 'LCX_REFUSED', lcxCode, ...(lcxDetails !== undefined ? { lcxDetails } : {}),
    })

    const DOGRU_METIN = [
        ['off_peg', 'swap.lcx.offPeg'],
        ['below_tolerance', 'swap.lcx.belowTolerance'],
        ['no_reference_rate', 'swap.lcx.noReferenceRate'],
        ['excluded_coin', 'swap.lcx.excluded'],
        ['use_rwa', 'swap.lcx.useStocks'],
        ['off_reference', 'swap.lcx.offReference'],
        ['impact_too_high', 'swap.lcx.impactTooHigh'],
        ['transfer_tax', 'swap.lcx.transferRestricted'],
        ['transfer_blocked', 'swap.lcx.transferRestricted'],
        ['pricing_unreliable', 'swap.lcx.pricingUnreliable'],
        ['not_a_stablecoin', 'swap.lcx.notAStablecoin'],
    ]
    for (const [lcxCode, anahtar] of DOGRU_METIN) {
        it(`${lcxCode} -> ${anahtar} metni gorunur, dugme kapali, teklif temizlenir`, async () => {
            yanitlar.teklif = [red(lcxCode)]
            const { state } = await ciz()
            await state.getSwapData()
            expect(state.quoteError).toBe('lcx')
            expect(state.lcxRefusal.code).toBe(lcxCode)
            expect(state.swapData).toBeNull()
            expect(state.isValid()).toBe(false)
            expect(state.blockReason).toBe('no-quote')
            const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal })
            expect(html).toContain(esc(T(anahtar)))
            // Mevcut kartlarin metinleri CIKMAZ.
            expect(html).not.toContain(esc(T('swap.quoteFailed')))
            expect(html).not.toContain(esc(T('swap.quoteNoRoute')))
        })
    }

    it('LCX reddi sonrasi ATS ucret teklifi ISTENMEZ (reddedilen cift bugunku motorda fiyatlanmaz)', async () => {
        yanitlar.teklif = [red('off_peg')]
        const { state } = await ciz()
        await state.getSwapData()
        await state.refreshAtsOpFee()
        expect(atsLoad).not.toHaveBeenCalled()
    })

    it('insufficient_liquidity + fillsUpTo (ham dize): "en fazla {max}" girdi tokeninin ondaligiyla DOLU', async () => {
        yanitlar.teklif = [red('insufficient_liquidity', { fillsUpTo: '1234500000000000000000' })]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.quoteError).toBe('lcx')
        const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal })
        expect(html).toContain(esc(T('swap.lcx.insufficientLiquidity').replace('{max}', '1234.5 CAKE')))
        expect(html).not.toContain('{max}')
    })

    it('fillsUpTo SAYI da olabilir; ondalik girdi tokeninden gelir (6 ondalikli USDC)', async () => {
        yanitlar.teklif = [red('insufficient_liquidity', { fillsUpTo: 2500000 })]
        const { state } = await ciz({ inToken: USDC6, outToken: USDT })
        await state.getSwapData()
        expect(state.quoteError).toBe('lcx')
        const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal }, { inToken: USDC6, outToken: USDT })
        expect(html).toContain(esc(T('swap.lcx.insufficientLiquidity').replace('{max}', '2.5 USDC')))
    })

    // "En fazla" bir USTSINIRDIR: gosterilen sayi gercek fillsUpTo'dan BUYUK olamaz. Dizge 4 ondaliga YUVARLANMAZ, KIRPILIR
    // (eskiden fmt/toFixed en yakina yuvarliyordu: 1.23456789 -> "1.2346", kullanici onu yazinca yine reddedilirdi).
    const KIRPMA = [
        ['1234567890000000000', 18, '1.2345', '1.2346'],          // besinci ondalik 6: yukari yuvarlanmaz
        ['1999990000000000000', 18, '1.9999', '2'],               // 1.99999 -> 2 olmaz
        ['9999999999999999999999', 18, '9999.9999', '10000'],     // 9999.999999... -> 10000 olmaz
        ['1500000000000000000', 18, '1.5', '1.50'],               // tam ondalik: sondaki sifirlar atilir, deger degismez
        ['3000000000000000000', 18, '3', '3.0'],                  // tam sayi
        ['123400000000000000000', 18, '123.4', '123.40'],
        ['2599999', 6, '2.5999', '2.6'],                          // 6 ondalikli token
    ]
    for (const [ham, ondalik, beklenen, yasak] of KIRPMA) {
        it(`fillsUpTo ${ham} (${ondalik} ondalik) -> "en fazla ${beklenen}": ustsinirdan BUYUK yazilmaz`, async () => {
            const giris = ondalik === 18 ? CAKE : USDC6
            yanitlar.teklif = [red('insufficient_liquidity', { fillsUpTo: ham })]
            const { state } = await ciz({ inToken: giris, outToken: USDT })
            await state.getSwapData()
            expect(state.quoteError).toBe('lcx')
            expect(state.lcxRefusal.max).toBe(`${beklenen} ${giris.symbol.toUpperCase()}`)
            // Gosterilen sayi gercek sinirdan buyuk degil (BigInt ile olculur, ekran dizgesinden degil).
            const [tam, kesir = ''] = beklenen.split('.')
            const birim = BigInt(tam + kesir.padEnd(ondalik, '0'))
            expect(birim <= BigInt(ham)).toBe(true)
            const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal }, { inToken: giris, outToken: USDT })
            expect(html).toContain(esc(T('swap.lcx.insufficientLiquidity').replace('{max}', `${beklenen} ${giris.symbol.toUpperCase()}`)))
            expect(html).not.toContain(`${yasak} ${giris.symbol.toUpperCase()}`)
        })
    }

    it('kirpinca hicbir sey kalmayan kucuk sinir (0.00009) "en fazla 0" demez: "miktar cok buyuk" karti', async () => {
        yanitlar.teklif = [red('insufficient_liquidity', { fillsUpTo: '90000000000000' })]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.quoteError).toBe('amount')
        const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal })
        expect(html).toContain(esc(T('swap.quoteAmountTooLarge')))
        expect(html).not.toContain('{max}')
    })

    it('dev sayilar ussel yazima (1e+21) dusmez: dizge kirpilir', async () => {
        yanitlar.teklif = [red('insufficient_liquidity', { fillsUpTo: '1000000000000000000000000000000000000000' })]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.lcxRefusal.max).toBe('1000000000000000000000 CAKE')
    })

    // Sunucu verisi GUVENILMEZ: gecersiz fillsUpTo ham/bos "{max}" gostermez; mevcut "miktar cok buyuk" kartina duser.
    const GECERSIZ_DETAYLAR = [
        ['detay yok', undefined],
        ['bos nesne', {}],
        ['fillsUpTo yok', { baska: 1 }],
        ['yazi', { fillsUpTo: 'cok' }],
        ['HTML', { fillsUpTo: '<img src=x onerror=alert(1)>' }],
        ['negatif', { fillsUpTo: '-5' }],
        ['sifir', { fillsUpTo: '0' }],
        ['ondalikli', { fillsUpTo: '1.5' }],
        ['null', { fillsUpTo: null }],
        ['nesne', { fillsUpTo: { x: 1 } }],
        ['NaN', { fillsUpTo: NaN }],
        ['detay dizi', ['1000']],
        ['detay yazi', '1000'],
    ]
    for (const [ad, detay] of GECERSIZ_DETAYLAR) {
        it(`insufficient_liquidity, fillsUpTo gecersiz (${ad}): {max} gosterilmez, "miktar cok buyuk" karti`, async () => {
            yanitlar.teklif = [red('insufficient_liquidity', detay)]
            const { state } = await ciz()
            await state.getSwapData()
            expect(state.quoteError).toBe('amount')
            const html = await gorunum((s) => { s.quoteError = state.quoteError })
            expect(html).toContain(esc(T('swap.quoteAmountTooLarge')))
            expect(html).not.toContain('{max}')
            expect(html).not.toContain('onerror')
        })
    }

    it('bilinmeyen lcxCode -> mevcut "teklif alinamadi" karti', async () => {
        yanitlar.teklif = [red('yeni_bir_kod', { fillsUpTo: '5' })]
        const { state } = await ciz()
        const hata = vi.spyOn(console, 'error').mockImplementation(() => {})
        await state.getSwapData()
        hata.mockRestore()
        expect(state.quoteError).toBe('unknown')
        expect(state.swapData).toBeNull()
        const html = await gorunum((s) => { s.quoteError = state.quoteError })
        expect(html).toContain(esc(T('swap.quoteFailed')))
    })

    it('kodsuz { error } -> "teklif alinamadi" ve BASKA MOTOR DENENMEZ (tek SWAP_QUOTE)', async () => {
        yanitlar.teklif = [{ error: 'bir seyler ters gitti' }]
        const { state } = await ciz()
        const hata = vi.spyOn(console, 'error').mockImplementation(() => {})
        await state.getSwapData()
        hata.mockRestore()
        expect(state.quoteError).toBe('unknown')
        expect(teklifSayisi()).toBe(1)
        expect(state.isValid()).toBe(false)
    })

    it('red yeni basarili teklifle temizlenir (kart kalmaz)', async () => {
        yanitlar.teklif = [red('off_peg'), { success: true, data: LCX_VERISI }]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.quoteError).toBe('lcx')
        await state.getSwapData()
        expect(state.quoteError).toBeNull()
        expect(state.swapData.lcxQuote).toEqual(LCX_QUOTE)
        expect(state.isValid()).toBe(true)
    })
})

describe('Swap.vue (SSR) -- LCX: SWAP yaniti', () => {
    const hata = (code, ekstra = {}) => ({ error: code, code, ...ekstra })

    // Bilesen reddi console.error ile kaydeder (beklenen); testin ciktisina stderr sizmasin diye susturulur ve KAYDI olculur.
    let konsol
    beforeEach(() => { konsol = vi.spyOn(console, 'error').mockImplementation(() => {}) })
    afterEach(() => { konsol.mockRestore() })

    for (const kod of ['LCX_REQUOTE', 'LCX_QUOTE_MISMATCH']) {
        it(`${kod} -> yeni SWAP_QUOTE istenir, "fiyat degisti" notu gorunur, ana sayfaya GIDILMEZ`, async () => {
            yanitlar.takas = [hata(kod)]
            yanitlar.teklif = [{ success: true, data: YENI_LCX_VERISI }]
            const { state } = await ciz()
            await state.swap()
            const sira = mesajlar.map((m) => m.type)
            expect(sira.indexOf('SWAP')).toBeGreaterThanOrEqual(0)
            expect(sira.lastIndexOf('SWAP_QUOTE')).toBeGreaterThan(sira.indexOf('SWAP'))
            expect(state.swapData.lcxQuote.quoteId).toBe('q-2')
            expect(pageStore().currentPage).toBe('swap')
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.requoted' })
            // Teklif dongusu 10 sn ile yeniden kurulur (aralik degismedi).
            expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
            // Kullanici YENIDEN onaylar: yeni teklifle ikinci SWAP yeni lcxQuote'u tasir.
            expect(state.isValid()).toBe(true)
            await state.swap()
            const swaplar = mesajlar.filter((m) => m.type === 'SWAP')
            expect(swaplar).toHaveLength(2)
            expect(swaplar[1].message.lcxQuote).toEqual(YENI_LCX_VERISI.lcxQuote)

            const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
            expect(html).toContain(esc(T('swap.lcx.requoted')))
        })
    }

    it('yeniden teklif RED ile donerse "yeni teklif gosterildi" notu KALMAZ (red karti gorunur)', async () => {
        yanitlar.takas = [hata('LCX_REQUOTE')]
        yanitlar.teklif = [{ error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }]
        const { state } = await ciz()
        await state.swap()
        expect(state.lcxNotice).toBeNull()
        expect(state.quoteError).toBe('lcx')
        expect(pageStore().currentPage).toBe('swap')
    })

    const HATA_METNI = [
        ['LCX_TX_MISMATCH', 'swap.lcx.txMismatch'],
        ['LCX_UNAVAILABLE', 'swap.lcx.unavailable'],
        ['INSUFFICIENT_BALANCE', 'transactionStatus.errors.insufficientBalance'],
        ['ONCHAIN_FAILED', 'transactionStatus.errors.onchainFailed'],
    ]
    for (const [kod, anahtar] of HATA_METNI) {
        it(`${kod} -> ${anahtar} metni, ekranda kalinir, YENI SWAP / teklif ISTENMEZ`, async () => {
            yanitlar.takas = [hata(kod)]
            const { state } = await ciz()
            await state.swap()
            expect(pageStore().currentPage).toBe('swap')
            expect(swapSayisi()).toBe(1)
            expect(teklifSayisi()).toBe(0)
            expect(state.lcxNotice).toMatchObject({ key: anahtar })
            expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', kod, '')
            // Teklif dongusu yeniden kurulur.
            expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
            const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
            expect(html).toContain(esc(T(anahtar)))
            expect(html).not.toContain(esc(T('swap.lcx.requoted')))
        })
    }

    // BUILD reddi (LCX ekibinin yaniti, L4a): arka plan imzadan ONCE `LCX_UNAVAILABLE` + `lcxCode` dondurur ve ekran kodu cumleye cevirir.
    // Kural: lcxCode dize degil / yok -> swap.lcx.unavailable; tabloda VAR (insufficient_liquidity haric: {max} build'de deger tasimaz) ->
    // tablodaki cumle; baska her dize -> swap.lcx.refused ("hazirlanamadi, hicbir sey gonderilmedi": sebep uydurulmaz).
    describe('Swap.vue (SSR) -- LCX: build reddi (LCX_UNAVAILABLE + lcxCode)', () => {
        const BUILD_CUMLE = [
            ['below_tolerance', 'swap.lcx.belowTolerance'],
            ['off_reference', 'swap.lcx.offReference'],
            ['off_peg', 'swap.lcx.offPeg'],
            ['no_reference_rate', 'swap.lcx.noReferenceRate'],
            ['no_reference_price', 'swap.lcx.noReferenceRate'],
            ['excluded_coin', 'swap.lcx.excluded'],
            ['excluded', 'swap.lcx.excluded'],
            ['use_rwa', 'swap.lcx.useStocks'],
            ['impact_too_high', 'swap.lcx.impactTooHigh'],
            ['too_large_for_block', 'swap.lcx.tooLargeForBlock'],
            ['transfer_tax', 'swap.lcx.transferRestricted'],
            ['transfer_blocked', 'swap.lcx.transferRestricted'],
            ['pricing_unreliable', 'swap.lcx.pricingUnreliable'],
            ['not_a_stablecoin', 'swap.lcx.notAStablecoin'],
        ]
        // Tabloda olmayan her dize ve Object.prototype uyeleri ('constructor', '__proto__', ...): `in` ya da dogrudan indeks okuma
        // bunlari tablo girdisi sanirdi; yalnizca KENDI anahtarlari sayilir.
        const BUILD_GENEL = ['insufficient_liquidity', 'slippage_mismatch', 'maker_unsupported', 'route_not_executable', 'bad_request', 'bad_recipient',
            'reserve_balance', 'decimals_mismatch', 'decimals_required', 'bad_deadline', 'native_is_a_token', 'bad_tolerance', 'no_route',
            'yeni_bir_kod', '', 'constructor', '__proto__', 'toString', 'hasOwnProperty']
        const DIZE_DEGIL = [5, null, {}, [], true]

        // Ortak sonuc: ekranda kalinir, tek SWAP, yeni teklif yok, teklif dongusu yeniden kurulur; bildirim kodun karsiligidir.
        const reddet = async (govde, anahtar, uclu, opts = {}) => {
            yanitlar.takas = [govde]
            const { state } = await ciz(opts)
            await state.swap()
            expect(pageStore().currentPage).toBe('swap')
            expect(swapSayisi()).toBe(1)
            expect(teklifSayisi()).toBe(0)
            expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
            expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', 'LCX_UNAVAILABLE', uclu)
            expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
            return state
        }
        const gorunenBildirim = (state, opts = {}) => gorunum((s) => { s.lcxNotice = state.lcxNotice }, opts)

        for (const [lcxCode, anahtar] of BUILD_CUMLE) {
            it(`build ${lcxCode} -> ${anahtar} (tablodaki kendi cumlesi)`, async () => {
                const state = await reddet(hata('LCX_UNAVAILABLE', { lcxCode }), anahtar, lcxCode)
                const html = await gorunenBildirim(state)
                expect(html).toContain(esc(T(anahtar)))
                expect(html).not.toContain(esc(T('swap.lcx.refused')))
                expect(html).not.toContain(esc(T('swap.lcx.unavailable')))
            })
        }

        for (const lcxCode of BUILD_GENEL) {
            it(`build ${JSON.stringify(lcxCode)} -> swap.lcx.refused: "{max}" ve "yanit vermiyor" cumlesi YOK`, async () => {
                const state = await reddet(hata('LCX_UNAVAILABLE', { lcxCode }), 'swap.lcx.refused', lcxCode)
                const html = await gorunenBildirim(state)
                expect(html).toContain(esc(T('swap.lcx.refused')))
                expect(html).not.toContain('{max}')
                expect(html).not.toContain(esc(T('swap.lcx.unavailable')))
            })
        }

        it('build insufficient_liquidity + lcxDetails.fillsUpTo -> swap.lcx.refused ({max} build de deger tasimaz, sayi basilmaz)', async () => {
            const govde = hata('LCX_UNAVAILABLE', { lcxCode: 'insufficient_liquidity', lcxDetails: { fillsUpTo: '1000' } })
            const state = await reddet(govde, 'swap.lcx.refused', 'insufficient_liquidity')
            const html = await gorunenBildirim(state)
            expect(html).toContain(esc(T('swap.lcx.refused')))
            expect(html).not.toContain('{max}')
            expect(html).not.toContain(esc(T('swap.lcx.insufficientLiquidity').replace('{max}', '1000')))
        })

        for (const lcxCode of DIZE_DEGIL) {
            it(`build lcxCode dize degil (${JSON.stringify(lcxCode)}) -> swap.lcx.unavailable`, async () => {
                const state = await reddet(hata('LCX_UNAVAILABLE', { lcxCode }), 'swap.lcx.unavailable', lcxCode ?? '')
                const html = await gorunenBildirim(state)
                expect(html).toContain(esc(T('swap.lcx.unavailable')))
                expect(html).not.toContain(esc(T('swap.lcx.refused')))
            })
        }

        it('build lcxCode alani yok -> swap.lcx.unavailable (hizmet yok, kapi kapali, gizli hesap: sebep LCX reddi degil)', async () => {
            const state = await reddet(hata('LCX_UNAVAILABLE'), 'swap.lcx.unavailable', '')
            const html = await gorunenBildirim(state)
            expect(html).toContain(esc(T('swap.lcx.unavailable')))
            expect(html).not.toContain(esc(T('swap.lcx.refused')))
        })

        it('tr: build impact_too_high -> tam diyakritikli Turkce cumle', async () => {
            const state = await reddet(hata('LCX_UNAVAILABLE', { lcxCode: 'impact_too_high' }), 'swap.lcx.impactTooHigh', 'impact_too_high', { locale: 'tr' })
            const html = await gorunenBildirim(state, { locale: 'tr' })
            expect(html).toContain('Bu tutar fiyatı çok fazla oynatır. Daha küçük bir tutar deneyin.')
        })
    })

    // K32.4: BUILD reddi (LCX_UNAVAILABLE + dize lcxCode) ekranda KALIR: ayni cift ve miktar icin 10 sn'lik saglikli ya da basarisiz yenileme onu silmez;
    // cift / miktar degisince, ag / hesap degisince ve yeni onay denemesinde silinir. Dugme KILITLENMEZ. Kalici olmayan bildirimler bugunku gibi silinir.
    // SSR'da izleyiciler calismaz: "cift ya da miktar degisti" burada bilesen durumunu elle degistirip teklif turunu calistirarak olculur (kalici
    // bildirim hesap / mod sayaci + ag + giris + cikis + miktar kimligini tasir, silmeyi yenileme yolu kimlik karsilastirmasiyla yapar).
    describe('Swap.vue (SSR) -- LCX: build reddi ekranda kalir (K32.4)', () => {
        const KALICI = [
            ['transfer_tax', 'swap.lcx.transferRestricted'], ['transfer_blocked', 'swap.lcx.transferRestricted'], ['too_large_for_block', 'swap.lcx.tooLargeForBlock'],
            ['pricing_unreliable', 'swap.lcx.pricingUnreliable'], ['off_peg', 'swap.lcx.offPeg'], ['off_reference', 'swap.lcx.offReference'],
            ['impact_too_high', 'swap.lcx.impactTooHigh'], ['yeni_bir_kod', 'swap.lcx.refused'],
        ]
        // basistan sonra handleLcxSwapResponse startQuoteTimer ile 10 sn'lik donguyu kurar: son kurulan tik.
        const tik = () => zamanlayici.mock.calls.at(-1)
        const saglikli = () => [{ success: true, data: YENI_LCX_VERISI }]
        const redle = async (lcxCode, opts = {}) => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode })]
            const r = await ciz(opts)
            await r.state.swap()
            return r.state
        }

        for (const [lcxCode, anahtar] of KALICI) {
            it(`${lcxCode}: 10 sn tiki saglikli teklifle gelse de ${anahtar} ekranda KALIR; dugme kilitli degil`, async () => {
                const state = await redle(lcxCode)
                expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
                const [tikla, ms] = tik()
                expect(ms).toBe(10000)
                yanitlar.teklif = saglikli()
                await tikla()
                expect(teklifSayisi()).toBe(1)
                expect(state.swapData.lcxQuote.quoteId).toBe('q-2')
                expect(state.quoteError).toBeNull()
                expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
                expect(typeof state.lcxNotice.scope).toBe('string')
                expect(state.isValid()).toBe(true)
                const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
                expect(html).toContain(esc(T(anahtar)))
            })
        }

        it.each([
            ['kodsuz teklif hatasi', { error: 'bir seyler ters gitti' }, 'unknown'],
            ['LCX teklif reddi (LCX_REFUSED off_peg)', { error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }, 'lcx'],
            ['miktar cok buyuk (insufficient_liquidity)', { error: 'LCX reddetti: insufficient_liquidity', code: 'LCX_REFUSED', lcxCode: 'insufficient_liquidity' }, 'amount'],
            ['firlatan teklif istegi (catch dali)', new Error('Extension context invalidated'), 'unknown'],
        ])('BASARISIZ yenileme (%s): build reddi bildirimi yine KALIR', async (_ad, teklif, quoteError) => {
            const state = await redle('transfer_tax')
            yanitlar.teklif = [teklif]
            await tik()[0]()
            expect(state.quoteError).toBe(quoteError)
            expect(state.swapData).toBeNull()
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.transferRestricted', tone: 'error' })
        })

        it.each([
            ['miktar 5 -> 6', (s) => { s.inTokenAmount = 6 }],
            ['miktar yazimi 5 -> "5.0"', (s) => { s.inTokenAmount = '5.0' }],
            ['cikis tokeni USDT -> USDC', () => { cryptoStore().swap.outToken = USDC6 }],
            ['giris tokeni CAKE -> USDC', () => { cryptoStore().swap.inToken = USDC6 }],
            ['ag BSC -> Polygon', () => { networkStore().currentNetwork = supported_chains.find((c) => c.chainId === 137) }],
        ])('%s: ayni cift ve miktar OLMAYAN bir yenileme bildirimi siler', async (_ad, degistir) => {
            const state = await redle('transfer_tax')
            const [tikla] = tik()
            degistir(state)
            yanitlar.teklif = saglikli()
            await tikla()
            expect(state.lcxNotice).toBeNull()
        })

        it.each([
            ['miktar 5 -> 6, basarisiz teklif', (s) => { s.inTokenAmount = 6 }, { error: 'bir seyler ters gitti' }],
            ['miktar 5 -> 6, firlatan teklif istegi', (s) => { s.inTokenAmount = 6 }, new Error('x')],
        ])('%s: bildirim yine silinir', async (_ad, degistir, teklif) => {
            const state = await redle('transfer_tax')
            const [tikla] = tik()
            degistir(state)
            yanitlar.teklif = [teklif]
            await tikla()
            expect(state.lcxNotice).toBeNull()
        })

        it('Swap dugmesi kilitlenmez: red + tik sonrasi ikinci basis yine bir SWAP gonderir (yeni teklifle) ve bildirimi siler', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' }), { success: true, hash: '0xuserop' }]
            const { state } = await ciz()
            await state.swap()
            yanitlar.teklif = saglikli()
            await tik()[0]()
            expect(state.isValid()).toBe(true)
            await state.swap()
            const swaplar = mesajlar.filter((m) => m.type === 'SWAP')
            expect(swaplar).toHaveLength(2)
            expect(swaplar[1].message.lcxQuote.quoteId).toBe('q-2')
            expect(state.lcxNotice).toBeNull()
            expect(pageStore().currentPage).toBe('home')
        })

        it('ayni basis baska bir redle donerse yeni cumle yazilir (eskisi kalmaz)', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' }), hata('LCX_UNAVAILABLE', { lcxCode: 'off_peg' })]
            const { state } = await ciz()
            await state.swap()
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.transferRestricted' })
            await state.swap()
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.offPeg', tone: 'error' })
            expect(swapSayisi()).toBe(2)
            expect(pageStore().currentPage).toBe('swap')
        })

        it('SWAP yaniti beklenirken baslayan teklif (gorunurluk isleyicisi) red yazildiktan SONRA donse de bildirim kalir', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' })]
            const { state } = await ciz()
            const yedek = globalThis.chrome.runtime.sendMessage
            let teklifiSal = null
            let bekleyen = null
            globalThis.chrome.runtime.sendMessage = (msg) => {
                if (msg.type === 'SWAP_QUOTE') return new Promise((coz) => { teklifiSal = () => coz({ success: true, data: YENI_LCX_VERISI }) })
                if (msg.type === 'SWAP') bekleyen = state.getSwapData() // SWAP yaniti donmeden BASLAR
                return yedek(msg)
            }
            await state.swap()
            for (let i = 0; i < 20 && !teklifiSal; i++) await new Promise((r) => setTimeout(r, 1))
            expect(typeof teklifiSal).toBe('function')
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.transferRestricted' })
            teklifiSal()
            await bekleyen
            expect(state.swapData.lcxQuote.quoteId).toBe('q-2')
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.transferRestricted', tone: 'error' })
        })

        it('miktar SWAP yaniti beklenirken degisirse red YAZILMAZ (sebep yeni miktara yapistirilmaz): ekranda kalinir, 10 sn dongusu kurulur', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' })]
            const { state } = await ciz()
            const yedek = globalThis.chrome.runtime.sendMessage
            globalThis.chrome.runtime.sendMessage = (msg) => {
                if (msg.type === 'SWAP') state.inTokenAmount = 6
                return yedek(msg)
            }
            await state.swap()
            expect(state.lcxNotice).toBeNull()
            expect(pageStore().currentPage).toBe('swap')
            expect(swapSayisi()).toBe(1)
            expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
        })

        it('hesap / mod SWAP yaniti beklenirken degisirse (onQuoteScopeChange) red YAZILMAZ: eski hesabin reddi yeni hesabin ekranina yapismaz', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' })]
            const { state } = await ciz()
            const yedek = globalThis.chrome.runtime.sendMessage
            let degisim = null
            globalThis.chrome.runtime.sendMessage = (msg) => {
                if (msg.type === 'SWAP') degisim = state.onQuoteScopeChange()
                return yedek(msg)
            }
            await state.swap()
            await degisim
            expect(state.lcxNotice).toBeNull()
            expect(pageStore().currentPage).toBe('swap')
            expect(swapSayisi()).toBe(1)
        })

        // K44: SWAP yaniti, SWAP gonderilirken ekranda olan islemin yanitidir. Yanit beklenirken (ya da basis sirasinda depo okunurken) hesap / mod, ag, cift ya da
        // miktar degistiyse HICBIR bildirim yazilmaz: kalici build reddi, kisa omurlu hata ("gonderilmedi", bakiye ...) ve "fiyat degisti" ayni kurala baglidir.
        // Kapsam = basis anindaki hesap / mod sayaci + GONDERILEN mesajin ag / cift / miktar alanlari (reddedilen islem ne ise o, mesaj depo okumasindan SONRA kurulur).
        describe('Swap.vue (SSR) -- LCX: bayat SWAP yaniti hicbir bildirim yazmaz (K44)', () => {
            const REDDEDEN_GOVDE = { error: 'LCX reddetti: use_rwa', code: 'LCX_REFUSED', lcxCode: 'use_rwa' }
            // yanitta: SWAP gonderilirken (yanit beklenirken) calisir; depoda: basisin depo okumasi (swap_slippage / active_account) sirasinda calisir.
            // Ikisi de ekran durumunu elle degistirir (SSR'da izleyiciler calismaz); donus: basis tamamlandiktan sonraki durum.
            const basis = async (govde, { yanitta, depoda, ...opts } = {}) => {
                yanitlar.takas = [govde]
                const r = await ciz(opts)
                const yedek = globalThis.chrome.runtime.sendMessage
                globalThis.chrome.runtime.sendMessage = async (msg) => {
                    if (msg.type === 'SWAP') await yanitta?.(r.state)
                    return yedek(msg)
                }
                if (depoda) {
                    const asil = globalThis.chrome.storage.local.get
                    let ilk = true
                    globalThis.chrome.storage.local.get = async (...a) => {
                        if (ilk) { ilk = false; await depoda(r.state) }
                        return asil(...a)
                    }
                }
                await r.state.swap()
                // Isleyici yolu tamamlandi: yutulan bir hata (swap error) bildirimin yazilmamasinin sebebi olamaz.
                expect(konsol.mock.calls.filter((c) => c[0] === 'swap error')).toEqual([])
                return r.state
            }
            const gidenCikis = () => gonderilenSwap().message.outTokenAddress
            const BAYAT_GOVDE = [
                ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' })],
                ['LCX_UNAVAILABLE (lcxCode yok)', hata('LCX_UNAVAILABLE')],
                ['LCX_UNAVAILABLE + lcxCode 5', hata('LCX_UNAVAILABLE', { lcxCode: 5 })],
                ['INSUFFICIENT_BALANCE', hata('INSUFFICIENT_BALANCE')],
                ['ONCHAIN_FAILED', hata('ONCHAIN_FAILED')],
                ['LCX_REQUOTE ("fiyat degisti")', hata('LCX_REQUOTE')],
                ['LCX_QUOTE_MISMATCH ("fiyat degisti")', hata('LCX_QUOTE_MISMATCH')],
                ['build reddi (LCX_UNAVAILABLE + transfer_tax)', hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' })],
                ['LCX_REFUSED (use_rwa)', REDDEDEN_GOVDE],
            ]
            const BAYAT_DEGISIM = [
                ['hesap / mod (onQuoteScopeChange)', (s) => s.onQuoteScopeChange()],
                ['miktar 5 -> 6', (s) => { s.inTokenAmount = 6 }],
                ['cikis tokeni USDT -> USDC', () => { cryptoStore().swap.outToken = USDC6 }],
                ['ag BSC -> Polygon', () => { networkStore().currentNetwork = supported_chains.find((c) => c.chainId === 137) }],
            ]

            describe.each(BAYAT_GOVDE)('yanit %s', (_ad, govde) => {
                it.each(BAYAT_DEGISIM)('yanit beklenirken %s degisirse bildirim YAZILMAZ: ekranda kalinir, tek SWAP', async (_d, degistir) => {
                    const state = await basis(govde, { yanitta: degistir })
                    expect(state.lcxNotice).toBeNull()
                    expect(pageStore().currentPage).toBe('swap')
                    expect(swapSayisi()).toBe(1)
                })
            })

            it('kontrol: degisim yanit beklenirken geri alinirsa (miktar 5 -> 6 -> 5) yanit AYNI isleme aittir: bildirim yazilir', async () => {
                const kisa = await basis(hata('LCX_TX_MISMATCH', { field: 'recipient' }), { yanitta: (s) => { s.inTokenAmount = 6; s.inTokenAmount = 5 } })
                expect(kisa.lcxNotice).toMatchObject({ key: 'swap.lcx.txMismatch', tone: 'error' })
                expect(kisa.lcxNotice.scope).toBeUndefined()
                const kalici = await basis(REDDEDEN_GOVDE, { yanitta: (s) => { s.inTokenAmount = 6; s.inTokenAmount = 5 } })
                expect(kalici.lcxNotice).toMatchObject({ key: 'swap.lcx.useStocks', tone: 'error' })
                expect(typeof kalici.lcxNotice.scope).toBe('string')
            })

            it('kapsam verilmezse (basis kapsami yok) HICBIR bildirim yazilmaz: kapali-basarisiz', async () => {
                const { state } = await ciz()
                expect(await state.handleLcxSwapResponse(hata('LCX_TX_MISMATCH', { field: 'recipient' }))).toBe(true)
                expect(await state.handleLcxSwapResponse(REDDEDEN_GOVDE)).toBe(true)
                expect(state.lcxNotice).toBeNull()
            })

            // Depo okumasi (await) basis kapsami alindiktan SONRA biter ve mesaj ondan sonra kurulur: kapsam mesajdan okunmali.
            describe('basis kapsami GONDERILEN mesajdan kurulur (depo okumasi sirasinda degisim)', () => {
                it.each([
                    ['LCX_REFUSED (use_rwa)', REDDEDEN_GOVDE, 'swap.lcx.useStocks', true],
                    ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' }), 'swap.lcx.txMismatch', false],
                ])('%s: cift depo okumasi sirasinda degisir ve KALIR: reddedilen islem ekrandaki islemdir, bildirim yazilir', async (_ad, govde, anahtar, kalici) => {
                    const state = await basis(govde, { depoda: () => { cryptoStore().swap.outToken = USDC6 } })
                    expect(gidenCikis()).toBe(USDC6.address)
                    expect(cryptoStore().swap.outToken.address).toBe(USDC6.address)
                    expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
                    expect(typeof state.lcxNotice.scope).toBe(kalici ? 'string' : 'undefined')
                    expect(pageStore().currentPage).toBe('swap')
                })

                it.each([
                    ['LCX_REFUSED (use_rwa)', REDDEDEN_GOVDE],
                    ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' })],
                ])('%s: cift depo okumasi sirasinda degisir, yanit beklenirken GERI doner: reddedilen islem ekrandaki islem DEGIL, bildirim YAZILMAZ', async (_ad, govde) => {
                    const state = await basis(govde, {
                        depoda: () => { cryptoStore().swap.outToken = USDC6 },
                        yanitta: () => { cryptoStore().swap.outToken = USDT },
                    })
                    expect(gidenCikis()).toBe(USDC6.address)
                    expect(cryptoStore().swap.outToken.address).toBe(USDT.address)
                    expect(state.lcxNotice).toBeNull()
                    expect(pageStore().currentPage).toBe('swap')
                })

                it('miktar depo okumasi sirasinda 5 -> 6 olur ve KALIR: giden miktar 6, bildirim yazilir; yanit beklenirken 5e donerse yazilmaz', async () => {
                    const kalir = await basis(REDDEDEN_GOVDE, { depoda: (s) => { s.inTokenAmount = 6 } })
                    expect(gonderilenSwap().message.amount).toBe('6')
                    expect(kalir.lcxNotice).toMatchObject({ key: 'swap.lcx.useStocks', tone: 'error' })
                    mesajlar.length = 0
                    const doner = await basis(REDDEDEN_GOVDE, { depoda: (s) => { s.inTokenAmount = 6 }, yanitta: (s) => { s.inTokenAmount = 5 } })
                    expect(gonderilenSwap().message.amount).toBe('6')
                    expect(doner.lcxNotice).toBeNull()
                })

                it.each([
                    ['LCX_REFUSED (use_rwa)', REDDEDEN_GOVDE],
                    ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' })],
                ])('%s: hesap / mod depo okumasi sirasinda degisirse bildirim YAZILMAZ (hesap sayaci basis anindadir)', async (_ad, govde) => {
                    const state = await basis(govde, { depoda: (s) => s.onQuoteScopeChange() })
                    expect(swapSayisi()).toBe(1)
                    expect(state.lcxNotice).toBeNull()
                    expect(pageStore().currentPage).toBe('swap')
                })
            })
        })

        // KALICI OLMAYAN bildirimler bugunku gibi: scope tasimaz ve saglikli yenileme siler.
        it.each([
            ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' }), 'swap.lcx.txMismatch'],
            ['INSUFFICIENT_BALANCE', hata('INSUFFICIENT_BALANCE'), 'transactionStatus.errors.insufficientBalance'],
            ['ONCHAIN_FAILED', hata('ONCHAIN_FAILED'), 'transactionStatus.errors.onchainFailed'],
            ['LCX_UNAVAILABLE (lcxCode yok)', hata('LCX_UNAVAILABLE'), 'swap.lcx.unavailable'],
            ['LCX_UNAVAILABLE + lcxCode 5', hata('LCX_UNAVAILABLE', { lcxCode: 5 }), 'swap.lcx.unavailable'],
            ['LCX_UNAVAILABLE + lcxCode null', hata('LCX_UNAVAILABLE', { lcxCode: null }), 'swap.lcx.unavailable'],
            ['LCX_UNAVAILABLE + lcxCode {}', hata('LCX_UNAVAILABLE', { lcxCode: {} }), 'swap.lcx.unavailable'],
        ])('kalici DEGIL: %s bildirimi scope tasimaz ve 10 sn tikinda silinir (bugunku davranis)', async (_ad, govde, anahtar) => {
            yanitlar.takas = [govde]
            const { state } = await ciz()
            await state.swap()
            expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
            expect(state.lcxNotice.scope).toBeUndefined()
            yanitlar.teklif = saglikli()
            await tik()[0]()
            expect(state.lcxNotice).toBeNull()
        })

        it('kalici DEGIL: "teklif yok" bildirimi (lcx motoru ama lcxQuote yok; SWAP hic gitmez) ve "fiyat degisti" tikta silinir', async () => {
            const a = await ciz({ swapData: { ...TAKAS_VERISI, routerType: { name: 'lcx' } } })
            await a.state.swap()
            expect(swapSayisi()).toBe(0)
            expect(a.state.lcxNotice).toMatchObject({ key: 'swap.lcx.unavailable' })
            expect(a.state.lcxNotice.scope).toBeUndefined()
            yanitlar.teklif = saglikli()
            await tik()[0]()
            expect(a.state.lcxNotice).toBeNull()
            yanitlar.takas = [hata('LCX_REQUOTE')]
            yanitlar.teklif = saglikli()
            const b = await ciz()
            await b.state.swap()
            expect(b.state.lcxNotice).toMatchObject({ key: 'swap.lcx.requoted', tone: 'requote' })
            expect(b.state.lcxNotice.scope).toBeUndefined()
            await tik()[0]()
            expect(b.state.lcxNotice).toBeNull()
        })
    })

    // K32.5: SWAP yaniti `LCX_REFUSED` (genel takasta bir taraf LCX hissesi: arka plan kart acmadan ve imzadan ONCE `use_rwa` ile reddeder). Eskiden
    // ekran bunu bir ekran kodu saymaz, kullaniciyi cumlesiz ana sayfaya gonderirdi. Simdi build reddi gibi: ekranda kalinir, kodun cumlesi tablodan
    // (kendi anahtarlariyla) okunur, ayni omur (K32.4). Teklif LCX'ten olmasa da calisir (gercek yol: baska motorun teklifi ekranda).
    describe('Swap.vue (SSR) -- LCX: SWAP yaniti LCX_REFUSED (K32.5)', () => {
        const redGovde = (lcxCode, ekstra = {}) => ({ error: `LCX reddetti: ${lcxCode}`, code: 'LCX_REFUSED', lcxCode, ...ekstra })
        const tik = () => zamanlayici.mock.calls.at(-1)
        const BASKA_MOTOR = { swapData: { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' } } }
        const MOTORLAR = [['LCX teklifi ekranda', {}], ['baska motorun teklifi ekranda', BASKA_MOTOR]]
        const CUMLE = [
            ['use_rwa', 'swap.lcx.useStocks'], ['off_peg', 'swap.lcx.offPeg'], ['transfer_tax', 'swap.lcx.transferRestricted'], ['impact_too_high', 'swap.lcx.impactTooHigh'],
            ['insufficient_liquidity', 'swap.lcx.refused'], ['yeni_bir_kod', 'swap.lcx.refused'], ['', 'swap.lcx.refused'],
            ['constructor', 'swap.lcx.refused'], ['__proto__', 'swap.lcx.refused'], ['toString', 'swap.lcx.refused'], ['hasOwnProperty', 'swap.lcx.refused'],
        ]
        const DIZE_DEGIL = [undefined, 5, null, {}, [], true]

        for (const [motor, opts] of MOTORLAR) {
            for (const [lcxCode, anahtar] of CUMLE) {
                it(`${motor}: LCX_REFUSED + ${JSON.stringify(lcxCode)} -> ${anahtar}; ekranda kalinir, tek SWAP, yeni teklif yok`, async () => {
                    yanitlar.takas = [redGovde(lcxCode)]
                    const { state } = await ciz(opts)
                    await state.swap()
                    expect(pageStore().currentPage).toBe('swap')
                    expect(swapSayisi()).toBe(1)
                    expect(teklifSayisi()).toBe(0)
                    expect(state.lcxNotice).toMatchObject({ key: anahtar, tone: 'error' })
                    expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', 'LCX_REFUSED', lcxCode)
                    expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
                    const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
                    expect(html).toContain(esc(T(anahtar)))
                    expect(html).not.toContain('{max}')
                })
            }

            for (const lcxCode of DIZE_DEGIL) {
                it(`${motor}: LCX_REFUSED + lcxCode ${lcxCode === undefined ? 'yok' : JSON.stringify(lcxCode)} -> swap.lcx.unavailable`, async () => {
                    yanitlar.takas = [{ error: 'LCX reddetti', code: 'LCX_REFUSED', ...(lcxCode === undefined ? {} : { lcxCode }) }]
                    const { state } = await ciz(opts)
                    await state.swap()
                    expect(pageStore().currentPage).toBe('swap')
                    expect(swapSayisi()).toBe(1)
                    expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.unavailable', tone: 'error' })
                    expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', 'LCX_REFUSED', lcxCode ?? '')
                    // K32.5 omru: lcxCode yok / dize degil de olsa LCX_REFUSED bildirimi KALICIDIR (ayni cift ve miktarda saglikli tik silmez)
                    yanitlar.teklif = [{ success: true, data: opts.swapData ? { ...opts.swapData, expectedOutput: '4.8' } : YENI_LCX_VERISI }]
                    await tik()[0]()
                    expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.unavailable', tone: 'error' })
                    expect(typeof state.lcxNotice.scope).toBe('string')
                })
            }
        }

        it('omur K32.4 ile ayni: baska motorun saglikli yenilemesi use_rwa cumlesini silmez; yeni basis siler', async () => {
            yanitlar.takas = [redGovde('use_rwa'), { success: true, hash: '0xuserop' }]
            const { state } = await ciz(BASKA_MOTOR)
            await state.swap()
            yanitlar.teklif = [{ success: true, data: { ...BASKA_MOTOR.swapData, expectedOutput: '4.8' } }]
            await tik()[0]()
            expect(state.swapData.routerType.name).toBe('pancakeswap')
            expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.useStocks', tone: 'error' })
            await state.swap()
            expect(state.lcxNotice).toBeNull()
            expect(pageStore().currentPage).toBe('home')
        })

        it('bugunku yol korunur: baska motor + LCX_UNAVAILABLE + lcxCode ve kodsuz hata ana sayfaya gider; STOCK_GATE metni kapi yoluna; success: true basaridir', async () => {
            yanitlar.takas = [hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' })]
            const a = await ciz(BASKA_MOTOR)
            await a.state.swap()
            expect(pageStore().currentPage).toBe('home')
            expect(a.state.lcxNotice).toBeNull()
            expect(konsol.mock.calls.filter((c) => c[0] === 'LCX takas reddedildi:')).toEqual([])
            yanitlar.takas = [{ error: 'Insufficient balance.' }]
            const b = await ciz(BASKA_MOTOR)
            await b.state.swap()
            expect(pageStore().currentPage).toBe('home')
            expect(b.state.lcxNotice).toBeNull()
            yanitlar.takas = [{ error: 'STOCK_GATE:IP_COUNTRY_ISSUER', code: 'LCX_REFUSED', lcxCode: 'use_rwa' }]
            const c = await ciz()
            await c.state.swap()
            expect(pageStore().currentPage).toBe('swap')
            expect(c.state.lcxNotice).toBeNull()
            expect(konsol.mock.calls.filter((x) => x[0] === 'LCX takas reddedildi:')).toEqual([])
            yanitlar.takas = [{ success: true, hash: '0x1', code: 'LCX_REFUSED', lcxCode: 'use_rwa' }]
            const d = await ciz()
            await d.state.swap()
            expect(pageStore().currentPage).toBe('home')
            expect(d.state.lcxNotice).toBeNull()
        })
    })

    // K38.3: ekran SWAP yaniti beklenirken KAPANDIYSA (onUnmounted swapUnmounted bayragini yazar) gec gelen yanit teklif zamanlayicisini YENIDEN
    // KURMAZ: kurulsaydi aralik kaldirilmis bilesende popup kapanana dek calisirdi. SSR'da onUnmounted calismaz: bayrak SWAP mesaji giderken bilesen
    // durumundan elle yazilir (kapanis ani); onUnmounted'in onu yazdigi 'kaynak kilitleri'nde olculur.
    describe('Swap.vue (SSR) -- LCX: kapanan ekranda teklif zamanlayicisi yeniden kurulmaz (K38.3)', () => {
        const BASKA_MOTOR = { swapData: { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' } } }
        const kapatarakBas = async (yanit, opts) => {
            yanitlar.takas = [yanit]
            const { state } = await ciz(opts)
            const yedek = globalThis.chrome.runtime.sendMessage
            globalThis.chrome.runtime.sendMessage = (msg) => {
                // SWAP gittigi anda ekran kapanir; o ana dek kurulan aralik sayilmaz.
                if (msg.type === 'SWAP') { state.swapUnmounted = true; zamanlayici.mockClear() }
                return yedek(msg)
            }
            await state.swap()
            return state
        }

        it.each([
            ['build reddi (LCX_UNAVAILABLE + transfer_tax)', hata('LCX_UNAVAILABLE', { lcxCode: 'transfer_tax' }), {}],
            ['LCX_REFUSED use_rwa (baska motorun teklifi)', { error: 'LCX reddetti: use_rwa', code: 'LCX_REFUSED', lcxCode: 'use_rwa' }, BASKA_MOTOR],
            ['LCX_TX_MISMATCH', hata('LCX_TX_MISMATCH', { field: 'recipient' }), {}],
            ['LCX_REQUOTE (yeni teklif istenir)', hata('LCX_REQUOTE'), {}],
            ['ilk alim kapisi reddi (STOCK_GATE)', { error: 'STOCK_GATE:IP_COUNTRY_ISSUER' }, {}],
        ])('%s: yanit ekran kapandiktan SONRA gelirse aralik YENIDEN KURULMAZ', async (_ad, yanit, opts) => {
            await kapatarakBas(yanit, opts)
            expect(swapSayisi()).toBe(1)
            expect(pageStore().currentPage).toBe('swap')
            expect(zamanlayici).not.toHaveBeenCalled()
        })

        it('bekci: bayrak false iken startQuoteTimer 10 sn araligini kurar; bayrak true iken (kapanan ekran) HICBIR aralik kurmaz', async () => {
            const acik = await ciz()
            expect(acik.state.swapUnmounted).toBe(false)
            zamanlayici.mockClear()
            acik.state.startQuoteTimer()
            expect(zamanlayici).toHaveBeenCalledTimes(1)
            expect(zamanlayici).toHaveBeenLastCalledWith(expect.any(Function), 10000)
            const kapali = await ciz()
            zamanlayici.mockClear()
            kapali.state.swapUnmounted = true
            kapali.state.startQuoteTimer()
            expect(zamanlayici).not.toHaveBeenCalled()
        })
    })

    it('LCX_TX_MISMATCH yaniti `field` tasir: ekranda ham alan adi YAZILMAZ', async () => {
        yanitlar.takas = [hata('LCX_TX_MISMATCH', { field: 'recipient' })]
        const { state } = await ciz()
        await state.swap()
        expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', 'LCX_TX_MISMATCH', 'recipient') // alan adi yalniz kayitta
        const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
        expect(html).toContain(esc(T('swap.lcx.txMismatch')))
        expect(html).not.toContain('recipient')
    })

    // M3: LCX DISI bir ret (ATS ucreti onaylanan tavani asti, sponsor reddi, kilitli cuzdan...) arka planda islem kartina
    // 'error' olarak ZATEN yazildi; bugunku yol bu durumda ana sayfaya gider (kart orada). LCX yolu da ayni davranir:
    // "teklif alinamadi" deyip ekranda tutmak kullaniciyi yanlis bir sebeple ve kartin uzaginda birakirdi. BASKA MOTOR DENENMEZ.
    const LCX_DISI_RETLER = [
        ['kodsuz { error } (ATS ucreti onaylanan tutari asti)', { error: 'ATS ucreti onaylanan tutari asti (2 > 1)' }],
        ['kodsuz { error } (kilitli cuzdan)', { error: 'Wallet is locked' }],
        ['tanimsiz kodlu hata (SWAP_USEROP_FAILED)', hata('SWAP_USEROP_FAILED')],
    ]
    for (const [ad, yanit] of LCX_DISI_RETLER) {
        it(`${ad}: bugunku yol gibi ANA SAYFAYA gidilir (kart orada), LCX bildirimi YOK, yeni SWAP / teklif istenmez`, async () => {
            yanitlar.takas = [yanit]
            const { state } = await ciz()
            const onceTeklif = teklifSayisi()
            await state.swap()
            expect(pageStore().currentPage).toBe('home')
            expect(state.lcxNotice).toBeNull()
            expect(swapSayisi()).toBe(1)
            expect(teklifSayisi()).toBe(onceTeklif)
            expect(konsol.mock.calls.filter((c) => c[0] === 'LCX takas reddedildi:')).toEqual([])
            const html = await gorunum((s) => { s.lcxNotice = state.lcxNotice })
            expect(html).not.toContain(esc(T('swap.quoteFailed')))
            expect(html).not.toContain(esc(String(yanit.error)))
        })
    }

    it('LCX yurutme kodlarinin HEPSI (calls.js LCX_EXEC_CODES + LCX_SHARED_CODES) ekranda kalir; listede olmayan kod ana sayfaya gider', async () => {
        for (const kod of [...LCX_EXEC_CODES, ...LCX_SHARED_CODES]) {
            yanitlar = VARSAYILAN_YANITLAR()
            yanitlar.takas = [hata(kod)]
            yanitlar.teklif = [{ success: true, data: YENI_LCX_VERISI }]
            const { state } = await ciz()
            await state.swap()
            expect(pageStore().currentPage, kod).toBe('swap')
            expect(state.lcxNotice, kod).not.toBeNull()
        }
    })

    it('ilk alim kapisi reddi (STOCK_GATE) LCX hatasi sayilmaz: ekranda kalinir, bildirim YOK (kapi bandi yenilenir)', async () => {
        yanitlar.takas = [{ error: 'STOCK_GATE:IP_COUNTRY_ISSUER' }]
        const { state } = await ciz()
        await state.swap()
        expect(pageStore().currentPage).toBe('swap')
        expect(state.lcxNotice).toBeNull()
        expect(swapSayisi()).toBe(1)
        expect(konsol).not.toHaveBeenCalled() // kapi reddi LCX hatasi olarak kaydedilmez
    })

    it('belirsiz sonuc (unverified) bugunku gibi ana sayfaya gider (islem karti orada)', async () => {
        yanitlar.takas = [{ error: 'unverified', unverified: true }]
        const { state } = await ciz()
        await state.swap()
        expect(pageStore().currentPage).toBe('home')
        expect(state.lcxNotice).toBeNull()
        expect(konsol).not.toHaveBeenCalled()
    })

    it('yeni bir onay denemesi onceki bildirimi temizler', async () => {
        yanitlar.takas = [hata('LCX_UNAVAILABLE'), { success: true, hash: '0xuserop' }]
        const { state } = await ciz()
        await state.swap()
        expect(state.lcxNotice).not.toBeNull()
        expect(konsol).toHaveBeenCalledWith('LCX takas reddedildi:', 'LCX_UNAVAILABLE', '')
        await state.swap()
        expect(state.lcxNotice).toBeNull()
        expect(pageStore().currentPage).toBe('home')
    })

    it('LCX DISI yolda (lcxQuote yok) hata yaniti bugunku davranis: ana sayfa, bildirim YOK', async () => {
        yanitlar.takas = [{ error: 'Insufficient balance.' }]
        const { state } = await ciz({ swapData: TAKAS_VERISI })
        await state.swap()
        expect(pageStore().currentPage).toBe('home')
        expect(state.lcxNotice).toBeNull()
    })
})

// M1: LCX teklifi gaz tahmini tasimayabilir (`gasEstimateWei` null -> mapQuote totalCost null; uydurma sayi yazilmaz). Native gaz
// uyarisi bunu 0 sayarsa uyari kaybolur. Spec 3: null ise bugunku SWAP_GAS_FALLBACK -- swapReserve'in teklif yokken kullandigi
// sabitle AYNI (SWAP_GAS_FALLBACK x gaz fiyati). Teklif tahmin tasiyorsa (bugunku motor her zaman tasir) gaz fiyati OKUNMAZ.
describe('Swap.vue (SSR) -- LCX: teklif gaz tahmini tasimiyorsa native gaz uyarisi kaybolmaz (M1)', () => {
    const GWEI5 = 5_000_000_000n
    const yedekMaliyet = Number(BigInt(SWAP_GAS_FALLBACK) * GWEI5) / 1e18 // 0.0015
    const gazli = (totalCost) => ({
        ...LCX_VERISI,
        estimatedGasFee: { totalCost, totalCostFormatted: totalCost === null ? null : `${totalCost} BNB`, totalCostUSD: null, gasType: 'Estimated' },
    })
    // Cizim de teklif isteyebilir (onMounted -> onServerPrefetch); olcum yalniz asagidaki getSwapData turundan.
    const teklifTuru = async ({ teklif, bakiyeWei }) => {
        rpc.getBalance.mockReset()
        rpc.getFeeData.mockReset()
        rpc.getBalance.mockResolvedValue(bakiyeWei)
        rpc.getFeeData.mockResolvedValue({ maxFeePerGas: GWEI5, gasPrice: GWEI5 })
        yanitlar.teklif = [{ success: true, data: teklif }]
        const { state } = await ciz()
        rpc.getFeeData.mockClear()
        await state.getSwapData()
        return state
    }

    it(`totalCost null, ERC-20 girdi, native bakiye 0.001 < SWAP_GAS_FALLBACK x 5 gwei (${yedekMaliyet}): uyari GORUNUR`, async () => {
        expect(yedekMaliyet).toBe(0.0015)
        const state = await teklifTuru({ teklif: gazli(null), bakiyeWei: 1_000_000_000_000_000n })
        expect(rpc.getFeeData).toHaveBeenCalledTimes(1)
        expect(state.evmInsufficientGas).toBe(true)
        expect(state.swapData.routerType.name).toBe('lcx')
        expect(state.quoteError).toBeNull()
    })

    it('totalCost null ama native bakiye yedek maliyetin ustunde (0.002): uyari yok', async () => {
        const state = await teklifTuru({ teklif: gazli(null), bakiyeWei: 2_000_000_000_000_000n })
        expect(rpc.getFeeData).toHaveBeenCalledTimes(1)
        expect(state.evmInsufficientGas).toBe(false)
    })

    it('teklif gaz tahmini tasiyorsa gaz fiyati OKUNMAZ ve teklifinki kullanilir (davranis degismedi)', async () => {
        const az = await teklifTuru({ teklif: gazli('0.0001'), bakiyeWei: 1_000_000_000_000_000n })
        expect(rpc.getFeeData).not.toHaveBeenCalled()
        expect(az.evmInsufficientGas).toBe(false)
        const cok = await teklifTuru({ teklif: gazli('0.002'), bakiyeWei: 1_000_000_000_000_000n })
        expect(rpc.getFeeData).not.toHaveBeenCalled()
        expect(cok.evmInsufficientGas).toBe(true)
    })

    it('gaz fiyati okunamazsa teklif DUSMEZ ("teklif alinamadi" yok); uyari bugunku gibi cizilmez', async () => {
        rpc.getBalance.mockReset()
        rpc.getFeeData.mockReset()
        rpc.getBalance.mockResolvedValue(1_000_000_000_000_000n)
        rpc.getFeeData.mockRejectedValue(new Error('rpc down'))
        yanitlar.teklif = [{ success: true, data: gazli(null) }]
        const uyari = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
            const { state } = await ciz()
            await state.getSwapData()
            expect(state.quoteError).toBeNull()
            expect(state.swapData.routerType.name).toBe('lcx')
            expect(state.evmInsufficientGas).toBe(false)
        } finally {
            uyari.mockRestore()
        }
    })
})

// R26.3: onay sonrasi bildirim (lcxNotice) eski teklife aittir. Yeni teklif sonucu gelince (basari ya da hata karti) silinir:
// "fiyat degisti" karti bir red kartinin ustunde, hata bildirimi de saglikli bir yenilemeden sonra KALMAZ.
describe('Swap.vue (SSR) -- LCX: bildirim ve red durumu yeni teklifle temizlenir (R26)', () => {
    const FIYAT_DEGISTI = () => ({ key: 'swap.lcx.requoted', tone: 'requote' })
    const HATA_BILDIRIMI = () => ({ key: 'swap.lcx.unavailable', tone: 'error' })
    let konsol
    beforeEach(() => { konsol = vi.spyOn(console, 'error').mockImplementation(() => {}) })
    afterEach(() => { konsol.mockRestore() })

    it('saglikli yenileme (basarili teklif) "fiyat degisti" bildirimini siler', async () => {
        const { state } = await ciz({ onCapture: (s) => { s.lcxNotice = FIYAT_DEGISTI() } })
        expect(state.lcxNotice).not.toBeNull()
        await state.getSwapData()
        expect(state.swapData.lcxQuote).toEqual(LCX_QUOTE)
        expect(state.lcxNotice).toBeNull()
    })

    it('hata bildirimi saglikli yenilemeden sonra KALMAZ: SWAP LCX_UNAVAILABLE -> bildirim; sonraki basarili teklif -> yok', async () => {
        yanitlar.takas = [{ error: 'LCX_UNAVAILABLE', code: 'LCX_UNAVAILABLE' }]
        const { state } = await ciz()
        await state.swap()
        expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.unavailable' })
        await state.getSwapData()
        expect(state.lcxNotice).toBeNull()
    })

    it('LCX reddi bildirimi siler: "fiyat degisti" karti red kartinin ustunde durmaz', async () => {
        yanitlar.teklif = [{ error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }]
        const { state } = await ciz({ onCapture: (s) => { s.lcxNotice = FIYAT_DEGISTI() } })
        await state.getSwapData()
        expect(state.quoteError).toBe('lcx')
        expect(state.lcxNotice).toBeNull()
        const html = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal; s.lcxNotice = state.lcxNotice })
        expect(html).toContain(esc(T('swap.lcx.offPeg')))
        expect(html).not.toContain(esc(T('swap.lcx.requoted')))
    })

    it('baska her teklif hatasi (miktar cok buyuk / bilinmeyen / kodsuz) da bildirimi siler', async () => {
        for (const yanit of [
            { error: 'LCX reddetti: insufficient_liquidity', code: 'LCX_REFUSED', lcxCode: 'insufficient_liquidity' }, // 'amount'
            { error: 'LCX reddetti: yeni_kod', code: 'LCX_REFUSED', lcxCode: 'yeni_kod' },                              // 'unknown'
            { error: 'bir seyler ters gitti' },                                                                         // 'unknown'
        ]) {
            yanitlar.teklif = [yanit]
            const { state } = await ciz({ onCapture: (s) => { s.lcxNotice = HATA_BILDIRIMI() } })
            await state.getSwapData()
            expect(state.quoteError).not.toBeNull()
            expect(state.lcxNotice, JSON.stringify(yanit)).toBeNull()
        }
    })

    it('teklif istegi firlatirsa (catch dali, "unknown") bildirim de silinir', async () => {
        yanitlar.teklif = [new Error('Extension context invalidated')]
        const { state } = await ciz({ onCapture: (s) => { s.lcxNotice = FIYAT_DEGISTI() } })
        await state.getSwapData()
        expect(state.quoteError).toBe('unknown')
        expect(state.lcxNotice).toBeNull()
        expect(konsol).toHaveBeenCalled() // catch dali hatayi kaydeder
    })

    it('yeniden teklif akisi: "fiyat degisti" yeni teklifin ARDINDAN yazilir (getSwapData onu silmez)', async () => {
        yanitlar.takas = [{ error: 'LCX_REQUOTE', code: 'LCX_REQUOTE' }]
        yanitlar.teklif = [{ success: true, data: YENI_LCX_VERISI }]
        const { state } = await ciz()
        await state.swap()
        expect(state.lcxNotice).toMatchObject({ key: 'swap.lcx.requoted' })
        expect(state.swapData.lcxQuote.quoteId).toBe('q-2')
    })

    // lcxRefusal, quoteError ile birlikte temizlenir (yoksa bayat red verisi ATS ucret teklifini sessizce kilitler).
    it('teklif icin miktar bosaltilinca (getSwapData erken donusu) red ve quoteError birlikte temizlenir', async () => {
        yanitlar.teklif = [{ error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.lcxRefusal).toMatchObject({ code: 'off_peg' })
        expect(state.quoteError).toBe('lcx')

        state.inTokenAmount = ''
        await state.getSwapData()
        expect(state.quoteError).toBeNull()
        expect(state.lcxRefusal).toBeNull()
    })

    it('yeni basarili teklif de redi temizler; sonra ATS ucret teklifi yeniden istenir', async () => {
        yanitlar.teklif = [{ error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }, { success: true, data: LCX_VERISI }]
        const { state } = await ciz()
        await state.getSwapData()
        await state.refreshAtsOpFee()
        expect(atsLoad).not.toHaveBeenCalled()
        await state.getSwapData()
        expect(state.lcxRefusal).toBeNull()
        await state.refreshAtsOpFee()
        expect(atsLoad).toHaveBeenCalledTimes(1)
    })

    // SSR'de izleyiciler ve ag / hesap degisimi calismaz: quoteError'u temizleyen HER yer lcxRefusal'i da temizlemeli (kaynak kilidi).
    it('quoteError temizlenen her yerde (8 yer) lcxRefusal da temizlenir', () => {
        const kaynak = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'Swap.vue'), 'utf8')
        const satirlar = yorumsuz(kaynak).split(/\r?\n/)
        const temizleyenler = satirlar
            .map((satir, i) => [satir.trim(), i])
            .filter(([satir]) => /^quoteError\.value = (null|saleHint\.value \? 'route' : null)$/.test(satir))
        // getSwapData: bas + 4 erken donus; ag izleyicisi; hesap/mod degisimi; ATS Al acici.
        expect(temizleyenler.length).toBeGreaterThanOrEqual(8)
        for (const [, i] of temizleyenler) {
            expect(satirlar.slice(i, i + 3).join('\n'), `satir ${i + 1}`).toContain('lcxRefusal.value = null')
        }
    })
})

// Gorev L1: teklifi LCX yurutuyorsa teklif satirlarinin yaninda tek, sade bir ortaklik satiri (data-swap-lcx-credit, swap.poweredByLcx).
// Baska motorun teklifinde, teklif yuklenirken ve LCX reddettiginde YOK.
describe('Swap.vue (SSR) -- LCX: ortaklik satiri (Powered by LCX Liberty DEX)', () => {
    // Satir <p> icinde <img> ve <span> tasir: TUM <p> elemani kendi </p>'sine kadar alinir (ilk kapanista -</span>- durmaz).
    const satir = (html) => html.match(/<p\b[^>]*data-swap-lcx-credit[^>]*>[\s\S]*?<\/p>/)?.[0] ?? null
    const metin = (s) => s.replace(/<[^>]+>/g, '').trim()
    // Isaretli elemanin HTML dilimi: acilis etiketinden ESLESEN kapanis </div>'e kadar. Kart baska <div> tasir: ic ice acilis ve
    // kapanislar sayilir (tembel bir regex ilk </div>'de durup kur satirinin sonunda keserdi).
    const eleman = (html, isaret) => {
        const i = html.indexOf(isaret)
        if (i < 0) return null
        const bas = html.lastIndexOf('<div', i)
        const sayac = /<div[\s>]|<\/div>/g
        sayac.lastIndex = bas
        let derinlik = 0
        for (let m = sayac.exec(html); m !== null; m = sayac.exec(html)) {
            derinlik += m[0] === '</div>' ? -1 : 1
            if (derinlik === 0) return html.slice(bas, sayac.lastIndex)
        }
        return null
    }

    it('LCX teklifinde satir var, Ingilizce metin "Powered by LCX Liberty DEX"; teklif kartinin icinde (kur satiriyla)', async () => {
        const { html } = await ciz()
        const s = satir(html)
        expect(s).not.toBeNull()
        expect(metin(s)).toBe('Powered by LCX Liberty DEX')
        expect(html.match(/data-swap-lcx-credit/g)).toHaveLength(1)
        // Isaret: metinden ONCE gelen tek, dekoratif <img> (yerel dosya); satirda <svg> ve sinif bezegi (gradyan, golge, bulaniklik, halka, animasyon) yok.
        expect(s.match(/<img/g) ?? []).toHaveLength(1)
        const img = s.match(/<img\b[^>]*>/)?.[0] ?? ''
        expect(img).toMatch(/\ssrc="\/images\/partners\/lcx-dex-mark\.svg"/)
        expect(img).toMatch(/\salt=""/)
        expect(img).toMatch(/\saria-hidden="true"/)
        expect(s.indexOf('<img')).toBeLessThan(s.indexOf(T('swap.poweredByLcx')))
        expect(s).not.toContain('<svg')
        const siniflar = [...s.matchAll(/\sclass="([^"]*)"/g)].map((m) => m[1])
        expect(siniflar.length).toBeGreaterThan(0)
        for (const sinif of siniflar) expect(sinif).not.toMatch(/gradient|shadow|blur|ring-|animate/)
        expect(s).not.toMatch(/\sstyle=/) // satir ve isaret satir ici stil de tasimaz (bezek ne sinifla ne stille gelir)
        // Baslik "teklif kartinin icinde" diyor: yalniz KARTIN dilimine bakilir (acilis etiketinden eslesen kapanisa), kur etiketinden sonra.
        expect(html.split('data-swap-quote-card').length - 1).toBe(1)
        const kart = eleman(html, 'data-swap-quote-card')
        expect(kart).not.toBeNull()
        const kur = kart.indexOf(esc(T('swap.exchangeRate')))
        expect(kur).toBeGreaterThan(0)
        expect(kart.split('data-swap-lcx-credit').length - 1).toBe(1)
        expect(kart.indexOf('data-swap-lcx-credit')).toBeGreaterThan(kur)
    })

    it('tr dilinde "LCX Liberty DEX ile"', async () => {
        const { html } = await ciz({ locale: 'tr' })
        expect(metin(satir(html))).toBe('LCX Liberty DEX ile')
    })

    it('LCX olmayan teklifte satir YOK (motor baska, ya da motor lcx ama lcxQuote yok, ya da lcxQuote var ama motor baska)', async () => {
        for (const swapData of [
            TAKAS_VERISI,
            { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' } },
            { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' }, lcxQuote: LCX_QUOTE },
            { ...TAKAS_VERISI, routerType: { name: 'lcx' } },
        ]) {
            const { html } = await ciz({ swapData })
            expect(html, JSON.stringify(swapData.routerType)).toContain(esc(T('swap.exchangeRate')))
            expect(html, JSON.stringify(swapData.routerType)).not.toContain('data-swap-lcx-credit')
            expect(html).not.toContain('LCX Liberty DEX')
            expect(html).not.toContain('lcx-dex-mark.svg')
        }
    })

    it('teklif yuklenirken (eski LCX teklifi ekranda olsa da) satir YOK', async () => {
        const { html } = await ciz({ onCapture: (s) => { s.swapLoading = true } })
        expect(html).not.toContain('data-swap-lcx-credit')
        expect(html).not.toContain('lcx-dex-mark.svg')
        expect(html).toContain(esc(T('swap.calculating')))
    })

    it('LCX reddettiginde (quoteError lcx) satir YOK; red sonrasi ekran gercek akisla da satirsiz', async () => {
        const { html } = await ciz({ onCapture: (s) => { s.quoteError = 'lcx'; s.lcxRefusal = { code: 'off_peg', max: null } } })
        expect(html).not.toContain('data-swap-lcx-credit')
        expect(html).not.toContain('lcx-dex-mark.svg')

        yanitlar.teklif = [{ error: 'LCX reddetti: off_peg', code: 'LCX_REFUSED', lcxCode: 'off_peg' }]
        const { state } = await ciz()
        await state.getSwapData()
        expect(state.quoteError).toBe('lcx')
        const sonra = await gorunum((s) => { s.quoteError = state.quoteError; s.lcxRefusal = state.lcxRefusal; s.swapData = state.swapData })
        expect(sonra).not.toContain('data-swap-lcx-credit')
        expect(sonra).not.toContain('lcx-dex-mark.svg')
        expect(sonra).toContain(esc(T('swap.lcx.offPeg')))
    })
})

// Gorev T28 (son inceleme I-2, K57): teklif kartinda "Minimum received" satiri. Deger `swapData.minimumReceived`'in KENDISIDIR (mapper'in
// imzalanan en az ciktidan, cikti tokeninin ondaligiyla KIRPARAK bicimledigi dize): ekran yuvarlamaz, toFixed kullanmaz. Etiket MEVCUT
// `stockTrade.confirm.minReceive` anahtaridir (yeni anahtar yok). Satir kur satirinin hemen ALTINDA, ortaklik satirinin USTUNDEdir;
// `minimumReceived` bos olmayan bir dizeyse (hangi motordan gelirse gelsin) cizilir, yoksa satir hic yoktur. Degerler gercek `lcxSwapData` ciktisindan alinir.
describe('Swap.vue (SSR) -- LCX: teklif kartinda Minimum received satiri (T28)', () => {
    const STABLE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
    const STABLE_USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2'
    const metin = (s) => s.replace(/<[^>]+>/g, '').trim()
    // Kapsamli stil niteligi (data-v-xxxx) sablon niteliklerinin arasina girer: iddialar onsuz bicime kurulur.
    const cizSade = async (secenekler) => {
        const sonuc = await ciz(secenekler)
        return { ...sonuc, html: sonuc.html.replace(/ data-v-[0-9a-f]+/g, '') }
    }
    const degerEleman = (html) => html.match(/<span\b[^>]*data-swap-min-received[^>]*>[\s\S]*?<\/span>/)?.[0] ?? null
    const degerMetni = (html) => {
        const eleman = degerEleman(html)
        expect(eleman, 'data-swap-min-received elemani').not.toBeNull()
        return metin(eleman)
    }
    const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const etiket = () => esc(T('stockTrade.confirm.minReceive'))

    // Gercek mapper ciktisi: kayitli stable teklifi (USDC -> USDT, Base) ve kayitli oturmus stable son govdeleri.
    const STABLE_SECENEK = {
        kind: 'stable', chainId: 8453, tokenIn: STABLE_USDC, tokenOut: STABLE_USDT, amountIn: '2000000', inDecimals: 6, outDecimals: 6,
        slippagePercent: 0.5, slippageBps: 50, nativeSymbol: 'ETH',
    }
    const kayitliStable = () => lcxSwapData(structuredClone(stableTeklif.data), STABLE_SECENEK)
    const oturmus = (vaka, govde) => {
        const c = settleBodies.cases[vaka]
        return lcxSwapData(structuredClone(settleBodies.bodies[govde].data), {
            kind: c.kind, chainId: c.chainId, tokenIn: c.tokenIn, tokenOut: c.tokenOut, amountIn: c.amountIn, inDecimals: c.inDecimals,
            outDecimals: c.outDecimals, slippagePercent: c.userBps / 100, slippageBps: c.userBps, nativeSymbol: 'ETH',
        })
    }
    // [ad, mapper ciktisi, beklenen dize]: son rakami yuvarlamayla degisen degerler var (911.687409 -> 911.68741, 995.003685 -> 995.00369).
    const MAPPER_VAKALARI = [
        ['stable fikstur (USDC -> USDT)', kayitliStable, '1.99634'],
        ['stable-base-u100 (son govde 017)', () => oturmus('stable-base-u100', '017'), '995.003685'],
        ['stable-eur-base-u50 (son govde 213)', () => oturmus('stable-eur-base-u50', '213'), '911.687409'],
    ]

    it.each(MAPPER_VAKALARI)('%s: satir var; deger mapper dizesinin KENDISI + cikti sembolu (BUYUK harf); yuvarlanmis degil', async (_ad, uret, beklenen) => {
        const swapData = uret()
        expect(swapData.minimumReceived).toBe(beklenen)
        const { html } = await cizSade({ swapData, inToken: USDC6, outToken: USDT })
        expect(html.split('data-swap-min-received').length - 1).toBe(1)
        const deger = degerEleman(html)
        expect(deger).not.toBeNull()
        // harfi harfine: mapper dizesi + bosluk + sembol
        expect(metin(deger)).toBe(`${swapData.minimumReceived} USDT`)
        // yuvarlama / toFixed izi yok: yuvarlanmis hicbir bicim gorunmez
        for (const basamak of [0, 2, 4, 5]) {
            const yuvarlak = Number(swapData.minimumReceived).toFixed(basamak)
            if (yuvarlak !== swapData.minimumReceived) expect(metin(deger), `toFixed(${basamak})`).not.toBe(`${yuvarlak} USDT`)
        }
    })

    it('son rakami yuvarlamayla degisecek vaka gercekten var (911.687409: 5 ondalikta 911.68741)', () => {
        const dize = oturmus('stable-eur-base-u50', '213').minimumReceived
        expect(dize).toBe('911.687409')
        expect(Number(dize).toFixed(5)).toBe('911.68741')
        expect(Number(dize).toFixed(5)).not.toBe(dize)
    })

    it('Number() ile okunsa tam sayiya yuvarlanacak dize ("0.999999999999999999") oldugu gibi gorunur', async () => {
        expect(Number('0.999999999999999999')).toBe(1)
        const { html } = await cizSade({ swapData: { ...LCX_VERISI, minimumReceived: '0.999999999999999999' }, outToken: USDT })
        expect(degerMetni(html)).toBe('0.999999999999999999 USDT')
    })

    it('etiket MEVCUT stockTrade.confirm.minReceive metnidir (en: "Minimum received"; tr: dil dosyasindaki metin)', async () => {
        const swapData = kayitliStable()
        expect(T('stockTrade.confirm.minReceive')).toBe('Minimum received')
        const { html } = await cizSade({ swapData })
        expect(html).toContain(`<span>${etiket()}</span>`)
        const trEtiket = esc(trDil.stockTrade.confirm.minReceive)
        expect(trEtiket).not.toBe(etiket())
        const tr = await cizSade({ swapData, locale: 'tr' })
        expect(tr.html).toContain(`<span>${trEtiket}</span>`)
        expect(tr.html).not.toContain(`<span>${etiket()}</span>`)
    })

    it('satir kartin icinde, kur satirinin HEMEN altinda ve ortaklik satirinin ustunde; kur ve beklenen cikti degismedi', async () => {
        const swapData = kayitliStable()
        const { html } = await cizSade({ swapData, inToken: USDC6, outToken: USDT })
        const kart = html.indexOf('data-swap-quote-card')
        const kurSatiri = `<span>${reEsc(esc(T('swap.exchangeRate')))}</span><span class="[^"]*">1 USDC ≈ ${reEsc(swapData.exchangeRate)} USDT</span></div>`
        // kur satiri kapanir kapanmaz minimum satiri acilir (arada baska satir yok)
        const bitisik = new RegExp(`${kurSatiri}<div class="[^"]*"><span>${reEsc(etiket())}</span><span data-swap-min-received(?:="")? class="[^"]*">`)
        expect(bitisik.test(html), 'minimum satiri kur satirinin hemen altinda').toBe(true)
        expect(html.search(bitisik)).toBeGreaterThan(kart)
        const ortaklik = html.indexOf('data-swap-lcx-credit')
        expect(ortaklik).toBeGreaterThan(html.indexOf('data-swap-min-received'))
        expect(html).toContain(Number(swapData.expectedOutput).toFixed(4))
    })

    it('minimumReceived yoksa ya da bos dize / dize degilse satir YOK (kur satiri durur)', async () => {
        for (const eksik of [undefined, null, '', 0, 5, {}]) {
            const swapData = { ...LCX_VERISI }
            if (eksik !== undefined) swapData.minimumReceived = eksik
            const { html } = await cizSade({ swapData })
            expect(html, String(eksik)).not.toContain('data-swap-min-received')
            expect(html, String(eksik)).not.toContain(etiket())
            expect(html, String(eksik)).toContain(esc(T('swap.exchangeRate')))
        }
        for (const swapData of [TAKAS_VERISI, { ...TAKAS_VERISI, routerType: { name: 'pancakeswap' } }]) {
            const { html } = await cizSade({ swapData })
            expect(html).not.toContain('data-swap-min-received')
            expect(html).not.toContain(etiket())
        }
    })

    // Son inceleme I-1: Uniswap/Pancake teklifinin minimumReceived'i teklif anindaki rotadandir, imzada rota yeniden aranir; o motorda satir
    // YOKTUR. TON (tonQuote) ve ATS satis (saleQuote) degeri imzalanan en az ciktidir: satir cizilir.
    it('satir yalniz imzalanan alt siniri gosteren motorlarda: Uniswap/Pancake teklifinde YOK, TON teklifinde VAR (ortaklik satiri yok)', async () => {
        const { lcxQuote: _yok, ...lcxsiz } = TAKAS_VERISI
        const pancake = await cizSade({ swapData: { ...lcxsiz, routerType: { name: 'pancakeswap' }, minimumReceived: '4.975124' }, outToken: USDC6 })
        expect(pancake.html).not.toContain('data-swap-min-received')
        expect(pancake.html).not.toContain(`<span>${etiket()}</span>`)
        const ton = await cizSade({ swapData: { ...lcxsiz, routerType: { name: 'stonfi' }, tonQuote: { quoteId: 'q-1' }, minimumReceived: '4.975124' }, outToken: USDC6 })
        expect(degerMetni(ton.html)).toBe('4.975124 USDC')
        expect(ton.html).toContain(`<span>${etiket()}</span>`)
        expect(ton.html).not.toContain('data-swap-lcx-credit')
    })
})

// Basmadan ONCE uyari (LCX ekibinin yaniti, Q5): LCX build'i fiyat etkisi %15 ve uzerindeki teklifi reddeder; Takas ekrani %5 ustunde onay kutusu
// ister ve kutuyu isaretleyen kullanici basista reddedilebilirdi. Etki kartinin icinde tek amber satir; dugme KILITLENMEZ (sayi bizim teklif
// ayristirmamizdir, build karari LCX'indir). Iddialar yalniz `ciz` / `gorunum` (yorumsuz HTML) ciktisina kurulur: SSR sablon yorumlarini basar.
describe('Swap.vue (SSR) -- LCX: basmadan once uyari (fiyat etkisi >= %15)', () => {
    const cizEtki = (priceImpact, opts = {}) => ciz({ swapData: { ...LCX_VERISI, priceImpact }, ...opts })
    const uyari = (html) => html.match(/<p\b[^>]*data-swap-lcx-impact-warn[^>]*>[\s\S]*?<\/p>/)?.[0] ?? null
    const metin = (s) => s.replace(/<[^>]+>/g, '').trim()
    const KART = () => esc(T('swap.priceImpactTitle'))

    // [gosterilen etki, uyari satiri var mi, etki karti var mi (kart yalniz > %5'te)]
    const SATIRLAR = [
        ['15.00%', true, true], ['15%', true, true], ['43.00%', true, true],
        ['14.99%', false, true], ['5.01%', false, true], ['0.10%', false, false], ['N/A%', false, false],
    ]
    for (const [priceImpact, uyariVar, kartVar] of SATIRLAR) {
        it(`etki ${priceImpact}: uyari satiri ${uyariVar ? 'VAR' : 'YOK'}, etki karti ${kartVar ? 'var' : 'yok'}`, async () => {
            const { html, state } = await cizEtki(priceImpact)
            expect(state.lcxImpactAtBuildLimit).toBe(uyariVar)
            expect(html.includes(KART())).toBe(kartVar)
            if (!uyariVar) {
                expect(uyari(html)).toBeNull()
                expect(html).not.toContain('data-swap-lcx-impact-warn')
                expect(html).not.toContain(esc(T('swap.lcx.impactTooHigh')))
                return
            }
            expect(uyari(html)).not.toBeNull()
            expect(metin(uyari(html))).toBe(T('swap.lcx.impactTooHigh'))
            expect(html.match(/data-swap-lcx-impact-warn/g)).toHaveLength(1)
            // Sira: baslik < govde < uyari < onay kutusu etiketi (uyari kartin ICINDE, onaydan ONCE).
            const baslik = html.indexOf(KART())
            const govde = html.indexOf(esc(T('swap.priceImpactBody')))
            const satir = html.indexOf('data-swap-lcx-impact-warn')
            const onay = html.indexOf(esc(T('swap.priceImpactAck')))
            expect(baslik).toBeGreaterThanOrEqual(0)
            expect(baslik).toBeLessThan(govde)
            expect(govde).toBeLessThan(satir)
            expect(satir).toBeLessThan(onay)
        })
    }

    it('LCX OLMAYAN motor, etki %20: kart var, LCX uyarisi YOK (satir yalniz LCX tekliflerine ozel)', async () => {
        const { html, state } = await ciz({ swapData: { ...TAKAS_VERISI, priceImpact: '20.00%', routerType: { name: 'pancakeswap' } } })
        expect(html).toContain(KART())
        expect(state.lcxImpactAtBuildLimit).toBe(false)
        expect(html).not.toContain('data-swap-lcx-impact-warn')
        expect(html).not.toContain(esc(T('swap.lcx.impactTooHigh')))
    })

    // Dugme KILITLENMEZ ve ek kilit yok: 15.00 ve 14.99 ayni sonucu verir (mevcut > %5 onay kapisi); uyari satiri engel degil.
    for (const priceImpact of ['15.00%', '14.99%']) {
        it(`etki ${priceImpact}: onaysiz isValid false ve SWAP gitmez; onaydan sonra isValid true ve swap() SWAP gonderir`, async () => {
            const { state } = await cizEtki(priceImpact)
            expect(state.priceImpactAcknowledged).toBe(false)
            expect(state.isValid()).toBe(false)
            await state.swap()
            expect(swapSayisi()).toBe(0)
            state.priceImpactAcknowledged = true
            expect(state.isValid()).toBe(true)
            await state.swap()
            expect(swapSayisi()).toBe(1)
            expect(gonderilenSwap().message.lcxQuote).toEqual(LCX_QUOTE)
        })
    }

    it('tr: etki %15 -> tam diyakritikli Turkce uyari cumlesi', async () => {
        const { html } = await cizEtki('15.00%', { locale: 'tr' })
        expect(metin(uyari(html))).toBe('Bu tutar fiyatı çok fazla oynatır. Daha küçük bir tutar deneyin.')
    })
})

// Gorev L3: ortaklik isareti sahibin verdigi bir SVG dosyasi (client/public/images/partners/lcx-dex-mark.svg, <img> ile gosterilir, satir ici
// basilmaz). <img> icindeki SVG betik calistirmaz, ama dosya yarin baska bir surumle degisirse etkin icerik girmesin diye icerigi kilitlenir:
// betik, olay ozelligi, gomulu gorsel / cerceve ve DISARI giden her baglanti (href, url(...)) yok; baglanti yalniz dosya ici '#...' olabilir.
describe('LCX DEX isareti (partners/lcx-dex-mark.svg): dosya guvenligi ve baglanti', () => {
    const KLASOR = dirname(fileURLToPath(import.meta.url))
    const ISARET_YOLU = join(KLASOR, '..', '..', 'public', 'images', 'partners', 'lcx-dex-mark.svg')
    const ISARET_ADRESI = '/images/partners/lcx-dex-mark.svg'
    const YASAK = ['<script', '<foreignobject', '<image', '<iframe', 'javascript:', '@import']
    // Bulunan her sorun bir kisa ad olarak doner: bos dizi = temiz.
    const sorunlar = (svg) => {
        const kucuk = svg.toLowerCase()
        const bulunan = YASAK.filter((p) => kucuk.includes(p))
        if (/\son[a-z]+\s*=/i.test(svg)) bulunan.push('olay ozelligi')
        // (?!\s) bosluk tuketiminde geri izlemeyi keser: " #a" sayilan bosluktan sonra '#' gorur.
        if (/href\s*=\s*(?!\s)(?!["']?#)/i.test(svg)) bulunan.push('dis href')
        if (/url\(\s*(?!\s)(?!["']?#)/i.test(svg)) bulunan.push('dis url()')
        return bulunan
    }

    it('dosya <svg ile baslar, 4096 bayttan kucuktur, etkin icerik ve dis baglanti tasimaz', () => {
        const ham = readFileSync(ISARET_YOLU)
        expect(ham.length).toBeLessThan(4096)
        const svg = ham.toString('utf8')
        expect(svg.startsWith('<svg')).toBe(true)
        expect(sorunlar(svg)).toEqual([])
    })

    it('denetim gercekten yakalar: her yasakli oge ayri ayri bulunur, dosya ici #... baglantilari gecer', () => {
        const kotu = {
            '<script': '<svg><script>x()</script></svg>',
            '<foreignobject': '<svg><foreignObject></foreignObject></svg>',
            '<image': '<svg><image href="#a"/></svg>',
            '<iframe': '<svg><iframe></iframe></svg>',
            'javascript:': '<svg><a href="#a" data-x="javascript:x()"></a></svg>',
            '@import': '<svg><style>@import "x.css";</style></svg>',
            'olay ozelligi': '<svg onload="x()"></svg>',
            'dis href': '<svg><use href="https://example.test/a.svg#b"/></svg>',
            'dis url()': '<svg><rect fill="url(https://example.test/a.svg#b)"/></svg>',
        }
        for (const [ad, svg] of Object.entries(kotu)) expect(sorunlar(svg), ad).toContain(ad)
        expect(sorunlar('<svg><use xlink:href="https://example.test/a.svg#b"/></svg>')).toContain('dis href')
        expect(sorunlar('<svg><rect fill="url( \'https://example.test/a.svg#b\')"/></svg>')).toContain('dis url()')
        expect(sorunlar('<svg><use href="#a"/><use xlink:href=\'#b\'/><use href = "#d"/><rect fill="url(#c)"/><rect fill="url( #e)"/></svg>')).toEqual([])
    })

    it('Swap.vue sablonu dosyayi tam bir kez ve bu adresle anar', () => {
        const kaynak = readFileSync(join(KLASOR, 'Swap.vue'), 'utf8')
        expect(kaynak.split('lcx-dex-mark.svg').length - 1).toBe(1)
        expect(kaynak.split(ISARET_ADRESI).length - 1).toBe(1)
    })
})

describe('Swap.vue (SSR) -- LCX: kaynak kilitleri', () => {
    const kaynak = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'Swap.vue'), 'utf8')

    it('bildirim token / miktar degisince temizlenir (saleNotice ile ayni izleyici)', () => {
        const izleyici = kaynak.match(/watch\(\(\) => \[crypto\.swap\.inToken, crypto\.swap\.outToken, inTokenAmount\.value\], \(\) => \{([\s\S]*?)\n\}\)/)
        expect(izleyici).not.toBeNull()
        expect(izleyici[1]).toContain('lcxNotice.value = null')
    })

    // K32.4 / K32.5: bildirimin kalicilik duzenegi kaynakta: teklif yolu tek yardimciyla siler, geri kalan silmeler kosulsuz kalir,
    // LCX_REFUSED SWAP yaniti LCX yolu olmasa da okunur (kapi reddinden ONCE).
    it('K32: teklif yolu bildirimi clearQuoteNotice ile siler (3 yer); kosulsuz silenler ve LCX_REFUSED okumasi yerinde', () => {
        const temiz = yorumsuz(kaynak).replace(/\r\n/g, '\n')
        expect(temiz.match(/clearQuoteNotice\(\)/g)).toHaveLength(3)
        // tek yer: clearQuoteNotice'in kendisi + kosulsuz bes yer (ag izleyicisi, hesap degisimi, ATS Al acici, token / miktar izleyicisi, yeni onay)
        expect(temiz.match(/lcxNotice\.value = null\n/g)).toHaveLength(6)
        const yardimci = temiz.match(/const clearQuoteNotice = \(\) => \{([\s\S]*?)\n\}/)
        expect(yardimci).not.toBeNull()
        expect(yardimci[1]).toContain("typeof n.scope === 'string' && n.scope === lcxScope()")
        expect(temiz).toContain("(lcxPath || swapResp?.code === 'LCX_REFUSED') && await handleLcxSwapResponse(swapResp, lcxPressScope)")
        expect(temiz).toContain("if (code !== 'LCX_REFUSED' && !LCX_SCREEN_CODES.has(code)) return false")
        // LCX_SCREEN_CODES altidir (LCX_REFUSED ekran kodu listesine girmez)
        expect(temiz.match(/const LCX_SCREEN_CODES = new Set\(\[([\s\S]*?)\]\)/)[1].match(/'[A-Z_]+'/g)).toHaveLength(6)
    })

    // K44: basis kapsami SWAP'a giden mesajin kendi alanlarindan, depo okunduktan ve mesaj kurulduktan SONRA kurulur; hesap / mod sayaci ise basis aninda alinir.
    // Davranisi yukaridaki K44 testleri olcer; burasi yalniz sirayi ve kapsamin zorunlu parametre olusunu sabitler.
    it('K44: basis kapsami mesajin alanlarindan, depo okumasindan ve mesajdan sonra kurulur; handleLcxSwapResponse kapsami zorunlu parametre alir', () => {
        const temiz = yorumsuz(kaynak).replace(/\r\n/g, '\n')
        const kapsam = 'const lcxPressScope = lcxScopeOf(lcxPressEpoch, message.chainId, message.inTokenAddress, message.outTokenAddress, message.amount)'
        expect(temiz.split(kapsam)).toHaveLength(2)
        expect(temiz.match(/const lcxPressEpoch = lcxScopeEpoch\n/g)).toHaveLength(1)
        // Ayni mesaj bicimi getSwapData'da da kurulur: basis olan SONUNCUSUDUR.
        const yer = (parca) => temiz.lastIndexOf(parca)
        const depo = "await chrome.storage.local.get(['swap_slippage', 'active_account'])"
        expect(yer('const lcxPressEpoch = lcxScopeEpoch')).toBeGreaterThan(-1)
        expect(yer('const lcxPressEpoch = lcxScopeEpoch')).toBeLessThan(yer(depo))
        expect(yer(depo)).toBeLessThan(yer('const message = { index:'))
        expect(yer('const message = { index:')).toBeLessThan(yer(kapsam))
        expect(yer(kapsam)).toBeLessThan(yer("await chrome.runtime.sendMessage({ type: 'SWAP', message })"))
        expect(temiz).toContain('const handleLcxSwapResponse = async (resp, scope) => {')
    })

    // K38.3: bayragi YALNIZ onUnmounted yazar (govdesinin ilk satiri), startQuoteTimer ILK satirinda okur. SSR'da onUnmounted calismadigindan
    // yazim davranisla olculemez: yeri buradan sabitlenir.
    it('K38.3: onUnmounted swapUnmounted bayragini ilk satirinda yazar; startQuoteTimer ilk satirinda bayraga bakar', () => {
        const temiz = yorumsuz(kaynak).replace(/\r\n/g, '\n')
        expect(temiz.match(/onUnmounted\(\(\) => \{\n([^\n]*)\n/)[1].trim()).toBe('swapUnmounted = true')
        expect(temiz.match(/const startQuoteTimer = \(\) => \{\n([^\n]*)\n/)[1].trim()).toBe('if (swapUnmounted) return')
        // let bildirimi + onUnmounted yazimi; baska hicbir yer yazmaz
        expect(temiz.match(/swapUnmounted = /g)).toHaveLength(2)
    })

    it('yenileme araligi 10000 ms (kota tasarrufu istemci onbellegiyle, aralik DEGISMEDI)', () => {
        expect(kaynak).toMatch(/\}, 10000\)/)
    })
})
