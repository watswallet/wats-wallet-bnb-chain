// KAPI SONUCU -- zincire bagli test sayilarinin TEK duzenleme noktasi (denetleyici K15/K17, kapi sonucu 2026-12-01).
//
// Kaynak: denetleyici-kararlari.md "Gate result" tablosu. `lcxGasCap(zincir)` = bir op'un (butun gaz sinirlari birlikte)
// isteyebilecegi en buyuk gaz = agin islem basi gaz siniri - rolenin dis handleOps islemine ekledigi 300.000:
//   16,48 M sinifi (Ethereum 1, BSC 56, Optimism 10, Base 8453, Cronos 25): 2^24 - 300.000 = 16_477_216
//   Gnosis (100): 15.000.000 - 300.000 = 14_700_000 (blok siniri oylanan 17 M, degisebilir)
//   24 M sinifi (Polygon 137, Arbitrum 42161): tabloda satir var (24_000_000; LCX_GAS_STANDIN_MAX ile ayni deger, ayri karar)
//   Tabloda OLMAYAN her deger (bozuk zincir kimligi, dokuzuncu ag) en dar sinifi alir (Gnosis, 14_700_000): yalniz daha erken reddedilir
// `lcxMaxTotalGas(c) = (cap - 1_000_000) * 100 / 125`; ilk reddedilen sicrama: swapSplit P, makerSwap P + F.
//
// Bu dosya vitest import ETMEZ ve kaynak modulleri de import etmez: duz, donmus bir veri nesnesidir. YALNIZ gas.test.js
// onu koda sabitler (ilk `describe`: `lcxMaxTotalGas(KAPI_SONUCU.chain.c16m)` ... `toBe(KAPI_SONUCU.maxTotal16m)`); diger
// testler maxTotal'i, too_large_for_block esiklerini ve P + F sinirlarini BURADAN ya da lcxGasCap() / lcxMaxTotalGas() /
// lcxSendFallback()'ten turetir, yeni duz sayi kopyasi yazmaz. Tablo degisirse once gas.test.js'in sabitleme blogu duser
// ve degisiklik bu dosyada ve gas.js'teki LCX_GAS_CAP_BY_CHAIN'de tek duzenlemedir.

export const KAPI_SONUCU = Object.freeze({
    cap16m: 16_477_216n,
    capGnosis: 14_700_000n,
    cap24m: 24_000_000n,
    maxTotal16m: 12_381_772n,
    maxTotalGnosis: 10_960_000n,
    maxTotal24m: 18_400_000n,
    // Ilk REDDEDILEN sicrama sayisi (son gecen = bir eksigi), sira: 16,48 M sinifi / Gnosis / 24 M sinifi.
    swapSplitFirstRefused: Object.freeze({ c16m: 31, gnosis: 28, c24m: 47 }),
    makerFirstRefused: Object.freeze({ c16m: 40, gnosis: 35, c24m: 60 }),
    // Her sinifi temsil eden ag (testler sinif basina bir ag secer).
    chain: Object.freeze({ c16m: 8453, gnosis: 100, c24m: 137 }),
})
