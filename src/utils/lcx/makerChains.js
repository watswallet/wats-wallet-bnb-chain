// LCX makerSwap AG LISTESI -- makerSwap icin TEK acma/kapatma anahtari (denetleyici K16, K23).
//
// Bu dosya HICBIR SEY import etmez: routerGuard.js (makerSwap satirinin ag basina anahtari) ve gas.js (onizlemenin
// "maker olasi" dali ve maker gaz kodu) ikisi de buradan import eder; boylece dongu olmaz ve gas.js ethers'siz ve
// routerGuard'siz kalir (select.js routerGuard.js'i import eder, orasi ortak kaynak olamazdi).
//
// Bugunku deger yedi ag (1, 56, 137, 100, 25, 42161, 8453): LCX'in maker modulunun kurulu oldugu aglar (denetleyici K17; T14 listeyi bunlarla
// doldurdu). makerSwap bu aglarda kabul edilir, onizlemenin maker dali bu aglarda acilir; Optimism (10) listede degildir.
//
// KAPATMA ANAHTARI: listeyi `[]` yap (tek satir). Koruma makerSwap'i her agda `selector` ile reddeder, onizleme maker
// olasiligini hesaplamaz, gonderim yedegi/butcesi maker satirina hic girmez.
export const LCX_MAKER_CHAIN_IDS = Object.freeze([1, 56, 137, 100, 25, 42161, 8453])
