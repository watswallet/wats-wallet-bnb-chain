import { ethers, HDNodeWallet, Wallet } from 'ethers'
import { MultiChainSwapManager } from './utils/swap'
import bridgeQuote, { crossChainSwap } from './utils/bridge'
import supported_chains from './data/supportedChains'
import { uniqueKey } from './utils/uniqueKey'

import { unlockVault, decryptSecret } from './utils/crypto-utils'
import { answerPendingRequest, cancelPendingApprovals, commitPendingRequest, dappErrorCode, handleAddChain, handleConnectWallet, handleGetAccounts, handleGetChainId, handleSwitchChain, hasPendingRequest, hexChainIdFor, isEvmDappAddress, isPendingRequestOpen, UNAUTHORIZED, openApprovalWindow, pendingRequestState, rejectPendingForOrigin, releasePendingRequest, resolvePendingRequest, resolveSenderOrigin, sendTxDapp, signMessageDapp } from './utils/dappFunctions'
import { signTypedDataDapp, confirmStoredTypedData } from './utils/dappTypedData'
import { getPermissionsDapp, revokePermissionsDapp } from './utils/dappPermissionsHandlers'
import { classifyRpcMethod } from './utils/evmRpcPolicy'
import { forwardRead } from './utils/evmReadRpc'
import { updateDapps } from './utils/dappsStore'
import { applyAccountSwitchToDapps, collectOpenHostnames } from './utils/dappAccountApply'
import { accountHasEvm } from './utils/accountKind'
import { connectError, handleTonConnect, handleTonRestore, handleTonSend, notifyTonDapp, sendError, tonNoAccountResponse } from './utils/tonDappFunctions'
import { tonConnectBounce } from './utils/ton/tonConnectMessages'
import { tonBroadcastRefused, tonDappSendFailure, tonDappSignFailure } from './utils/ton/tonDappFailure'
import { disconnectOrphanedSolanaSessions, handleDisconnectSolanaDapp, handleSolanaConnect, handleSolanaConnectIdentity, handleSolanaDappSignMessage, handleSolanaDappSignTx, handleSolanaDisconnect, handleSolanaSignAndSend, handleSolanaSignIn, handleSolanaSignMessage, handleSolanaSignTransaction, notifySolanaDapp } from './utils/solanaDappFunctions'
import { repairRpcFormat } from './utils/repairNetworkData'
import axios from 'axios'
import { runAnalyticsPing, pingLocale, countAction, forgetQueued } from './utils/analyticsPing'
import { networkKeyForChain } from './utils/analyticsNetwork'
import {buildPendingSkeleton, saveOrUpdateTxInStorage, watchTransactionResolution, removeCowPendingRow, resolveCowPendingRow, classifyWaitError} from './utils/processTransaction'
import { createCowService } from './utils/cow/service'
import { createCowApprove } from './utils/cow/approve'
import { createCowPoller, orderView } from './utils/cow/poller'
import { createCowApi } from './utils/cow/api'
import { createFeeRuntime } from './utils/cow/feeRuntime'
import { createCowChain } from './utils/cow/chain'
import { createCowReference } from './utils/cow/reference'
import { COW_ERROR, codedError } from './utils/cow/errors'
import { FEE_SETTLE_QUEUE_WAIT_MS } from './utils/cow/config'
import * as cowQuoteStore from './utils/cow/quoteStore'
import * as cowOrders from './utils/cow/orders'
import { executeSponsored, getGasTokenOptions } from './utils/smartAccount'
import { executeAtsTransfer, quoteAtsTransfer, runAtsOnboarding, readAtsStatus, extractUserOpSuccess, ATS_OP_ABOVE_TX_CAP, atsFeeCeilingOf } from './utils/atsPaymaster'
import { makeRelayedGate } from './utils/relayedResolve.js'
import { toMessageSafe } from './utils/messageSafe'
import { DAPP_METHODS, isSolanaAction, isCowAction, isPrivateModeAction, messageBlockReason } from './utils/messageGate'
import { isUserActivity } from './utils/activityActions'
import { SOLANA_ENABLED, PRIVACY_ENABLED, XSTOCKS_ENABLED, XSTOCKS_ATS_FEE_ENABLED, ANALYTICS_ENABLED, PRIVATE_ATS_SALE, LCX_ENABLED } from './utils/featureFlags'
import { lcxEligible, lcxKindFor, toLcxToken, slippageToBps } from './utils/lcx/select'
import { fetchLcxQuote, fetchLcxStablecoins, fetchLcxBuild, evictLcxQuote, evictLcxStablecoins, LCX_TIMEOUT_MS, LcxUnavailableError, LcxRefusalError } from './utils/lcx/client'
import { lcxSwapData } from './utils/lcx/mapQuote'
import { lcxPayToken } from './utils/lcx/payTokens'
import { hydrateLcxStockRows, refreshLcxStockRows, LCX_STOCK_REFRESH_MAX_AGE_MS } from './utils/lcx/stockRows'
import { rememberRwaQuote, recallRwaQuote } from './utils/lcx/rwaQuoteMemory'
import { inspectLcxSwapTx, approvalTargetFor, LCX_ROUTERS, LCX_NATIVE } from './utils/lcx/routerGuard'
import { assertLcxQuoteMatches, buildLcxCalls, plainCalls, toLcxExecError, lcxErrorBody, LcxExecError, createMismatchBreaker, mismatchKey } from './utils/lcx/calls'
import { admitUnrefQuote, checkUnrefExec } from './utils/lcx/unrefGuard'
import { lcxPreviewGas, createLcxLearnedFloor, lcxLearnKey, parseLcxGasHint, lcxSendGas, lcxEoaGasLimit } from './utils/lcx/gas'
import { clampToDecimals, clampFloatDust } from './utils/swapValidation'
import { getNativeSymbol } from './utils/nativeChainInfo'
import { payloadTouchesPrivate } from './utils/privacy/privateAddressScan'
import { privacyNeedsCheck, privacyDecision, privacyBlockResponse, POPUP_DAPP_METHODS, CONDITIONAL, PRIVATE_ACTIONS, PRIVATE_GATE_CODES, APPROVAL_RESULTS_CHECKED, approvalRejectionFor, approvalResultDecision, isPrivateIdentity, signerIsThePrivateAccount, privateContextFrom, sameAddress, scrubPrivateAddress } from './utils/privacy/privacyGate'
import { FROZEN_NETWORK_KEY, dappVisibleNetwork, readPrivacyView } from './utils/privacy/frozenNetwork'
import { chainSupportsFlow } from './utils/chainKind'
import { isAtsChain, ATS_SRC_CHAIN_ID, getAtsSourceConfig, getAtsConfig } from './utils/atsConfig'
import { liveSaleRequest } from './utils/atsSaleRoute'
import { ATS_SALE_CHAIN_ID } from './utils/atsSaleConfig'
import {
  executeAtsSale, fetchAtsSaleQuote, isSaleRequoteError, mapSaleQuote, parseSaleAmount, saleError,
  saleErrorOf, saleErrorResponse, saleGaslessClient, saleQuoteUsable,
} from './utils/atsSale'
import { getBundlerToken, clearBundlerTokens } from './utils/bundlerAuth'
import { clearSessionCaches } from './utils/sessionBalanceCache'
import { isGaslessChain } from './utils/gaslessConfig'
import { buildBridgeCalls } from './utils/bridge'
import { rememberBridgeQuote, assertBridgeQuoteBound } from './utils/bridgeQuoteGuard'
import { normalizePersonalSignMessage } from './utils/signMessage'
import { isStillPending, prunePendingTransactions } from './utils/pendingTransactions'
import { recoverStuckCards } from './utils/pendingRecovery'
import { atsSendOutcome, atsFailureCard } from './utils/atsSendOutcome'
import { shouldLock, normalizeLockTimer, LOCK_IMMEDIATE } from './utils/lockTimer'
import { createUiRegistry, isUiPortName } from './utils/uiRegistry'
import { findAccountByAddress, findVaultForAccount } from './utils/deriveAccount'
import { getSessionMasterKey } from './utils/masterKey'
import { findPrivateAccount, accountByKey } from './utils/privacy/privateAccount'
import { loadQuoteRecord, saveQuoteRecord, patchQuoteRecord, listOrders, upsertOrder, updateOrder, clearRefund, isOpenOrder, PRIVATE_ORDERS_ALARM, PRIVATE_BADGE_ALARM, refreshOpenOrders, refundEligibility, orderPhase, pickOrderState } from './utils/privacy/privateOrderStore'
import { executePrivateDeposit, readApprovalAllowance, depositGasExceedsCap, sendRefund, sendRefundAts, PRIVATE_RPC_TIMEOUT_MS, isAlreadyKnown, isNonceTooLow } from './utils/privacy/privateOrderExec'
import { privacyClient, buildPrivateQuoteRequest, assertQuoteMatches, assertOrderStateMatches, quoteSummary, privacyErrorCode, limitUsdcOf, depositPlanFromQuote, atsCallsFromPlan } from './utils/privacy/silentswap'
import { DELIVERY_VERSION, deliveryTokenFromMessage, deliveryTokenFromRecord, isNativeDeliveryToken } from './utils/privacy/deliveryTokens'
import { isStockDeliveryToken } from './utils/privacy/stockDelivery'
import { isDeliveryChainOpen } from './utils/privacy/deliveryChainSetting'
import { providerGuard } from './utils/privacy/providerGuard'
import { privateOrderDelivery } from './utils/privacy/orderDelivery'
import { privateOrderKind } from './utils/privacy/orderKind'
import { addDeliveredTokenToPrivateBucket } from './utils/privacy/deliveredTokenBucket'
import { PRIVATE_DEST_NATIVE, PRIVATE_ORDER_ATS, PAYOUT_CHAIN_ID, privateSourceSupported, privateFundDeliverable } from './utils/privacy/silentswapConfig'
import { restoreNetworkFor, restoreNetworkWrites, setPrivacyMode } from './utils/privacy/privacyMode'
import { effectiveLanguage } from './i18n/detectLanguage'
import { withStorageList, CURRENT_TRANSACTIONS, PENDING_TRANSACTIONS } from './utils/txStorage'
import { deriveSolanaAddress, deriveSolanaKeypair } from './utils/solana/derive'
import { isSolanaUnsupportedAccount, assertSolanaDerivable } from './utils/solana/accountSupport'
import { buildTransferPlan } from './utils/solana/buildTransferPlan'
import { prepareTransferContext, broadcastSignedTransaction } from './utils/solana/send'
import { toPublicKey } from './utils/solana/address'
import { base58Encode } from './utils/solana/base58'
import { isAmbiguousBroadcastError } from './utils/solana/sendErrors'
import { solanaRpc } from './utils/solana/client'
import { SOLANA_CHAIN_ID } from './utils/solana/constants'
import { chainVm, isSameChainId, rpcUrlsOf, requireEvmChain, requireEvmVm } from './utils/vm'
import { tonIdentityForAccount } from './utils/ton/tonIdentity'
import { TON_SEND_ERRORS } from './utils/ton/tonSendErrors'
import { isKnownTonSwapError } from './utils/ton/tonSwapErrors'
import { clearTonMnemonicCache } from './utils/ton/tonMnemonicCache'
import { removeTonSession } from './utils/ton/tonConnectAuthz'
import { buildTonTransfer, sendTon, waitForSeqno, walletFromKeyPair } from './utils/ton/tonSend'
import { isJettonWallet, sendJetton } from './utils/ton/jettonSend'
import { getJettonWalletAddress } from './utils/ton/jettonAddress'
import { getJettonBalance } from './utils/ton/jettonBalance'
import { normalizeTonRecipient } from './utils/ton/tonAddress'
import { executeTonViaRelayer, evmVaultResolvable } from './utils/ton/tonFeeRelayer'
import { clearTonSettlement, loadAllTonSettlements, hasUnsettledTonFee } from './utils/ton/tonFeeSettlement'
import { sign } from '@ton/crypto'
import { buildTonProofMessage, tonProofSignInput } from './utils/ton/tonProofMessage'
import { buildSignDataInput } from './utils/ton/tonSignDataSchemes'
import { prepareTonSwap, sendTonSwap, MAX_PRICE_IMPACT } from './utils/ton/tonSwap'
import { getTonSwapQuote } from './utils/ton/tonSwapQuote'
import { swapRelayAction } from './utils/ton/tonSwapRelayAction'
import { toDecimalString } from './utils/ton/jettonBalance'
import { decimalToRawUnits } from './utils/ton/jettonTransfer'
import { routerFactory, dexFactory } from '@ston-fi/sdk'

// Onay ekraninda gosterilen IHTIYATLI gaz payi. Canli teklif DEGIL: TON'da
// imzali govde onay aninda henuz yok. Deger SDK'nin olculmus sabitiyle ayni
// buyukluk (Gorev 4: v2.2 icin 0.3 TON) ve fazlasi zincirde IADE EDILIR.
const TON_SWAP_GAS_DISPLAY = 0.3
import { getTonClient } from './utils/ton/tonClient'
import { hasPendingTonTx } from './utils/ton/tonPending'
import { isChainBlocked } from './utils/txChainGate'
import { recoverTonSettlements, TON_RELAY_TX_FLAG } from './utils/ton/tonFeeRecovery'
import { applyUiMode, applySetupMode, writeUiMode, readStoredUiMode, isValidUiMode } from './utils/uiMode'
import { Address, Cell, SendMode, beginCell, external, fromNano, storeMessage, storeStateInit, loadStateInit, internal } from '@ton/core'
import { isTon, kindOf, TON_TESTNET_ID, TON_MAINNET_ID } from './utils/chainKind'
import { tokenLogo } from './utils/tokenLogo'
import { createStockGate } from './utils/stockGate/gate'
import { createRulesClient } from './utils/stockGate/rulesClient'
import { stockGateError, gateVerdict } from './utils/stockGate/errors'
import { issuerKeysOf } from './utils/stockGate/rules'
import { BUNDLED_ELIGIBILITY_RULES } from './data/eligibilityRules'
import { stockOutputIssuer, bridgeStockChainIds, stockEntry, isRetiredBstock, isRetiredXstock, isGeneralSwapExcluded, isGeneralSwapOutputExcluded, isLcxStock } from './utils/tokenizedStocks'
import { isNativeAsset } from './utils/nativeAsset'

// Kilit suresi artik sabit degil: kullanicinin `lock_timer` ayarindan okunuyor
// (utils/lockTimer.js). Ayar yoksa varsayilan 15 dakika.
const ALARM_NAME = 'checkInactivity'

// EIP-1193 BAGLANTI DURUMU (yalnizca EVM saglayicisi icin).
//
// Kullanici Solana'ya gecince bagli dapp'lere `disconnect` (4901) yayinlaniyor.
// TERS yon (Solana -> EVM) icin `chainChanged` TEK BASINA YETMEZ:
//   - ethers'in BrowserProvider'i chainChanged'i yeniden baglanma gibi ele alir,
//     yani orada sorun cikmaz;
//   - ama wagmi/viem'in injected connector'u `onDisconnect`te connector
//     durumunu TEMIZLER, `onChainChanged` ise yalnizca HALA BAGLIYSA zincir
//     kimligini gunceller. Temizlenmis durumda chainChanged hicbir seye
//     dokunmaz ve dapp "baglanti kesildi" ekraninda ASILI kalir.
// Bu yuzden donus gecisinde ONCE `connect` yayilir.
//
// BAYRAK NEDEN DISKTE (chrome.storage.session): "en son dapp'lere ne soyledik"
// bilgisi bu. Modul kapsaminda bir degisken MV3'te service worker uyudugunda
// (30 sn bosluk yeter) KAYBOLUR ve donus gecisinde `connect` sessizce
// atlanirdi. `session` (yerel degil) BILEREK: tarayici kapanip acildiginda
// sayfalar da yeniden yuklenir, yani saglayici zaten taze bir "bagli" durumla
// baslar -- bayragin da o anda sifirlanmasi DOGRUDUR.
const EVM_DISCONNECTED_KEY = 'evmProviderDisconnected'

async function setEvmDisconnected(value) {
  // storage.session eski Chrome surumlerinde yok; bayrak bir OPTIMIZASYON degil
  // ama YOKLUGU da yeni bir ariza uretmemeli -- hata yutulur, davranis Task 16a
  // oncesine (yalniz chainChanged) duser.
  try {
    await chrome.storage.session.set({ [EVM_DISCONNECTED_KEY]: value })
  } catch (e) {
    console.error('EVM baglanti bayragi yazilamadi:', e?.message || e)
  }
}

async function wasEvmDisconnected() {
  try {
    const stored = await chrome.storage.session.get(EVM_DISCONNECTED_KEY)
    return stored?.[EVM_DISCONNECTED_KEY] === true
  } catch (e) {
    console.error('EVM baglanti bayragi okunamadi:', e?.message || e)
    return false
  }
}

/**
 * Cuzdandan sayfaya EIP-1193 olayi (chainChanged, accountsChanged, connect,
 * disconnect) -- TEK govde, iki disa acik sarmalayici asagida.
 *
 * NEDEN SEKME HOSTNAME'I SUZGEC DEGIL: EVM oturumlari `resolveSenderOrigin`
 * ile, yani ISTEGI GONDEREN CERCEVENIN hostname'iyle anahtarlanir
 * (dappFunctions.js'teki iframe notu). Eskiden burasi sekmeleri `tab.url`in --
 * UST CERCEVENIN adresinin -- hostname'iyle suzuyordu; bir dapp iframe icinde
 * calisiyorsa `tab.url` dapp'in adresini HIC TASIMAZ (sarmalayici/aggregator
 * sitesinin adresidir). Sonuc: iframe'deki dapp disconnect/connect/chainChanged
 * olaylarini ASLA ALMIYORDU -- TON'a gecildiginde "Connected" yazmaya devam
 * ediyor ama her cagrisi 4901 aliyor, EVM'e donuldugunde de uyanma sinyali
 * gelmedigi icin sayfa yenilenene kadar olu kaliyordu.
 *
 * AYNI DEFEKT TON seridinde Gorev 14'te zaten bulunmus ve duzeltilmisti
 * (utils/tonDappFunctions.js `notifyTonDapp`); burasi O DESENIN EVM ikizidir.
 *
 * YENI PERMISSION EKLEMEDEN: `chrome.tabs.sendMessage(tabId, msg)` frameId
 * VERILMEDEN o sekmenin TUM cercevelerine ulasir ve content.js zaten HER
 * cercevede calisiyor (all_frames). Hedef hostname'ler mesajin ICINDE tasinir;
 * hangi cercevenin sayfaya ileteceginе content.js kendi
 * `window.location.hostname`iyle karsilastirarak karar verir.
 *
 * `url` SUZGECI DE KALKTI: sorgu yalnizca UST cerceve adresine bakar, yani
 * `about:blank` ya da bir uzanti sayfasi icindeki http iframe'i tasiyan sekme
 * sonuctan DUSERDI. Gecersiz sekmeler zaten sessizce reddedilir (.catch).
 *
 * SEKME BASINA TEK MESAJ, hostname basina DEGIL.
 *
 * Bu fonksiyonun ilk surumu bagli hostname BASINA ayri mesaj yolluyordu ve
 * gerekcesi "boylece ucuncu taraf bir cerceve kullanicinin dapp LISTESINI
 * ogrenmez" idi. O gerekce YANLISTI ve inceleme turunda curutuldu: ayni
 * cerceveye N ayri mesaj gittigi icin o betik N adin HEPSINI zaten goruyordu --
 * yani hicbir gizlilik kazanci yokken maliyet "sekme x bagli dapp" CARPIMINA
 * cikiyordu (20 dapp + 100 sekme = 2.000 sendMessage, her biri o sekmenin butun
 * cercevelerine dagitilarak).
 *
 * KABUL EDILEN ODUN, acikca: bagli hostname listesi ve olayin yuku (accountsChanged
 * durumunda kullanicinin EVM adresi) HER sekmedeki content.js'e ulasir. Bu
 * IZOLE DUNYADIR -- sayfa bu degerleri OKUYAMAZ ve content.js eslesmeyen
 * cercevede hicbir sey postMessage etmez (bkz. content.js'teki suzgec). Yani
 * sayfaya sizinti YOKTUR; odun, verinin ilgisiz renderer sureclerine tasinmasidir.
 *
 * REDDEDILEN ALTERNATIF -- CERCEVE KAYDI: content.js her cercevede yuklenirken
 * kendini kaydetseydi (tabId + frameId + hostname) yayin tam hedefli olurdu ve
 * bu odun ortadan kalkardi. Reddedildi cunku (a) kayit her iframe'in her
 * yuklenisinde bir `storage.session` yazimi demek -- reklam/widget cerceveleriyle
 * dolu bir sayfada tasarrufundan pahali, (b) kaydin eksik/bayat oldugu her
 * durumda olay SESSIZCE teslim edilmez ve bu, tam da bu turun duzelttigi ariza
 * sinifidir. Yayin GUVENILIR olmali; gizlilik odunu izole dunyayla sinirli.
 * `chrome.webNavigation` ile hedefleme de mumkun ama YENI BIR IZIN gerektirir
 * (manifest.config.js izinleri bilerek dar tutuyor).
 */
async function notifyDappHostnames(hostnames, method, result) {
    if (!Array.isArray(hostnames) || hostnames.length === 0) return

    const tabs = await chrome.tabs.query({})

    for (const tab of tabs) {
        if (tab.id === undefined || tab.id === null) continue
        chrome.tabs.sendMessage(tab.id, {
            target: 'wats_inpage',
            hostnames,
            method,
            result
        }).catch(() => {})
    }
}

// Notify all connected dapp tabs about an EIP-1193 event (chainChanged, accountsChanged)
async function notifyConnectedDapps(method, result) {
    try {
        const { dapps = {} } = await chrome.storage.local.get('dapps')
        await notifyDappHostnames(Object.keys(dapps), method, result)
    } catch (e) {
        console.error('notifyConnectedDapps error:', e)
    }
}

// Oturum anahtari yoksa (kilitli) WALLET_LOCKED. Gizli mod gecisi kasayi acmak
// zorunda (ilk giriste Gizli Hesap turetilir).
async function requireMasterKey() {
  const key = await getSessionMasterKey()
  if (!key) throw new Error('WALLET_LOCKED')
  return key
}

// HESAP DEGISIMININ EVM YARISI -- tek kural, tek tetikleyici (spec 6.1-3, 7.1; WalletConnect
// 1.8.3 birlesmesi). Sitelere giden `accountsChanged` ve hibe (dapps[*].accounts) guncellemesi
// YALNIZ `active_account` icin chrome.storage.onChanged dinleyicisinden gecer
// (handleActiveAccountChanged -> applyAccountSwitchToDapps): Header, hesap olusturma/ice
// aktarma yazicilari VE gizli mod gecisi (setPrivacyMode active_account'u yazar) ayni yoldan
// gider; burada ikinci bir EVM yayini olsaydi ayni gecis siteye IKI KEZ bildirilirdi.
//
// GIZLI HESAP ASLA duyurulmaz ve hicbir kayda yazilmaz: adresi bagli her siteye gitseydi
// siteler normal hesabi ve Gizli Hesap'i ayni tarayicida eslestirebilirdi. Bu yuzden
// `dappFacingAddress` Gizli Hesap'i "EVM'siz hesap" olarak sunar: planlayici kayitlara
// dokunmaz. GIRIS: BAGLI HER SITEYE (acik sekme sarti YOK; iframe icindeki dapp dahil) BIR kez
// `accountsChanged []` gider (gizli modda her site "bagli degil" gorunur). CIKIS: yalniz yeni
// genel hesabi izinli ACIK sekmeli siteler yeni listeyi alir (spec 23.2). Bu asimetri bilincli:
// kural dappAccountSync.js planAccountSwitch kural 1 ve 4'tedir, "acik sekme" sartini GIRISE geri
// koymak I1'i (iframe dapp'in "bagli degil"i ogrenememesi) yeniden acar.
//
// "Gizli Hesap mi" KIMLIKLE sorulur (isPrivateIdentity: bayrak YA DA kasadaki kayitla ayni
// adres / key / turetme yolu), yalniz bayrakla DEGIL: bir yazici bayragi dusurse bile adres
// hicbir siteye gitmez. `vaults` cagiranin DEPODAN okudugu kasalar.
function isPrivateForDapps(account, vaults) {
  return isPrivateIdentity(account, privateContextFrom(vaults))
}

// IMZACI Gizli Hesap mi? (depodaki kasalardan, KIMLIKLE: isPrivateIdentity). Fiyat gibi IKINCIL ve gizliligi
// ihlal edebilecek bir istegin atlanip atlanmayacagina karar vermek icin kullanilir. Depo okunamazsa `true`
// doner (FAIL-CLOSED): bilinmeyen imzaci icin ucuncu tarafa istek atilmaz.
async function isPrivateSigner(account) {
  try {
    const { vaults } = await chrome.storage.local.get('vaults')
    return isPrivateIdentity(account, privateContextFrom(vaults))
  } catch {
    return true
  }
}

// AKTIF hesap Gizli Hesap mi? (gizli mod acik mi). Alarm tikinin ikincil istekleri (CoW yoklamasi, kullanim
// ping'i) bununla karar verir. KIMLIKLE sorulur (isPrivateIdentity: `private` bayragi YA DA kasadaki kayitla ayni
// adres / key / turetme yolu), yalniz bayrakla DEGIL: bayragi dusmus eski bir Gizli Hesap kaydi da gizli moddur.
// Depo okunamazsa `true` doner (FAIL-CLOSED): bilinmeyen modda ucuncu tarafa istek atilmaz. Hesap hic yoksa
// (kurulum oncesi) `false`: gizli mod yok.
async function activeIsPrivate() {
  try {
    const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
    return isPrivateIdentity(active_account, privateContextFrom(vaults))
  } catch {
    return true
  }
}

// Hesap degisiminin Solana yarisi. Hem ACCOUNT_CHANGED hem gizli mod gecisi
// (announceAccountSwitch) BURADAN gecer; kural iki kopya olursa biri sessizce eskir.
//
// SOLANA SERIDI (K10 / spec 7.3.1). Uc kural BIRLIKTE gecerlidir:
//
// 1) `solana_dapps` DEGISTIRILMEZ. Kaydi yeni hesaba TASIMAK, origin'e
//    kullanicinin AYRI bir onayi OLMADAN baska bir hesap uzerinde yetki
//    vermek olurdu; SILMEK ise kullanici eski hesaba dondugunde oturumu
//    geri getiremezdi. Adres oldugu gibi kalir, boylece 6.1'in imzalayici
//    kilidi (SOLANA_DAPP_FROM_MISMATCH) yalnizca GERCEK uyusmazlikta cikar.
// 2) Bagli her origin'e `change -> {accounts: []}` gider. Wallet
//    Standard'da "adres yok" ara durumu yoktur; hesap kaldirilmis olsun
//    ya da sadece degismis olsun, dapp'in gordugu sey BOS accounts'tur.
// 3) Oturum ASKIYA alinir: sonraki imza istekleri 4.3.1'in 2. kapisinda
//    4100 alir ve dapp yeniden `connect` cagirmak zorunda kalir (kapi
//    handleSolanaSignTransaction, handleSolanaSignAndSend ve
//    handleSolanaSignMessage -- ucuncusu Task 55 fix turu 1'de eklendi).
//    Askiya alma bir BAYRAK degil, kapinin aktif hesabi okumasidir --
//    bu yuzden burada yazilacak bir sey YOKTUR.
//
// EVM yayini (onChanged) ile BAGIMSIZDIR: iki ad alani (window.ethereum / window.solana)
// birbirinden bagimsizdir (K6).
//
// KENDI try/catch'inde: Solana tarafinda `chrome.storage.local.get` ya da `notifySolanaDapp`
// firlatirsa cagiranin basarisini bozmamali -- hata izolasyonu serit bagimsizligi kadar
// bagimsiz olmali.
async function announceSolanaAccountsCleared() {
  try {
    const { solana_dapps = {} } = await chrome.storage.local.get('solana_dapps')
    for (const origin of Object.keys(solana_dapps)) {
      await notifySolanaDapp(origin, { event: 'change', payload: { accounts: [] } })
    }
  } catch (e) {
    console.error('ACCOUNT_CHANGED solana yayini:', e)
  }
}

// Gizli mod gecisinin duyurusu: EVM yarisi active_account onChanged dinleyicisinden gider
// (yukaridaki not); burada yalniz Solana yarisi kalir.
async function announceAccountSwitch() {
  await announceSolanaAccountsCleared()
}

// Gizli mod gecisleri GELIS SIRASIYLA TEK TEK uygulanir. Giris (Gizli Hesap
// turetme, kasa acma) saniyeler surebilir; bu sirada gelen bir cikis istegi
// setPrivacyMode'un "aktif hesap henuz gizli degil" dalinda sessizce yutulurdu ve
// kullanici gizli modda kalirdi. Zincirin kendisi asla reddedilmez: basarisiz bir
// gecis sonraki gecisleri kilitlememeli.
let privacyTransitionChain = Promise.resolve()

function runPrivacyTransition(task) {
  const run = privacyTransitionChain.then(task)
  privacyTransitionChain = run.catch(() => {})
  return run
}

// Ag degisimini EVM sitelerine yayinlar (disconnect / connect / chainChanged) ve
// dapps[*].chainId'yi gunceller. CHAIN_CHANGED dispatch'i (gizli modda yayin YAPILMAZ,
// bkz. handleChainChanged) ve gizli moddan cikistaki uzlastirma (reconcileDappChain) ayni
// govdeyi kullanir: "siradan bir ag degisimi ne yollardiysa" tam olarak onu yollamak icin.
async function broadcastChainChange(chainId, sendResponse) {
  // applyNetworkChange.js HER ag degisiminde (Solana DAHIL, bkz. kendi testi)
  // bu mesaji gonderir. Zincir EVM degilse burada SESSIZCE durulur: aksi halde
  // Solana'nin METIN chainId'si asagida `'0x' + 'solana-mainnet'.toString(16)`
  // ile (String.prototype.toString radix'i YOKSAYAR) GECERSIZ bir hex'e
  // ('0xsolana-mainnet') donusup butun bagli EVM dapp'lerine chainChanged
  // OLARAK YAYILIRDI ve `dapps[hostname].chainId`ye de bu hatali deger yazilirdi.
  //
  // KOD INCELEMESI (F9a): `chainId` karsilastirmasi isSameChainId ile yapilir,
  // KATI `===` ile DEGIL -- EVM kimlikleri hem sayi hem metin ('1'/1) dolasabiliyor
  // ve kati esitlik bunlari AYRI sayardi. Ayrica COZULEMEYEN bir chainId (found
  // undefined) ile "cozuldu ama EVM degil" (found=Solana) durumu BIRBIRINDEN
  // AYRILIR: ilki gercek bir hata (loglanir, `success:false` doner -- caller
  // (applyNetworkChange.js) yanitini okumasa da teshis konsolda kalir), ikincisi
  // KASITLI bir sessizlik degil, asagidaki disconnect bildirimidir.
  const found = supported_chains.find((c) => isSameChainId(c.chainId, chainId))
  if (!found) {
    console.error('CHAIN_CHANGED: bilinmeyen chainId, dapp bildirimi atlanir:', chainId)
    sendResponse({ success: false, error: 'Unsupported chain' })
    return
  }

  try {
    // KIMLIK kapisi (requireEvmVm), UC NOKTASI kapisi DEGIL. Burasi bir dapp
    // bildirim yolu; zincirin RPC'si acilmaz. Paketteki her EVM kaydinin rpc'si
    // dolu oldugu icin bugun ikisi ayni sonucu verir, ama kapi YAPILAN ISE gore
    // secilir: bkz. dappFunctions.js'teki ayni not.
    //
    // BIRLESTIRME NOTU: kapi artik EVM DISI HER ZINCIRI kapsiyor. Solana kaydi
    // `vm`, TON kaydi `kind` tasiyor ve TEK bir alana bakan her kontrol otekini
    // yanlis siniflandirirdi; chainVm TON sorusunu chainKind'e DEVRETTIGI icin
    // (utils/vm.js) burada tek kapi ikisini de yakalar. TON dali burada "hicbir
    // sey yayinlama" diyordu; asagidaki disconnect ONDAN DAHA IYIDIR ve TON icin
    // de dogrudur -- iki durumda da saglayici hicbir EVM zincirine bagli degil.
    requireEvmVm(found)
  } catch {
    // KOD INCELEMESI (F9b): "hicbir sey yapma" bagli bir dapp'i "Connected —
    // BNB Smart Chain" gosterirken birakiyordu, oysa eth_chainId ARTIK acik bir
    // hata donuyor -- dapp'in gordugu durum ile gercek durum AYRISIYORDU.
    // EIP-1193'un disconnect olayi tam bunun icin var: saglayici (biz) hicbir EVM
    // zincirine bagli degiliz, ama saglayicinin KENDISI (uzanti) hala orada.
    // Kod 4901 = "Chain Disconnected".
    await notifyConnectedDapps('disconnect', { code: 4901, message: 'Chain Disconnected' })
    // Donus gecisinde `connect` yayabilmek icin durum KAYDEDILIR
    // (bkz. EVM_DISCONNECTED_KEY notu).
    await setEvmDisconnected(true)
    // Solana/TON'a gecis: KASITLI, hata degil. `skipped` alani TON dalindan
    // korunuyor: cagiran bugun okumasa da "basarili ve yayin yapildi" ile
    // "basarili ama yayin yapilmadi" ayri seylerdir.
    sendResponse({ success: true, skipped: 'non-evm' })
    return
  }

  try {
    // Hex, COZULEN KAYITTAN ve TEK ureticiden (hexChainIdFor, dappFunctions.js)
    // uretilir; ham `chainId`den DEGIL:
    //   - yukaridaki arama isSameChainId ile yapiliyor, yani METIN bir EVM kimligi
    //     ('137') de cozuluyor. Ham degeri hexlemek `'137'.toString(16)` ile
    //     '0x137' uretirdi (String.prototype.toString radix'i YOKSAYAR); dogru
    //     cevap '0x89'.
    //   - hexChainIdFor ayrica NEGATIF (TON) ve tamsayi OLMAYAN (Solana'nin metin
    //     kimligi) degerleri eler: '0x-ef' / '0xsolana-mainnet' bicimleri artik
    //     YAPISAL OLARAK uretilemez.
    const hexChainId = hexChainIdFor(found)
    if (!hexChainId) {
      // requireEvmVm GECTI ama kaydin chainId'si hex'e cevrilemedi (eksik/0/negatif):
      // dapp'e uydurma bir kimlik yayilmaz.
      console.error('CHAIN_CHANGED: EVM kaydinin chainId si hex e cevrilemedi:', found?.chainId)
      sendResponse({ success: false, error: 'Unsupported chain' })
      return
    }

    // Update chainId in all connected dapps. Yazim TEK API'den (spec 7.1 madde 1):
    // updateDapps kilit altinda okur-degistirir-yazar; popup yazicilariyla ya da
    // wallet_revokePermissions ile yarisip onlarin degisikligini GERI almaz.
    // Davranis ayni: her kayitta chainId guncellenir (bozuk/nesne olmayan kayit atlanir).
    await updateDapps((dapps) => {
      for (const hostname of Object.keys(dapps)) {
        if (dapps[hostname] && typeof dapps[hostname] === 'object') {
          dapps[hostname].chainId = hexChainId
        }
      }
    })

    // DONUS GECISI (EVM-disi -> EVM): once `connect`, sonra `chainChanged`.
    //
    // KOSULA BAGLI, KOSULSUZ DEGIL: her EVM -> EVM zincir degisiminde
    // `connect` yaymak BUGUNKU EVM davranisini degistirirdi (connector'lar
    // onConnect'te dinleyicilerini yeniden kurar, "change" olaylarini
    // yeniden yayar). `connect` yalnizca dapp'lere EN SON `disconnect`
    // soylediysek anlamlidir.
    if (await wasEvmDisconnected()) {
      // EIP-1193 ProviderConnectInfo: tek zorunlu alan `chainId` (hex).
      await notifyConnectedDapps('connect', { chainId: hexChainId })
      await setEvmDisconnected(false)
    }

    // Notify all connected dapp tabs
    await notifyConnectedDapps('chainChanged', hexChainId)
    sendResponse({ success: true })
  } catch (e) {
    console.error('CHAIN_CHANGED error:', e)
    sendResponse({ success: false })
  }
}

// Gizli mod kapisinin ETKIN olup olmadigi: ozellik bayragi acik YA DA bayrak kapali
// baslangicta depoda kalmis bir Gizli Hesap'a cikis yapilamadi (A-M9). Ikinci durumda kapi
// fail-closed calisir: depodaki aktif hesap Gizli Hesap iken dapp yuzeyi acik kalamaz.
let privacyRollbackFailed = false
const privacyGateActive = () => PRIVACY_ENABLED || privacyRollbackFailed

// Gizli moddan cikista, sitelerin gordugu (donmus) zincir canli zincirden FARKLIYSA tek bir
// uzlastirma yollanir: siradan bir ag degisimi ne yollardiysa o (chainChanged; EVM disi
// donmus zincirden donuste once connect; EVM disi canli zincirde disconnect). Donmus kayit
// yoksa sitelerin ne gordugu bilinemez: HICBIR SEY yollanmaz (fail-closed). P5 (SP2 spec 4.9):
// cikista giris oncesi ag zaten geri yazildigi icin (restoreFrozenNetwork) bu fark ANA YOLDA
// yoktur ve olay gitmez; uzlastirma yalnizca geri yukleme kosulu saglanmayan durumlarin
// (kayit null / listede yok / cikis hesabi agi desteklemiyor) yoludur.
async function reconcileDappChain(frozen) {
  if (frozen === undefined) return
  const { currentNetwork: live } = await chrome.storage.local.get('currentNetwork')
  if (!live) return
  if (frozen && isSameChainId(frozen.chainId, live.chainId)) return
  await broadcastChainChange(live.chainId, () => {})
}

// CHAIN_CHANGED (yalniz cuzdan arayuzu). Aktif hesap Gizli Hesap iken ag degisiklikleri
// ne sitelere yayinlanir ne dapps[*].chainId'ye yazilir (A-I3): swap / kopru ekranlarinda
// secilen zincirler siteler icin zaman damgali bir yan kanal olurdu. Donmus kayit
// yoksa da yayin YAPILMAZ. Cikista reconcileDappChain farki tek olayla kapatir.
async function handleChainChanged(message, sendResponse) {
  try {
    if (privacyGateActive()) {
      const view = await readPrivacyView()
      if (view.isPrivate) {
        sendResponse({ success: true, skipped: 'private' })
        return
      }
    }
  } catch (e) {
    // FAIL-CLOSED: mod okunamadiysa sitelere bir sey yollanmaz.
    console.error('CHAIN_CHANGED gizlilik okumasi:', e)
    sendResponse({ success: false })
    return
  }
  await broadcastChainChange(message.chainId, sendResponse)
}

// Bir gizli mod gecisini uygular (spec 4.2). GELIS SIRASIYLA TEK TEK (runPrivacyTransition)
// calisir. Gecis GERCEKTEN modu degistirdiyse (giris ya da cikis) bekleyen TUM dapp onay
// pencereleri kapatilmis gibi iptal edilir (A-C1): normal modda acilmis bir CONNECT
// penceresinin "Baglan" dugmesi CANLI aktif hesabi okurdu.
async function applyPrivacyTransition(enabled) {
  const storage = chrome.storage.local
  const { language } = await storage.get('language')
  const before = await readPrivacyView(storage)
  // Girerken sitelerin o an gordugu ag, aktif hesap Gizli Hesap OLMADAN ONCE kaydedilir
  // (setPrivacyMode agi cevirebilir; donmus zincir bu cevirmeyi gostermemeli, A-M7).
  const snapshotYazildi = enabled && !before.isPrivate
  if (snapshotYazildi) await startPrivacyEntry(storage, before.currentNetwork)
  let result
  try {
    result = await setPrivacyMode(enabled, {
      storage,
      getMasterKey: requireMasterKey,
      announce: announceAccountSwitch,
      allChains: supported_chains,
      // P5 (spec 4.9): cikista giris oncesi (donmus) ag, hesap gecisiyle AYNI storage.set icinde geri
      // yuklenir; giriste verilmez. Kosul saglanmazsa (kayit yok / listede degil / hesap desteklemiyor)
      // setPrivacyMode bugunku networkFor davranisini surdurur.
      restoreNetwork: enabled ? undefined : before.frozen,
      // Arayuzun gordugu dil: kayitli secim yoksa tarayici dili (service worker'da window yok,
      // bu yuzden detectLanguage() degil saf yardimci).
      privateAccountName: effectiveLanguage(language, globalThis.navigator) === 'tr' ? 'Gizli Hesap' : 'Private Account',
    })
  } catch (e) {
    if (snapshotYazildi) await storage.remove(FROZEN_NETWORK_KEY).catch(() => {})
    throw e
  }
  // Mod GERCEKTEN degisti mi, DEPODAN sorulur (donus degerine degil): ikinci bir cikis
  // istegi ya da zaten gizli bir giris istegi hicbir seyi degistirmez ve onay pencerelerine
  // dokunmamalidir.
  const after = await readPrivacyView(storage)
  if (after.isPrivate === before.isPrivate) {
    // Mod degismedi: yazilan snapshot'i geri al.
    if (snapshotYazildi) await storage.remove(FROZEN_NETWORK_KEY).catch(() => {})
    return result
  }
  if (!after.isPrivate) await finishPrivacyExit(storage, before.frozen, after.activeAccount)
  await cancelPendingApprovals()
  return result
}

// Gizli moda giris yan etkisinin zincir yarisi: sitelerin o an gordugu ag donmus kayit
// olarak yazilir (ag kaydi hic yoksa null: "kayit var" = gecis tamam). PRIVACY_MODE_SET
// girisi (applyPrivacyTransition) ve depodan onarim (healPrivacyTransitionState) AYNI
// fonksiyonu kullanir, tipki cikis tarafindaki finishPrivacyExit gibi.
async function startPrivacyEntry(storage, currentNetwork) {
  await storage.set({ [FROZEN_NETWORK_KEY]: currentNetwork ?? null })
}

// P5 (SP2 spec 4.9): canli agi donmus (giris oncesi) kayda esitler. Ana yolda setPrivacyMode ag'i
// hesap yazimiyla birlikte zaten geri yazdi: canli ag donmusa esit, yazim olmaz. Onarim yolunda
// (hesabi mesajsiz yazan bir yuzey) ag henuz geri yazilmamistir ve burada yazilir. `account` cikis
// hesabidir; kosul setPrivacyMode ile AYNI yardimcidadir (restoreNetworkFor): kayit yok / null /
// listede degil / hesap agi desteklemiyorsa hicbir sey yazilmaz, uzlastirma eskisi gibi calisir.
async function restoreFrozenNetwork(storage, frozen, account) {
  const restore = restoreNetworkFor(account, frozen, supported_chains)
  if (!restore) return
  const { currentNetwork } = await storage.get('currentNetwork')
  const writes = restoreNetworkWrites(restore, currentNetwork)
  if (Object.keys(writes).length > 0) await storage.set(writes)
}

// Gizli moddan cikis yan etkisinin zincir yarisi: canli ag donmus (giris oncesi) agla esitlenir
// (restoreFrozenNetwork), farkli kaliyorsa tek uzlastirma yollanir, sonra donmus kayit silinir.
// PRIVACY_MODE_SET cikisi (applyPrivacyTransition) ve depodan onarim (healPrivacyTransitionState)
// AYNI fonksiyonu kullanir; kural iki kopya olursa biri sessizce eskir. Geri yazim dusse bile
// uzlastirma yine calisir (canli ag neyse siteler onu bilsin) ve kayit silinir.
async function finishPrivacyExit(storage, frozen, account) {
  try {
    await restoreFrozenNetwork(storage, frozen, account)
  } catch (e) {
    console.error('gizli mod cikisi ag geri yazimi:', e)
  }
  try {
    await reconcileDappChain(frozen)
  } catch (e) {
    console.error('gizli mod cikisi zincir uzlastirmasi:', e)
  }
  await storage.remove(FROZEN_NETWORK_KEY)
}

// GECIS YAN ETKILERININ KENDINI ONARMASI. Bekleyen onaylarin iptali ve donmus zincir
// kaydi PRIVACY_MODE_SET'e bagli kalsaydi, aktif hesabi baska yoldan degistiren bir
// yuzey onay pencerelerini acik, siteleri bayat zincirde birakirdi. Tetikleyiciler:
// ACCOUNT_CHANGED, servis calisani acilisi VE storage.onChanged (active_account): mesajsiz
// yazanlar (ornegin Gizli Hesap'tayken menu uzerinden yeni genel hesap eklemek) yalniz
// depoyu degistirir, mesaj yollamaz. Bu yuzden yan etkiler MESAJA degil DEPODAKI
// aktif hesaba bakar: "Gizli Hesap mi" (mevcut kimlik kurali) ile "donmus kayit var mi"
// ayni cevabi vermiyorsa gecis yari kalmistir ve tamamlanir:
//   - aktif hesap Gizli Hesap DEGIL ama donmus kayit var -> cikis yan etkileri
//   - aktif hesap Gizli Hesap ama donmus kayit YOK       -> giris yan etkileri
// Ikisi de PRIVACY_MODE_SET'in kullandigi islevlerle yapilir. Idempotenttir: PRIVACY_MODE_SET
// gecisi tamamladiysa (kayit ile mod uyumlu) hicbir sey yapmaz; gecislerle AYNI zincirde
// (runPrivacyTransition) calistigi icin yarim bir gecisi gormez. FAIL-CLOSED: depo
// okunamazsa hicbir sey yapilmaz.
async function healPrivacyTransitionState() {
  if (!PRIVACY_ENABLED) return
  const storage = chrome.storage.local
  const view = await readPrivacyView(storage)
  const kayitVar = view.frozen !== undefined
  if (view.isPrivate === kayitVar) return
  if (view.isPrivate) {
    await startPrivacyEntry(storage, view.currentNetwork)
  } else {
    await finishPrivacyExit(storage, view.frozen, view.activeAccount)
  }
  await cancelPendingApprovals()
}

// Hata cagiranin cevabini bozmaz (ACCOUNT_CHANGED yayini zaten yapildi); yalniz kaydedilir.
function reconcilePrivacyTransitionState() {
  return runPrivacyTransition(healPrivacyTransitionState).catch((e) => {
    console.error('gizli mod gecis onarimi:', e)
  })
}

async function handlePrivacyModeSet(message, sendResponse) {
  if (!PRIVACY_ENABLED) {
    sendResponse({ success: false, error: 'PRIVACY_DISABLED' })
    return
  }
  // Yalniz gercek boolean: `enabled: 'true'` ya da eksik alan sessizce "false"
  // sayilip kullaniciyi gizli moddan cikarmamali.
  if (typeof message.enabled !== 'boolean') {
    sendResponse({ success: false, error: 'INVALID_ENABLED' })
    return
  }
  try {
    const result = await runPrivacyTransition(() => applyPrivacyTransition(message.enabled))
    sendResponse({ success: true, enabled: result.enabled, address: result.account?.address ?? null })
  } catch (e) {
    sendResponse({ success: false, error: e?.message || 'PRIVACY_FAILED' })
  }
}

// ACILIS GERI ALMA (A-M9): bayrak KAPALI baslayan arka plan, depoda aktif hesabi Gizli Hesap
// kalmis bir profil bulursa (bayrak geri alindi ya da gelistirme profili uretime tasindi)
// normal cikis gecisini calistirir: son genel hesaba don, duyur, bekleyenleri iptal et.
// Dapp istekleri bu bitene kadar BEKLETILIR (handleRuntimeMessage); cikis mumkun degilse
// privacyRollbackFailed kapiyi fail-closed acik tutar (her site "bagli degil" gorunur).
let privacyStartup = null

async function rollbackPrivateAccountOnStart() {
  try {
    if (typeof chrome.storage?.local?.get !== 'function') return
    const view = await readPrivacyView()
    if (!view.isPrivate) return
    await runPrivacyTransition(() => applyPrivacyTransition(false))
  } catch (e) {
    console.error('gizli mod acilis geri almasi basarisiz:', e)
    privacyRollbackFailed = true
  }
}

// Kapi degiskeni YALNIZ atama bittikten sonra temizlenir: async islev erken donerse
// (ornegin chrome.storage eksik) govdesi atamadan ONCE bitmis olur ve bir finally icindeki
// temizleme atamanin altinda kalirdi; privacyStartup sonsuza dek cozulmus bir promise
// olarak kalir, her dapp mesaji privacyStartup.then dalina tekrar girerdi. Burada temizleme
// promise'in KENDI .then'inde, yani atamadan sonra (mikro gorev) yapilir.
function startPrivacyStartup() {
  const run = rollbackPrivateAccountOnStart()
  privacyStartup = run
  run.then(() => {
    if (privacyStartup === run) privacyStartup = null
  })
}

if (!PRIVACY_ENABLED) startPrivacyStartup()
else reconcilePrivacyTransitionState() // acilista yarim kalmis gecisi depodan onar

async function notifyDappTab(hostname, method, result) {
    try {
        await notifyDappHostnames(hostname ? [hostname] : [], method, result)
    } catch (e) {
        console.error('notifyDappTab error:', e)
    }
}

// Alarm YALNIZCA YOKSA kurulur.
//
// NEDEN: `chrome.alarms.create` AYNI ADLA cagrildiginda mevcut alarmi IPTAL
// EDIP yerine yenisini kurar -- ilk tetikleme her seferinde "simdi + 1 dakika"ya
// KAYAR. Bu satir modul ust seviyesinde, yani service worker'in HER dogusunda
// calisiyor.
//
// Bu dala kadar zararsizdi (port tek seferlikti; SW olunce arayuz bir daha hic
// baglanmiyordu, dolayisiyla SW de bir daha dogmuyordu). Artik arayuz kopmada
// yeniden BAGLANIYOR (utils/popupPort.js) ve `chrome.runtime.connect()` SW'yi
// UYANDIRIR:
//
//   SW dogar -> alarm 60 sn'ye kurulur -> ~30 sn atalet -> SW oluru -> port kopar
//   -> ~250 ms sonra arayuz yeniden baglanir -> SW dogar -> alarm YINE 60 sn'ye...
//
// Yani vade HIC dolmaz: paneli/popup'i acik birakip masadan kalkan bir
// kullanicida `shouldLock` bir kez bile cagrilmaz ve zaman asimi kilidi
// (lock_timer 1/5/10/30/60) HIC gelmez.
//
// `?.` savunmasi SART: background.js'i import eden arka plan test takimlarinin
// chrome stub'inda `alarms.get` tanimli olmayabilir; ciplak bir cagri modul
// kapsaminda TypeError atip o takimlarin hepsini kirardi.
chrome.alarms?.get?.(ALARM_NAME)?.then?.((mevcut) => {
  if (!mevcut) chrome.alarms?.create?.(ALARM_NAME, { periodInMinutes: 1 })
})?.catch?.(() => {})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  // GIZLI SIPARIS yoklamasi (Plan 2 Task 8). Kilitli cuzdanda da calisir: anahtar
  // gerekmez, yalniz SilentSwap okumasi yapilir. Hata alarm dinleyicisini dusurmez.
  if (alarm.name === PRIVATE_ORDERS_ALARM) {
    // Bayrak kapaliyken gizli modun HICBIR davranisi yok: depoya dokunulmaz, artik kalmis
    // alarm temizlenir (alarmlar guncellemeyi atlatabilir).
    if (!PRIVACY_ENABLED) {
      chrome.alarms?.clear?.(PRIVATE_ORDERS_ALARM)
      return
    }
    await pollPrivateOrders().catch((e) => console.error('[private] yoklama basarisiz:', e))
    return
  }
  // Tek seferlik rozet yenilemesi (T16 M5): bir siparis sonradan iade edilebilir hale gelecekti.
  // Ayni bayrak kapisi; rozetin kendisi mod ve kilit durumuna gore karar verir.
  if (alarm.name === PRIVATE_BADGE_ALARM) {
    if (!PRIVACY_ENABLED) {
      chrome.alarms?.clear?.(PRIVATE_BADGE_ALARM)
      return
    }
    try {
      const orders = await listOrders()
      await updatePrivateOrdersBadge(orders)
      await scheduleRefundBadgeAlarm(orders)
    } catch (e) {
      console.error('[private] rozet alarmi basarisiz:', e)
    }
    return
  }
  if (alarm.name === ALARM_NAME) {
    // TON ucret kurtarmasi `session_active` KONTROLUNUN USTUNDE BASLAR. Altina
    // konursa kurtarma KILITLI cuzdanda hic calismaz - oysa kurtarmanin gerektigi
    // an TAM OLARAK kullanicinin uzaklastigi ve cuzdanin kilitlendigi andir
    // (odemesi yarim kalan islem, kullanici basinda olmadigi icin yarim kalmistir).
    // Anahtar GEREKMEZ: imzali govde zaten diskteki makbuzda.
    //
    // BASLAR ama BEKLENMEZ. tonFeeRelay'in zaman asimi/AbortController'i YOK ve
    // tonSeqnoFor canli bir zincir cagrisi yapiyor; ustelik tonFeeRecovery'nin
    // modul duzeyindeki kilidi AYNI askidaki sozu SONRAKI tike de veriyor.
    // Beklenseydi, takilan TEK bir istek pes pese butun tikleri bloklar,
    // shouldLock/lockWallet HIC calismaz ve otomatik kilit - bir GUVENLIK kontrolu
    // - ag yuzunden ACIK TARAFA duserdi. `.catch` yalnizca askidaki sozu
    // sessizlestirir; hatanin kendisini recoverTonFees zaten logluyor.
    const recovering = recoverTonFees().catch(() => {})

    // Bekleyen CoW emirlerinin yoklamasi AYNI kalipla (spec 5.6, K10): `session_active`
    // kontrolunun USTUNDE baslar (popup kapaliyken ve kilitli cuzdanda da emirler izlenir),
    // BEKLENMEZ (CoW'a takilan bir istek kilit kararini geciktiremez), finally'de beklenir.
    // Bayraktan BAGIMSIZ; bekleyen kayit yoksa poller hic ag istegi atmaz. GIZLI MOD: ozel modda yoklama DURUR
    // (pollCowOrdersSafe modu okur); kilit karari bundan etkilenmez.
    const cowPolling = pollCowOrdersSafe()

    // Faz 3 iade talebi AYNI kalipla (plan Task 11, spec 6.7): `session_active` kapisinin USTUNDE
    // (kilitli cuzdanda ve ucret bayragindan bagimsiz), BEKLENMEZ (takilan bir istek shouldLock'i
    // geciktiremez), finally'de beklenir. Anahtar gerekmez: talep yalniz kayittaki makbuzu gonderir.
    const refundClaiming = claimRefundsSafe()

    // Ucret tahsilati ise tersi: yalniz cuzdan ACIKKEN ve kilit karari VERILDIKTEN sonra (kilit karari
    // alindiysa asla tetiklenmez). Degisken try'dan once tanimli ki finally bekleyebilsin.
    let feeSettling = Promise.resolve()

    try {
      const { lastActiveTime, session_active, lock_timer } = await chrome.storage.local.get(['lastActiveTime', 'session_active', 'lock_timer'])

      if (!session_active) return

      // Kullanicinin Ayarlar > Kilit Suresi secimi burada okunur. Onceden sabit 15
      // dakika kullaniliyordu, yani "Asla" ve "Hemen" dahil her secenek etkisizdi.
      if (shouldLock(lock_timer, lastActiveTime)) {
        await lockWallet()
      } else {
        feeSettling = settleCowFeesSafe()
      }
    } finally {
      // `finally` yukaridaki erken `return`da da calisir. Isleyici kurtarma
      // bitmeden donerse MV3 devam eden isi kesebilir - ve kilitli cuzdan tam
      // olarak kurtarmanin GEREKTIGI durum. Kilit karari ARTIK VERILDI, yani
      // takilan bir istek onu geciktiremez.
      await cowPolling
      await refundClaiming
      await feeSettling
      await recovering
    }
  }
})

// Gunluk kullanim istatistigi ping'i (bkz. utils/analyticsPing.js). Cuzdan verisi
// gonderilmez; opt-out, gizli hesap, gunde-1 ve yeniden deneme bekleme kapilari
// o modulde.
//
// YENI ALARM YOK: mevcut dakikalik checkInactivity tikine IKINCI dinleyici.
// background.lockAlarm.test.js alarm create/get SAYISINI ve onAlarm[0]'in kilit
// dinleyicisi oldugunu kilitliyor; bu dinleyici kilit dinleyicisinden SONRA
// kaydolur ve onun mantigina DOKUNMAZ (kilit bir GUVENLIK kontrolu). Ayrica ilk
// ping kurulumdan ~1 dk sonra gider; ayri ve seyrek bir alarm yeni kurulumu
// saatlerce saymazdi.
//
// async + try/catch: ping yan bir ozellik, hicbir hata baska bir akisi
// etkilememeli (chrome stub'larinda getManifest/i18n olmayabilir).
// Islem sayaci (bkz. utils/analyticsPing.js countAction). Sayim ani = tx hash / userOpHash /
// emir kimligi ALINDI; kabul edildigi belirsiz sonuc SAYILMAZ. Her akisin KENDI basari
// satirinda akis basina TEK cagri (merkezi nokta bilerek yok). Fire-and-forget: sayac
// hicbir akisi geciktirmez ve bozmaz. Kapilar (bayrak, tercih, gizli hesap) countAction'da.
//
// GIZLI MOD kapisi IKI KATMANLI (ping ile ayni): burada kimlikle hesaplanir (activeIsPrivate: `private` bayragi YA
// DA kasadaki kayitla ayni kimlik; depo okunamazsa true = FAIL-CLOSED, sayilmaz) ve countAction depodaki
// `active_account.private === true` bayragina ayrica bakar. Gizli Hesap aktifken hicbir sey sayilmaz ve depoya
// yazilmaz (eksik sayim serbest, fazla sayim yasak). Gizli akislara sayac noktasi EKLENMEZ.
async function countAnalyticsGated(kind, extra = {}) {
  const privateMode = await activeIsPrivate()
  await countAction({ storage: chrome.storage.local, kind, buildEnabled: ANALYTICS_ENABLED, privateMode, ...extra })
}
// `chainId` yalniz transfer/swap/bridge icin anlamli: ag anahtari kapali listeden turetilir
// (networkKeyForChain), ham zincir kimligi depoya/telle gitmez.
function countAnalytics(kind, chainId) {
  if (!ANALYTICS_ENABLED) return
  try {
    const extra = (chainId !== undefined && chainId !== null && (kind === 'transfer' || kind === 'swap' || kind === 'bridge'))
      ? { network: networkKeyForChain(chainId) }
      : {}
    void countAnalyticsGated(kind, extra).catch(() => {})
  } catch { /* yan ozellik: sessiz */ }
}
// Basarisiz gonderim/takas/kopru: ayni kapilar, ag yok. Yalniz uc kind kabul edilir.
function countAnalyticsFailure(kind) {
  if (kind !== 'transfer' && kind !== 'swap' && kind !== 'bridge') return
  countAnalytics(kind + 'Failed')
}

// Dapp islemi AYNI SEND_TRANSACTION mesajini kullanir (Dapp.vue). Yalniz cuzdanin KENDI
// Gonder ekrani `countAs: 'transfer'` ekler; alan yoksa SAYILMAZ (eksik sayim kabul,
// fazla degil).
function countOwnTransfer(message) {
  if (message?.message?.countAs === 'transfer') countAnalytics('transfer', message.message.chainId)
}
function countOwnTransferFailure(message) {
  if (message?.message?.countAs === 'transfer') countAnalyticsFailure('transfer')
}

async function pingAnalytics() {
  // Derleme bayragi KAPALIYKEN hicbir istek gitmez ve kimlik uretilmez (bkz.
  // utils/featureFlags.js: politika + bir kerelik bildirim hazir olmadan yayina cikmasin).
  if (!ANALYTICS_ENABLED) return
  try {
    await runAnalyticsPing({
      storage: chrome.storage.local,
      post: (body) => axios.post(
        (import.meta.env.VITE_API_URL || 'http://localhost:8000') + '/analytics/ping',
        body,
        { timeout: 8000 },
      ),
      version: chrome.runtime.getManifest().version,
      locale: pingLocale(chrome.i18n?.getUILanguage?.()),
      // GIZLI MOD kapisi KIMLIKLE hesaplanir (gizli-mod cok-ag spec 4.7 satir 27, 0b-M): bayragi dusmus eski bir
      // Gizli Hesap kaydi da ping'i durdurur. Depo okunamazsa true (fail-closed): ping gitmez.
      privateMode: await activeIsPrivate(),
    })
  } catch { /* yan ozellik: sessiz */ }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) pingAnalytics()
})

// "Hemen" secildiyse SON acik arayuz kapandiginda kilitle.
//
// Karar neden bir SAYIMA bagli: yan panel ayni anda birden fazla pencerede acik
// olabilir ve Chrome paneli pencere kapanisinda / uzanti guncellemesinde yeniden
// yukler. Tek bir kopmayi "kullanici cikti" saymak, kullanici hala ekranin
// onundeyken -- hatta imza akisinin ortasinda -- kilitlerdi.
//
// Bekleme penceresi (3 sn) yeniden yuklemeyi kilitten ayirir: o sure icinde yeni
// bir port gelirse karar duser. Politikanin tamami utils/uiRegistry.js'te.
const uiRegistry = createUiRegistry({
  graceMs: 3000,
  onEmpty: async () => {
    try {
      const { lock_timer, session_active } = await chrome.storage.local.get(['lock_timer', 'session_active'])
      if (!session_active) return
      if (normalizeLockTimer(lock_timer) === LOCK_IMMEDIATE) await lockWallet()
    } catch (e) {
      console.error('Son arayuz kapanisinda kilitleme basarisiz:', e)
    }
  },
})

chrome.runtime.onConnect.addListener((port) => {
  if (!isUiPortName(port.name)) return

  // AD YETMEZ, GONDERICI DE DOGRULANIR.
  //
  // Port adi BAGLANAN TARAFIN sectigi bir dizgedir; kimlik degildir. Mesaj
  // dagiticisi kokeni zaten `isWalletUiMessage(sender)` ile kontrol ediyor --
  // kayit defteri artik "Hemen" kilidinin TEK sinyali oldugu icin iki katman
  // AYNI siniri kullanmali. Bugun somurulebilir degil (`externally_connectable`
  // yok, content.js `runtime.connect` cagirmiyor) ama sinir kendini
  // savunmali: uzantinin kendi kokeninden GELMEYEN bir port, cuzdani acik
  // tutan bir "arayuz" olarak sayilamaz.
  if (!isWalletUiMessage(port.sender)) return

  uiRegistry.add(port)
})

// SW ACILISINDA bir kez: arayuz gercekten kapaliysa "Hemen" kilidi burada gelir.
// Gerekcenin tamami utils/uiRegistry.js -> bootCheck().
uiRegistry.bootCheck()

// Diskte kalan eski sırların temizliği. Koşulsuz ve idempotent; bilinçli olarak
// data_version migration'ına bağlanmadı: o yalnızca onInstalled'da çalışıyor ve
// içinde erken return'ler + throw edebilen bir ağ çağrısı var.
//
// ⚠️ BU SÜRÜM GERİ ALINAMAZ. jwk silindikten sonra ESKİ sürümlere dönülemez: eski kod
// jwk'yı zorunlu tutuyordu (Login, ChangePassword, ShowPhrases, ShowPrivateKey,
// UnlockVault hepsi `if (!jwk) throw`), dolayısıyla geri alınan bir sürümde HİÇBİR
// kullanıcı giriş yapamaz. Bu commit'i revert ederek geri dönmeyin; düzeltme
// gerekiyorsa ileri bir sürümle çıkın.
async function cleanupLegacyStorage() {
  try {
    // 1) Master key eskiden burada DÜZ METİN duruyordu: kasaları açan anahtar,
    // şifrelediği verinin tam yanında. Artık hiç yazılmıyor.
    const { jwk } = await chrome.storage.local.get('jwk')
    if (jwk !== undefined) {
      await chrome.storage.local.remove('jwk')

      // Anahtarı diskte OLAN kullanıcı: silmek diskteki kopyayı mantıksal olarak
      // kaldırır ama LevelDB'de fiziksel iz kalabilir. Eski anahtarı gerçekten
      // devre dışı bırakmanın tek yolu şifre değişimi (yeni salt + yeniden
      // şifrelenmiş kasalar). Ana ekranda bir kez öneriliyor.
      await chrome.storage.local.set({ needsPasswordRotation: true })
    }

    // 2) v1->v2 migration'ının aldığı tam kasa yedeği. Hiçbir yerde okunmuyor ve
    // yeniden şifrelenmiyor: şifre değiştirilse bile ESKİ şifre bu kopyayı açmaya
    // devam ediyordu.
    //
    // Yalnızca migration'ın tamamlandığı kanıtlıysa silinir. Yarım kalmış bir
    // migration'da (data_version < hedef) bu yedek kullanıcının tek kurtarma
    // kopyasıdır, ona dokunulmaz.
    const { data_version, vaults_v1_backup } = await chrome.storage.local.get(['data_version', 'vaults_v1_backup'])

    if (vaults_v1_backup !== undefined && (data_version || 0) >= TARGET_DATA_VERSION) {
      await chrome.storage.local.remove('vaults_v1_backup')
    }
  } catch (e) {
    console.error('Eski depo temizligi basarisiz:', e)
  }
}

// Bagli hesabi ARTIK VAR OLMAYAN Solana oturumlarini temizler.
//
// DURUST NOT (spec 4.3): kardesi disconnectOrphanedTonSessions bugun HICBIR
// cagirandan tetiklenmiyor (tonDappFunctions.js:111-114), cunku bu depoda
// hesap/kasa SILME akisi YOK. Solana'ninki de bugun cogu zaman BOS donecek.
// Yine de baglaniyor: `vaults` yalnizca silme ile degil yedekten geri yukleme
// ve migration ile de degisir, ve bir silme ekrani eklendiginde tetikleyici
// ZATEN yerinde olur -- TON'da olmadigi icin o is bugun eksik kaldi. TON
// seridi burada BILEREK baglanmadi: ayri bir degisikliktir.
//
// `vaults` DOGRUDAN gecirilir: hesap anahtarlarinin TEK gercek kaynagi budur;
// `active_account` yalniz SECILI hesabi bilir, TUMUNU degil.
async function sweepOrphanedSolanaSessions() {
  try {
    const { vaults = [] } = await chrome.storage.local.get('vaults')
    await disconnectOrphanedSolanaSessions(vaults)
  } catch (e) {
    console.error('sweepOrphanedSolanaSessions error:', e)
  }
}

chrome.runtime.onStartup.addListener(async () => {
  // setPopup KALICI DEGIL: tarayici yeniden baslayinca manifest'teki
  // default_popup geri gelir. Modu burada yeniden uygulamak ZORUNLU.
  await applySurfaceForState()
  await cleanupLegacyStorage()
  await repairRpcFormat()
  await checkAndRecoverPendingTxs()
  await recoverTonFees()
  await sweepOrphanedSolanaSessions()
})

// Tarayici yeniden acilinca alarm silinmis olabilir. AYRI dinleyici: yukaridaki blogun
// sirasina (kaynak metin kilitleri) dokunulmaz; bu bir mesajdan degil acilistan tetiklenir.
chrome.runtime.onStartup.addListener(() => {
  rearmPrivateOrdersAlarm()
})

chrome.runtime.onInstalled.addListener(async () => {
  await applySurfaceForState()
  await cleanupLegacyStorage()
  await repairRpcFormat()
  await checkAndRecoverPendingTxs()
  await recoverTonFees()
})

// LCX HISSE SATIRLARI (Bolum 2, Gorev 5): tarayici acilisinda ve kurulum / guncellemede satirlar depodan yuklenir ve (gizli degilse)
// en cok 1 saat bayatsa tazelenir. AYRI dinleyiciler: yukaridaki bloklarin sirasina ve gizli mod geri almasina dokunulmaz; her biri
// kendi hatasini yutar (satir tazelemesi baska bir acilis adimini asla engellemez). Govde lcxStockRowsStartup'tadir.
chrome.runtime.onStartup.addListener(() => lcxStockRowsStartup())
chrome.runtime.onInstalled.addListener(() => lcxStockRowsStartup())

// `vaults` degistigi anda supurge. SADECE `vaults`: bu depoda saniyede birkac
// yazim olur (current_transactions, prices, current_request...) ve hepsinde
// supurgeyi calistirmak her yazimda iki fazladan okuma demektir.
//
// OPSIYONEL cagri BILINCLIDIR: yedi mevcut arka plan kosum takimi
// (background.evmGates / solanaSend / tonProof / ...) chrome.storage stub'inda
// `onChanged` TANIMLAMIYOR; ciplak bir cagri modul kapsaminda TypeError atip
// background.js'i import eden HER testi kirardi. MV3'te bu API her zaman
// vardir -- opsiyonellik yalnizca stub'lar icindir.
chrome.storage.onChanged?.addListener?.((changes, area) => {
  if (area !== 'local') return
  // Gizli mod yan etkileri DEPODAKI aktif hesabi izler, hangi yol yazmis olursa olsun
  // (ACCOUNT_CHANGED mesajsiz yazanlar dahil). PRIVACY_MODE_SET / ACCOUNT_CHANGED'in kendi
  // yazimlari da buraya duser: heal gecislerle AYNI seri zincirde (runPrivacyTransition)
  // ve idempotent calistigi icin yarim bir gecisi gormez, tamamlanmis gecisi tekrarlamaz.
  if (changes.active_account) {
    reconcilePrivacyTransitionState()
    // Rozet yalniz gizli modda gorunur: mod degisince yeniden hesaplanir. Bayrak kapaliyken
    // (magaza surumu) gizli modun HICBIR davranisi yoktur: depo okunmaz, rozete dokunulmaz.
    if (PRIVACY_ENABLED) updatePrivateOrdersBadge().catch(() => {})
  }
  if (!changes.vaults) return
  sweepOrphanedSolanaSessions()
  // YUZEY DAVRANISI KASA DURUMUNA BAGLI, o yuzden kasa degisince YENIDEN kurulur.
  // Iki yon de gerekli: kurulum bitince (ilk kasa yazilir) kullanici ikona
  // bastiginda panelini geri almali; cuzdan sifirlanirsa (kasa silinir) ikon
  // yeniden kuruluma goturmeli. Yeniden uygulamamak, kurulumunu bitirmis
  // kullaniciyi ikon tiklamasinin hicbir sey acmadigi bir durumda birakirdi.
  applySurfaceForState().catch((e) => console.error('Yuzey modu yenilenemedi:', e))
})

/** Kurulmus bir cuzdan var mi? Okunamazsa VAR sayilir: bilinmeyen durumda
 *  kullaniciyi cuzdanindan etmektense fazladan bir yuzey acmak yeglenir. */
async function hasVaults() {
  try {
    const { vaults } = await chrome.storage.local.get('vaults')
    return Array.isArray(vaults) && vaults.length > 0
  } catch {
    return true
  }
}

/**
 * Yuzey davranisini DURUMA gore kur.
 *
 * Cuzdan YOKKEN kullanicinin tek isi kurulumdur; ikon tiklamasinda bir de panel
 * acmak, kurulum sekmesiyle AYNI ANDA ve ondan BAGIMSIZ bir yuzey gostermek olur.
 * Kurulum modu ikon tiklamasini arka plana dusurur ve yalnizca sekme acilir.
 *
 * Kurulum modu KURULAMAZSA (eski tarayici, eksik API) normal moda DUSULUR --
 * yuzeysiz birakmaktansa fazladan bir yuzey.
 */
async function applySurfaceForState() {
  if (!(await hasVaults())) {
    if (await applySetupMode()) return
  }
  await applyUiMode(await readStoredUiMode())
}

// SW her uyandiginda modu uygula. onStartup yalnizca TARAYICI acilisinda kosar;
// SW ise ~30 saniyede bir olup yeniden doguyor ve bu arada baska bir uzanti
// guncellemesi ya da profil senkronu setPopup'i sifirlamis olabilir.
// `.catch` SART: top-level'da beklenmeyen bir red SW'yi cokertir.
applySurfaceForState().catch(() => {})

// EMNIYET AGI + KURULUM KARARI. Ikon tiklamasi buraya YALNIZCA popup yolu
// bosken VE panel otomatik acilmiyorken duser (bkz. utils/uiMode.js) -- yani
// kurulum modunda her zaman, panel modunda hic.
//
// Kullanici hareketi gecici bir aktivasyon penceresidir: `sidePanel.open()`
// oncesinde UZUN bir bekleme yapilamaz. `hasVaults()` tek bir hizli depo
// okumasidir; yine de sira onemli: KURULUM dalinda panel HIC acilmadigi icin
// aktivasyon penceresi zaten kullanilmiyor.
chrome.action?.onClicked?.addListener?.(async (tab) => {
  if (!(await hasVaults())) {
    await openOnboardingTab()
    return
  }
  if (typeof chrome.sidePanel?.open !== 'function') return
  try {
    await chrome.sidePanel.open({ windowId: tab.windowId })
  } catch (e) {
    console.error('Yan panel acilamadi:', e)
  }
})

// VAR OLAN SEKME ONE GETIRILIR, YENISI ACILMAZ. Kurulumunu yarida birakip ikona
// tekrar basan kullanici her basista yeni bir sekme acsaydi, hem ekran dolardi
// hem de HANGI sekmede kaldigi belirsizlesirdi -- gizli ifadesini yazdigi sekme
// onlardan biri.
async function openOnboardingTab() {
  const url = chrome.runtime.getURL('onboarding.html')
  try {
    const acik = await chrome.tabs.query({ url })
    if (acik?.length) {
      await chrome.tabs.update(acik[0].id, { active: true })
      if (acik[0].windowId != null) await chrome.windows?.update?.(acik[0].windowId, { focused: true })
      return
    }
  } catch (e) {
    // Sorgu basarisizsa (izin/stub) yeni sekme acmaya DEVAM: kullanicinin
    // kuruluma ulasamamasi, fazladan bir sekmeden daha kotu.
    console.warn('Kurulum sekmesi aranamadi:', e?.message)
  }
  try {
    await chrome.tabs.create({ url })
  } catch (e) {
    console.error('Kurulum sekmesi acilamadi:', e)
  }
}

// BURADA "SW yeniden dogdu" DUYURUSU YOK -- bilerek.
//
// Eskiden bir `SW_READY` yayini vardi ve hicbir arayuz onu DINLEMIYORDU: yorumu
// var olmayan bir kurtarma yolunu anlatiyor, yani yanlis guven uretiyordu.
// Yayindan beklenen sey (acik arayuzler yeniden baglansin) zaten OZERK olarak
// saglaniyor: utils/popupPort.js kopmada kendi kendine yeniden baglanir ve
// `chrome.runtime.connect()` SW'yi uyandirir. Ayri bir uyanma sinyaline gerek
// yok; eklenecekse once onu DINLEYEN taraf yazilmali.

const EXTENSION_ORIGIN = chrome.runtime.getURL('')

// Bir zincir kaydinin ISTENEN AKISTA calisip calismadigini dogrular.
//
// Bu isleyicilerin hepsi `found.rpc[0].url` okuyor. TON'un rpc listesi TASARIM
// GEREGI BOS oldugu icin oradan gecen bir TON kimligi "Cannot read properties of
// undefined (reading 'url')" TypeError'i uretiyordu: kullaniciya anlamsiz, loglarda
// yaniltici. Daha kotusu, hatanin ADI yoktu - arayuz bunu "baglantinizi kontrol edin"
// gibi gosterebiliyordu.
//
// Kapi arayuzdekinin AYNISINI okur (chainSupportsFlow, utils/chainKind.js): tek
// politika tablosu, iki katman. Arayuz kapisi atlansa bile burasi tutar.
function assertChainFlow(chain, flow) {
  if (!chainSupportsFlow(chain, flow)) {
    throw new Error(`CHAIN_UNSUPPORTED_FOR_FLOW:${flow}:${chain?.name || chain?.chainId}`)
  }
}

// Dapp trafigi content.js uzerinden geldigi icin sender.url her zaman ilgili
// SAYFANIN http(s) adresidir. Eklentinin kendi sayfalari (popup, onboarding)
// chrome-extension:// ile baslar - kullanici etkinligi olarak yalnizca bunlar sayilir.
function isWalletUiMessage(sender) {
  if (typeof sender?.url === 'string') return sender.url.startsWith(EXTENSION_ORIGIN)

  // sender.url beklenmedik sekilde bos gelirse: content script'ten gelen mesajlarda
  // sender.tab HER ZAMAN doludur. Tab yoksa mesaj eklentinin kendi sayfasindandir.
  // Bu yedek olmadan yanlis negatif, kullaniciyi calisirken kilitlerdi.
  return !sender?.tab
}

const refreshSession = async () => {
  await chrome.storage.local.set({ lastActiveTime: Date.now() })
}

async function unlockWalletSession(masterKeyJwk) {
  await chrome.storage.session.set({ sessionMasterKeyJwk: masterKeyJwk })
  await refreshSession()
  await chrome.storage.local.set({ session_active: true })
  // Gizli mod rozeti kilit durumunu izler (kilit acilinca sayi yeniden gorunur). Hatasi acmayi bozmaz.
  await updatePrivateOrdersBadge().catch(() => {})
  // Faz 3: kilit acilisinda bekleyen ATS ucretini ode. BEKLENMEZ (acilis yaniti gecikmez); hata sizmaz.
  settleCowFeesSafe()
}

async function lockWallet() {
  await chrome.storage.session.remove('sessionMasterKeyJwk')
  await clearBundlerTokens()
  // Bakiye anlik goruntusu ve ATS yakit onbellegi (oturum depolari) kilitlenince kalmaz.
  // Hata yutulur; kilidi bozmaz.
  await clearSessionCaches()
  // Turetilmis TON ifadeleri de bir SIRDIR: kilitlenince bellekte kalmamali.
  clearTonMnemonicCache()
  await chrome.storage.local.set({ session_active: false })

  // Kilitli cuzdanda arac cubugunda gizli etkinlik sayisi kalmamali (omuz ustu gozlem). Rozet
  // sirlar silindikten ve kilit bayragi yazildiktan SONRA yenilenir ve BEKLENMEZ: takili ya da
  // yavas bir rozet yenilemesi (depo okumalari, badgeQueue) kilidi geciktirmemeli ya da bozmamali
  // (T16 M1). Oturum anahtari artik yok, bu yuzden yenileme bos rozet yazar.
  updatePrivateOrdersBadge().catch(() => {})

  chrome.runtime.sendMessage({ type: 'SESSION_EXPIRED' }).catch(() => {})
}

async function isUnlocked() {
  const { sessionMasterKeyJwk } = await chrome.storage.session.get('sessionMasterKeyJwk')
  return sessionMasterKeyJwk !== undefined
}

async function createWalletInstance(account, provider) {
  // 1. Session'dan Master Key JWK'sını al
  const { sessionMasterKeyJwk } = await chrome.storage.session.get('sessionMasterKeyJwk')
  if (!sessionMasterKeyJwk) throw new Error("Wallet locked. Please enter your password.")

  // 2. JWK'yı tekrar kullanılabilir CryptoKey formatına çevir
  const masterKey = await crypto.subtle.importKey(
    'jwk',
    sessionMasterKeyJwk,
    { name: 'AES-GCM' },
    true,
    ['encrypt', 'decrypt']
  )

  // 3. İlgili kasanın (vault) şifreli verisini diskten çek
  const { vaults } = await chrome.storage.local.get('vaults')

  // Kasa once `key` ile, ancak bulunamazsa adres ile aranir. Yalnizca adrese
  // bakildiginda ayni adres iki kasada bulunabildigi icin (HD hesabin private
  // key'i ayrica ice aktarilirsa) HD kasa once geliyor, ice aktarilmis hesap
  // "Encrypted data not found" alarak HIC imzalayamiyordu.
  const targetVault = findVaultForAccount(vaults, account)
  if (!targetVault) throw new Error("Vault not found")

  // 4A. İçe Aktarılmış Hesap Kontrolü (Private Key)
  if (account.type === 'imported' || account.type === 'privateKey') {
    if (account.importedSecret) {
      // HD kasaya yükseltilmiş ama içinde barınan eski Private Key
      const privateKey = await decryptSecret(account.importedSecret, masterKey, targetVault.id)
      return new Wallet(privateKey, provider)
    } else if (targetVault.type === 'privateKey') {
      // Henüz yükseltilmemiş, kasanın kendisi Private Key olan durum
      const privateKey = await unlockVault(masterKey, targetVault)
      return new Wallet(privateKey, provider)
    }
    throw new Error("Encrypted data not found for imported account")
  }

  // 4B. HD Cüzdan Kontrolü (Mnemonic)
  if (account.type === 'hd') {
    const mnemonic = await unlockVault(masterKey, targetVault)
    if (!mnemonic.includes(" ")) throw new Error("Invalid Mnemonic.")
    
    const derivationPath = account.derivationPath || `m/44'/60'/0'/0/${account.index}`
    const masterNode = HDNodeWallet.fromPhrase(mnemonic, null, "m")
    const derivedNode = masterNode.derivePath(derivationPath)
    
    return provider ? derivedNode.connect(provider) : derivedNode
  }

  throw new Error("Invalid account type")
}

/**
 * Aktif hesabin Solana adresini dondurur; yoksa TURETIR ve diske yazar.
 *
 * Tembel turetme zorunlu: ed25519 anahtari ancak kasa acikken uretilebilir ve
 * ESKI KURULUMLARDA bu alanlar hic yok. Acilista zorla turetmek her acilista
 * parola istemek demekti.
 *
 * `account.address` (EVM) ASLA ezilmez: kod tabaninda `address.toLowerCase()`
 * ile eslesen onlarca cagri noktasi var ve base58 buyuk/kucuk harf duyarlidir —
 * kucultulen bir Solana adresi sessizce baska bir adrese donusur.
 */
async function resolveSolanaAddress() {
  const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
  if (!active_account) throw new Error('NO_ACTIVE_ACCOUNT')

  // Kural TEK YERDE (accountSupport): secp256k1 sirrindan ed25519 turetilemez.
  if (isSolanaUnsupportedAccount(active_account)) throw new Error('SOLANA_UNSUPPORTED_ACCOUNT')

  // Zaten turetilmis: kasayi ACMADAN don. Aksi halde her bakiye yenilemesi
  // kasa cozumu tetiklerdi.
  if (active_account.solanaAddress && active_account.solanaPublicKey) {
    return { address: active_account.solanaAddress, publicKey: active_account.solanaPublicKey }
  }

  const { sessionMasterKeyJwk } = await chrome.storage.session.get('sessionMasterKeyJwk')
  if (!sessionMasterKeyJwk) throw new Error('WALLET_LOCKED')

  const masterKey = await crypto.subtle.importKey(
    'jwk', sessionMasterKeyJwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']
  )

  const targetVault = findVaultForAccount(vaults, active_account)
  if (!targetVault) throw new Error('VAULT_NOT_FOUND')

  // Kasa TIPI kapisi (accountSupport, spec §8 R1). Burada eskiden mnemonic'in
  // bosluk icerip icermedigine bakan bir sezgi vardi ve 24 kelimelik TON
  // ifadesi GECIYORDU: bip39.mnemonicToSeed saf PBKDF2'dir, checksum dogrulamaz.
  // Kapi unlockVault'tan ONCE -- kullanmayacagimiz sirri cozmenin sebebi yok.
  assertSolanaDerivable(active_account, targetVault)

  const mnemonic = await unlockVault(masterKey, targetVault)
  // Eski bosluk sezgisinin tasidigi ikinci is: bos/cozulememis sir. O KORUNUR.
  if (!mnemonic) throw new Error('SOLANA_UNSUPPORTED_ACCOUNT')

  const derived = await deriveSolanaAddress(mnemonic, active_account.index ?? 0)

  // Kayitli bir adres varsa turetilenle AYNI olmali. Ayrilirsa baska bir hesabin
  // anahtari kullaniliyordur; sessizce ustune yazmak kullaniciyi kendi parasini
  // goremedigi bir adrese baglar.
  if (active_account.solanaAddress && active_account.solanaAddress !== derived.address) {
    throw new Error('DERIVED_ADDRESS_MISMATCH')
  }

  // Eslesme `key` ile YAPILIR ama iki taraf da DOLU olmali. Kontrolsuz
  // `a.key === active_account.key` yazilirsa, hesabin key'i yoksa
  // `undefined === undefined` TRUE olur ve turetilen adres BUTUN kasalardaki
  // key'siz her hesaba damgalanir - kullanici alakasiz hesaplarini, fonlarini
  // goremedigi bir adrese baglanmis bulur. deriveAccount.js:16 ve
  // crypto-utils.js:351 ayni korumayi zaten uyguluyor; sira da onlarla ayni:
  // once key, key yoksa adres.
  //
  // Adrese YALNIZCA active_account.key HICBIR SEKILDE yoksa dusulur - bir
  // kayitta key eksik olup active_account'ta VARSA (tutarsiz veri) adrese
  // KAYMAZ, o kayit eslesmemis sayilir: yanlis hesaba yazmaktansa hic
  // yazmamak tercih edilir.
  //
  // Yazma alani ayrica targetVault ILE SINIRLI (findVaultForAccount zaten
  // AYNI onceligi kullanarak bu vault'u bulmustu) - "baska bir kasada ayni
  // adresle eslesen ILGISIZ hesap" riskini (bkz. createWalletInstance'daki
  // yorum: "ayni adres iki kasada bulunabilir") baska bir kasaya hic
  // dokunmayarak tamamen ortadan kaldirir.
  const matchesActiveAccount = (a) => !!a && (
    (!!a.key && !!active_account.key && a.key === active_account.key) ||
    (!active_account.key && !!a.address && !!active_account.address &&
      a.address.toLowerCase() === active_account.address.toLowerCase())
  )

  const nextVaults = (vaults || []).map(vault => {
    if (vault !== targetVault) return vault
    return {
      ...vault,
      accounts: (vault.accounts || []).map(a =>
        matchesActiveAccount(a)
          ? { ...a, solanaAddress: derived.address, solanaPublicKey: derived.publicKey }
          : a)
    }
  })

  await chrome.storage.local.set({
    vaults: nextVaults,
    active_account: {
      ...active_account,
      solanaAddress: derived.address,
      solanaPublicKey: derived.publicKey
    }
  })

  return derived
}

/**
 * Solana transferini imzalar ve yayinlar.
 *
 * Imza ARKA PLANDA atilir: anahtar hicbir zaman popup'a cikmaz.
 *
 * Bekleyen kayit YAYIN BASARILI OLDUKTAN SONRA yazilir. Once yazilsaydi ve yayin
 * duseydi, golge bakiye hic gerceklesmemis bir gonderiyi 24 saat boyunca duserdi.
 */
/**
 * Bekleyen Solana kaydini yazar. Hata FIRLATMAZ -- hata ADINI doner (yoksa null).
 *
 * Cagiranin elinde HER IKI cagri noktasinda da bir IMZA var, yani islem zincire
 * gitmis olabilir. Boyle bir noktada yazma hatasini yukari firlatmak, cagirana
 * "gonderim basarisiz" dedirtir; kullanici TEKRAR gonderir ve FARKLI imzali
 * ikinci bir transfer zincire gider - CIFT GONDERIM. Bu yuzden yazma hatasi
 * AYRI bir alan olarak raporlanir, akisi kesmez.
 *
 * withStorageList (saveOrUpdateTxInStorage icinde) KULLANILIR: dogrudan get->set
 * yapan bir yazim, ayni anda HEARTBEAT'ten tetiklenen checkAndRecoverPendingTxs'in
 * kendi get->set'iyle YARISA girer.
 *
 * Donen deger FALSY OLAMAZ: cagiran onunla "defter tutulamadi mi?" sorusunu
 * soruyor, bos bir mesaj yaniti "sorun yok"a cevirirdi.
 */
async function writeSolanaPendingRecord({ signature, from, to, amount, mint }) {
  try {
    // Adresler KUCULTULMEZ: base58 buyuk/kucuk harf duyarlidir ve kucultulen bir
    // adres gecmis ekraninda BASKA bir adrese donusur.
    await saveOrUpdateTxInStorage({
      hash: signature,
      chainId: SOLANA_CHAIN_ID,
      from_address: from,
      to_address: to,
      value: String(amount),
      asset: mint,
      receipt_status: 'pending',
      block_timestamp: new Date().toISOString(),
    })
    return null
  } catch (e) {
    console.error('[solana] bekleyen kayit yazilamadi:', e)
    return e?.message || e?.name || 'PENDING_RECORD_WRITE_FAILED'
  }
}
// Akis baslamadan once firlatilan kapi/onkosul hatalari: gonderim denemesi sayilmaz.
const SOLANA_UNCOUNTED_FAILURES = new Set(['NO_ACTIVE_ACCOUNT', 'SOLANA_UNSUPPORTED_ACCOUNT', 'WALLET_LOCKED', 'VAULT_NOT_FOUND', 'DERIVED_ADDRESS_MISMATCH'])
async function sendSolanaTransfer({ to, mint, amount, decimals }) {
  const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
  if (!active_account) throw new Error('NO_ACTIVE_ACCOUNT')
  if (isSolanaUnsupportedAccount(active_account)) throw new Error('SOLANA_UNSUPPORTED_ACCOUNT')

  const { sessionMasterKeyJwk } = await chrome.storage.session.get('sessionMasterKeyJwk')
  if (!sessionMasterKeyJwk) throw new Error('WALLET_LOCKED')

  const masterKey = await crypto.subtle.importKey(
    'jwk', sessionMasterKeyJwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']
  )

  const targetVault = findVaultForAccount(vaults, active_account)
  if (!targetVault) throw new Error('VAULT_NOT_FOUND')

  // Kasa TIPI kapisi (accountSupport, spec §8 R1). Eski bosluk sezgisi
  // TON ifadesini BIP39 sanip GECIRIYORDU; unlockVault'tan ONCE calisir.
  assertSolanaDerivable(active_account, targetVault)

  const mnemonic = await unlockVault(masterKey, targetVault)
  if (!mnemonic) throw new Error('SOLANA_UNSUPPORTED_ACCOUNT')

  const keypair = await deriveSolanaKeypair(mnemonic, active_account.index ?? 0)
  const from = keypair.publicKey.toBase58()

  // Kayitli adresle ayrilirsa BASKA bir hesabin anahtariyla imza atiliyordur:
  // kullanicinin baska bir hesabinin fonlari, bu hesap icin onayladigini
  // sandigi bir isleme harcanir.
  if (active_account.solanaAddress && active_account.solanaAddress !== from) {
    throw new Error('DERIVED_ADDRESS_MISMATCH')
  }

  const ctx = await prepareTransferContext({ from, to, mint })
  const { transaction } = buildTransferPlan({ from, to, mint, amount, decimals, ...ctx })

  // Imzalayici GERCEK bir PublicKey ile kurulur (`from` zaten yukarida dogrulandi):
  // Transaction._compile() imzaci anahtarini mesajin kendi hesap listesiyle
  // `.equals()` ile karsilastirir, bu da PublicKey'nin ic `_bn` alanini ister.
  // keypair.publicKey dogrudan kullanilirsa (ornegin baska bir turetme yolundan
  // gelmis, PublicKey OLMAYAN bir nesne olursa) bu karsilastirma sessizce degil,
  // acikca patlar; toPublicKey(from) ayni degeri HER ZAMAN gercek bir PublicKey
  // olarak uretir.
  const fromKey = toPublicKey(from)
  transaction.sign({ publicKey: fromKey, secretKey: keypair.secretKey })

  // verifySignatures VARSAYILAN (ACIK) birakilir: bu, imzanin fee payer ile
  // GERCEKTEN eslesip eslesmedigini yayindan ONCE, yerel olarak ve bedava
  // dogrulayan tek katmandir. /solana/rpc preflight'i (send.js) FARKLI ve
  // DAHA GEC calisan bir kontroldur -- ayri sebeplerle basarisiz olabilir veya
  // atlanabilir. Burasi kapatilirsa yanlis anahtarla imzalanmis (ornegin ileride
  // bir refactor'un yanlis keypair'i kullanmasi durumunda) bir islem sessizce
  // yayina gider ve kullanici bosa ucret oder.
  const serialized = transaction.serialize().toString('base64')

  // IMZA ARTIK BELLIDIR -- yayindan DOKUZ SATIR ONCE.
  //
  // `transaction.sign()` imzayi yukarida uretti ve `serialize()` ona DOKUNMADI
  // (yalnizca ayni baytlari tel bicimine yazar). Eskiden bu deger ATILIYOR ve
  // imza SADECE RPC'nin donus degerinden ogreniliyordu. Sonucu su: yanit
  // KAYBOLURSA -- dugum islemi KABUL ETTIKTEN SONRA -- elimizde hicbir sey
  // kalmiyor, sendSolanaTransfer firlatiyor, bekleyen kayit YAZILMIYOR ve
  // kullaniciya "tekrar deneyin" deniyor. ConfirmTransaction.vue `isSubmitting`i
  // `finally`de temizledigi icin Onayla dugmesi ANINDA yeniden tiklanabilir
  // durumda ve ikinci tiklama prepareTransferContext'i yeniden calistirip TAZE
  // bir blockhash alir: FARKLI imzali IKINCI bir transfer zincire gider.
  //
  // Bu, asagidaki defter-tutma catch'inin ZATEN cozdugu senaryonun ta kendisi;
  // orada imza elimizde oldugu icin dogru sey yapiliyordu. Ayni akil yurutme
  // bir adim YUKARI tasindi.
  const localSignature = base58Encode(transaction.signature)

  let signature
  try {
    signature = await broadcastSignedTransaction(serialized)
  } catch (e) {
    const code = e?.message || e?.name || ''

    // KESIN reddedilen yayin (preflight hatasi, gecersiz blockhash, yetersiz
    // bakiye, 4xx) BUGUNKU davranisini KORUR: islem zincire GITMEDI, bekleyen
    // kayit yazmak yalan olurdu ve "tekrar deneyin" DOGRU tavsiyedir.
    if (!isAmbiguousBroadcastError(code)) throw e

    // BELIRSIZ dusus (zaman asimi / 5xx): dugum islemi kabul etmis OLABILIR.
    // Kayit BURADA yazilir -- imza yereldir, RPC'ye ihtiyaci yoktur -- ve
    // cagirana "durum bilinmiyor, gecmise bak" denir. checkAndRecoverPendingTxs
    // zaten getSignatureStatuses'i `searchTransactionHistory: true` ile sorgular
    // (bkz. fetchSolanaResolution): islem gercekten gittiyse kayit kendiliginden
    // basariya doner, gitmediyse suresi dolunca temizlenir.
    console.warn('[solana] yayin BELIRSIZ dustu, imza kaydediliyor:', code)
    const bookkeepingError = await writeSolanaPendingRecord({ signature: localSignature, from, to, amount, mint })
    return bookkeepingError
      ? { signature: localSignature, broadcastStatusUnknown: true, broadcastError: code, bookkeepingError }
      : { signature: localSignature, broadcastStatusUnknown: true, broadcastError: code }
  }

  // Yayin KABUL EDILDI (broadcastStatusUnknown dali yukarida dondu, SAYILMAZ).
  countAnalytics('transfer', 'solana-mainnet')

  // Kayit YAYINDAN SONRA. Adresler KUCULTULMEZ: base58 buyuk/kucuk harf
  // duyarlidir ve kucultulen bir adres gecmis ekraninda baska bir adrese donusur.
  //
  // withStorageList (saveOrUpdateTxInStorage icinde) KULLANILIR: dogrudan
  // get->set yapan bir yazim, ayni anda HEARTBEAT'ten tetiklenen
  // checkAndRecoverPendingTxs'in kendi get->set'iyle YARISA girer ve hangisi
  // sona kalirsa digerinin yazdigi kaydi EZER (txStorage.js'in var olma
  // sebebi tam olarak bu). withStorageList ayrica bozuk/dizi-olmayan bir
  // anahtari sessizce [] 'e indirger; ham yol bunu yapmiyordu.
  const bookkeepingError = await writeSolanaPendingRecord({ signature, from, to, amount, mint })
  return bookkeepingError ? { signature, bookkeepingError } : { signature }
}

// TON anahtari: createWalletInstance'in ed25519 karsiligi.
//
// Ayni kaynaktan (session masterKey + kasa) beslenir, ayni hatalari atar. Anahtar
// DONDURULMEZ, yalnizca imzalayan tarafa verilir ve cagri bitince kapsam disina cikar.
//
// TURETME BURADA YAPILMAZ — `tonIdentityForAccount`a devredilir.
//
// Eskiden burada `tonSecretForAccount` + `deriveTonAccount(secret, account, { testnet })`
// vardi, yani turetmenin IKINCI bir kopyasi. Ve o kopya `secretKind` GECIRMIYORDU:
// TON kasasindan cikan ifade `value.includes(' ')` sezgisine dusuyor, BIP39 dalina
// giriyordu. bip39.mnemonicToSeed saf PBKDF2'dir — saglama dogrulamaz, FIRLATMAZ —
// yani gecerli gorunumlu ama YANLIS bir W5 adresi ve o adresin anahtari uretiliyordu.
// Gorunum yolu (tonIdentityForAccount, secretKind GECIRIYOR) baska bir adres
// gosterdigi icin sonuc en kotu sekliydi: kullanici A adresini gorup B'nin
// anahtariyla imzaliyor — gonderimler hic ulasmiyor, jetton sahibi yanlis
// hesaplaniyor, takas ayni sekilde.
//
// Cozum ikinci kopyayi duzeltmek DEGIL, KALDIRMAK: gorunum ve imzalama artik ayni
// govdeden geciyor, dolayisiyla sapma YAPISAL OLARAK imkansiz. `vault.type` ->
// `secretKind` esleme de tek yerde (tonIdentity.js:secretKindForVault) kaliyor.
async function createTonKeyPair(account, { testnet = false } = {}) {
  const { sessionMasterKeyJwk } = await chrome.storage.session.get('sessionMasterKeyJwk')
  if (!sessionMasterKeyJwk) throw new Error("Wallet locked. Please enter your password.")

  const masterKey = await crypto.subtle.importKey(
    'jwk', sessionMasterKeyJwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']
  )

  const { vaults } = await chrome.storage.local.get('vaults')

  return await tonIdentityForAccount(masterKey, vaults, account, { testnet })
}

async function resolveAccount(messageData) {
  if (messageData.account && typeof messageData.account === 'object') {
    return messageData.account;
  }
  const { active_account } = await chrome.storage.local.get('active_account')
  if (!active_account) throw new Error("Active account not found")
  return active_account
}

// ---- ILK ALIM KAPISI (tokenize hisse; spec ilk-alim-kapisi) --------------------------------------
// YETKILI KAPI BURADADIR: her edinme isleyicisi (swap, swapQuote, bridge, getBridgeQuote, ATS ucret
// teklifleri, CoW) ag cagrisindan ve herhangi bir 'queued' kaydindan ONCE getStockGate() sorar; arayuz
// (useStockGate) yalnizca aynadir. Kapi derleme zamani bayragina BAGLI DEGILDIR (K9).
//
// Tembel ve TEK ornek: kural onbellegi ve IP oturum onbellegi SW omru boyunca paylasilir. Kurulum yalniz saf
// nesneler kurar (ag / depo IO'su yok): ilk edinme istegine kadar hicbir sey calismaz, hisse olmayan swap / teklif
// ciktilarinda ve BSC disi kopru hedeflerinde hic kurulmaz.
let stockGateRuntime = null

function getStockGate() {
  if (stockGateRuntime) return stockGateRuntime
  stockGateRuntime = createStockGate({
    // Kapi CIKTI tarafini sorar: katalog hissesi ya da emekli xStocks adresi (K28).
    stockIssuer: stockOutputIssuer,
    rulesClient: createRulesClient({
      base: import.meta.env.VITE_API_URL || 'http://localhost:8000',
      bundled: BUNDLED_ELIGIBILITY_RULES,
    }),
    bridgeStockChainIds,
  })
  return stockGateRuntime
}

// Ucret teklifi isleyicileri (atsSwapFeeQuote, atsBridgeFeeQuote) kapi retini mevcut catch'in tasidigi KODLU
// hataya cevirir: catch -> { success:false, error:'STOCK_GATE:<NEDEN>', code:'STOCK_GATE' }. Arayuz kodu
// ATS engel kartina degil kapi bandina baglar (useAtsOpFee, Task 18).
function stockGateRefusal(g) {
  return Object.assign(new Error(stockGateError(g.reason)), { code: 'STOCK_GATE' })
}

// Kopru HEDEFI kapiya girmeli mi? Esitzamanli: hedef katalog hissesi ya da hedef zincir koprude hisse edinilebilen
// bir zincir ise true. Aksi halde (ETH -> ARB gibi) kapi HIC sorulmaz (sifir ek async). Adres kirpilarak sorulur.
function bridgeTargetGated(toChain, toTokenAddress) {
  const address = typeof toTokenAddress === 'string' ? toTokenAddress.trim() : toTokenAddress
  return Boolean(stockOutputIssuer(toChain, address)) || bridgeStockChainIds().includes(Number(toChain))
}

// Tek ic aksiyon (messageGate INTERNAL_ACTIONS ile AYNI commit). Govde try / catch icindedir; beklenmeyen hata
// KAPALI karar doner. Govdesizdir (K34): mesajdaki alanlar yok sayilir; yanit kural tablosundaki HER ihracciyi tek anlik
// goruntuden verir (Bolum 2: tablo-gudumlu, sabit iki ihracci degil) ve her ihraccinin 3 anahtarli ({ decision, reason,
// ipCountry }) karari kapinin sonucundan ACIK alan listesiyle kurulur. Beklenmeyen hatada anahtarlar zorunlu iki + gomulu
// tablonun ihraccilaridir (kapinin tabloya ulasilamayan yoluyla ayni kume), hepsi CHECK_FAILED.
const STOCK_GATE_STATUS_FAILED = Object.freeze({ decision: 'BLOCKED', reason: 'CHECK_FAILED', ipCountry: null })

async function stockGateStatus(message, sendResponse) {
  try {
    const g = await getStockGate().status()
    sendResponse(Object.fromEntries(
      Object.entries(g).map(([issuer, v]) => [issuer, { decision: v.decision, reason: v.reason, ipCountry: v.ipCountry }]),
    ))
  } catch {
    sendResponse(Object.fromEntries(issuerKeysOf(BUNDLED_ELIGIBILITY_RULES).map((issuer) => [issuer, { ...STOCK_GATE_STATUS_FAILED }])))
  }
}

function deserializeTx(tx) {
  const out = {}
  for (const [key, value] of Object.entries(tx)) {
    if (["value", "gasLimit", "maxFeePerGas", "maxPriorityFeePerGas"].includes(key)) {
      if (value !== undefined && value !== null && value !== "") out[key] = BigInt(value)
    } else {
      out[key] = value
    }
  }
  return out
}

const transactionQueue = [];
let isQueueRunning = false;

async function processQueue() {
  if (isQueueRunning) return;
  isQueueRunning = true;
  while (transactionQueue.length > 0) {
    const task = transactionQueue.shift();
    try {
      await task();
    } catch (e) {
      console.error("Queue task error:", e);
    }
  }
  isQueueRunning = false;
}

// Bu fonksiyon bircok yerden AWAIT EDILMEDEN cagriliyor (waitPromise devamlari,
// relay geri cagrilari). Kendi get->set'ini yapan es zamanli cagrilar birbirini
// eziyordu; ozellikle relay'in yazdigi txHash kayboluyor ve islem sonsuza dek
// 'processing' kaliyordu. Yazmalar artik siraya giriyor (utils/txStorage.js).
const updateTxStatus = async (id, status, data = {}, accountKey) => {
  await withStorageList(CURRENT_TRANSACTIONS, async (current_transactions) => {
    const existingIndex = current_transactions.findIndex(t => t.id === id);
    if (existingIndex !== -1) {
      current_transactions[existingIndex] = {
        ...current_transactions[existingIndex],
        status,
        meta: { ...current_transactions[existingIndex].meta, ...data }
      };
    } else {
      // GIZLI MOD (spec 7.3): kayit HANGI hesaptan acildigini tasir; liste aktif
      // tarafa gore suzulur. Okuma KUYRUGUN ICINDE (withStorageList async geri
      // cagriyi bekler): disarida okumak ardisik guncellemelerin sirasini bozabilirdi.
      // accountKey AYRICA verilmisse (gizli siparis: kuyruga girerken kabul edilen taraf)
      // yazim anindaki aktif hesaba BAKILMAZ: kuyrukta beklerken mod degismis olabilir.
      let cardKey = accountKey
      if (cardKey === undefined) {
        const { active_account } = await chrome.storage.local.get('active_account');
        cardKey = active_account?.key || null
      }
      current_transactions.unshift({ id, status, meta: data, timestamp: Date.now(), accountKey: cardKey });
    }
    return current_transactions;
  });
}

// Gecmis kartinin okudugu TOKEN KIMLIGI. Cozulemeyen alan HIC yazilmaz: buraya
// konan her dize chrome.storage.local'da kaliciya doner ve gorunum tarafi
// `v-if` ile ayirt edemedigi bos bir degeri "veri var" sanip yer tutucuyu
// bastirir.
//
// Logo tokenLogo() ile cozulur -- sunucu `image`i BSC/ETH'te NESNE, TON
// jettonlarinda DIZE donduruyor (olcum: utils/tokenLogo.js basi) ve `.large`
// okumak jetton satirlarini gri yer tutucuya dusuruyordu. Yedek `null` verilir:
// '/default-token.png' saklamak, gercekte cozulememis bir logoyu depoya
// cozulmus gibi yazardi.
const tokenIdentityMeta = (token) => {
  if (!token) return {}
  const logo = tokenLogo(token, null)
  return {
    ...(token.symbol ? { symbol: token.symbol } : {}),
    ...(token.name ? { tokenName: token.name } : {}),
    ...(logo ? { tokenLogo: logo } : {}),
  }
}

// Takas ve koprude kart IKI token gosterir: ayni cozumleme, farkli anahtarlar.
const swapPairMeta = (fromToken, toToken) => {
  const from = tokenIdentityMeta(fromToken)
  const to = tokenIdentityMeta(toToken)
  return {
    ...(from.symbol ? { fromSymbol: from.symbol } : {}),
    ...(from.tokenLogo ? { fromLogo: from.tokenLogo } : {}),
    ...(to.symbol ? { toSymbol: to.symbol } : {}),
    ...(to.tokenLogo ? { toLogo: to.tokenLogo } : {}),
  }
}

// ALICI, `tx.to` DEGILDIR. Token transferinde `tx.to` TOKEN KONTRATIDIR; parayi
// alan adres cagri verisinin ICINDE durur.
//
// TANIMADIGIMIZ bir cagri "gonderim" SAYILMAZ ve alan HIC yazilmaz. `tx.to`ya
// dusmek, `approve`/router takasi/mint gibi hicbir para TASIMAYAN islemlerde
// dokunulan sozlesmeyi kartta ok ile "alici" diye gosteriyordu; dapp yolu
// (Dapp.vue) mesaja alici koymadigi icin kartta gorunen TEK sey o adresti.
// Adres DOGRULANABILIR bir iddiadir -- yanlisi, hic olmayanindan kotudur.
// Cozulemeyince kimlik satiri kendini gizler (TxIdentityLine.vue).
const ERC20_TRANSFER_SELECTOR = '0xa9059cbb'   // transfer(address,uint256): alici 1. parametre
const TRANSFER_FROM_SELECTORS = new Set([      // alici 2. parametre
  '0x23b872dd',                                // transferFrom(address,address,uint256)
  '0x42842e0e',                                // safeTransferFrom(address,address,uint256)
  '0xb88d4fde',                                // safeTransferFrom(address,address,uint256,bytes)
  '0xf242432a',                                // ERC-1155 safeTransferFrom(...,uint256,uint256,bytes)
  '0x2eb2c2d6',                                // ERC-1155 safeBatchTransferFrom(...) - diziler 2.den SONRA
])

// ABI parametreleri 32 BAYTLIK pencerelerdir; adres pencerenin SON 20 baytidir.
// Elle 34/74 saymak yerine indeks hesaplanir: ikinci parametreye gecerken ayni
// kalibi yeniden turetmek kaydirma hatasi uretiyordu.
//
// PENCERE DOGRULANIR, yalnizca OLCULMEZ. Cagri verisi DAPP'TEN geliyor ve
// dogrulanmis degil (Dapp.vue cozumleyemedigi veriyi HAM haliyle geciriyor):
// yalniz uzunluga bakmak kartta '0xzzzz...zzzz' gibi uydurma bir "adres"
// cizdirmeye yetiyordu. Ust 24 karakterin SIFIR olmasi da sarttir -- dolu bir
// ust yarim, o pencerenin adres DEGIL baska bir tip oldugunu soyler.
const ADRES_PENCERESI = /^0{24}([0-9a-fA-F]{40})$/

const addressParam = (data, index) => {
  const start = 10 + index * 64
  if (data.length < start + 64) return undefined
  const esles = data.substring(start, start + 64).match(ADRES_PENCERESI)
  return esles ? '0x' + esles[1] : undefined
}

const evmRecipient = (tx) => {
  const data = typeof tx?.data === 'string' ? tx.data : ''
  // Native gonderimde cagri verisi YOKTUR; orada `tx.to` gercekten alicidir.
  if (!data || data === '0x') return tx?.to || undefined

  const selector = data.slice(0, 10).toLowerCase()
  if (selector === ERC20_TRANSFER_SELECTOR) return addressParam(data, 0)
  if (TRANSFER_FROM_SELECTORS.has(selector)) return addressParam(data, 1)
  return undefined
}

// Karta giden hata alani: CEVRILEBILIR bir KOD mu, yoksa cevrilemeyen HAM metin mi?
//
// Arka plan artik kullaniciya gosterilecek CUMLEYI kurmuyor, yalnizca KOD yaziyor;
// ceviriyi ekran yapiyor (utils/txErrors.js -- solana/sendErrors.js ile AYNI
// sozlesme). Sebep: buraya yazilan ingilizce cumleler Turkce arayuzde oldugu gibi
// gorunuyordu.
//
// HAM metin (ethers/SDK istisnalari) hicbir sozluge sigmaz: `error` alaninda oldugu
// gibi kalir ve ekran onu yedek olarak basar. Yanlis dilde ama DOGRU bir sebep,
// jenerik bir cumleden daha faydalidir.
//
// UC ALAN DA HER ZAMAN yazilir: updateTxStatus meta'yi BIRLESTIRIYOR. Biri
// atlanirsa onceki denemeden kalan deger oldugu gibi surer ve kart, artik gecerli
// OLMAYAN bir hatayi gostermeye devam ederdi.
const txErrorMeta = (code, raw = null, detail = null) => (
  raw
    ? { errorCode: null, errorDetail: null, error: raw }
    : { errorCode: code, errorDetail: detail, error: null }
)

// ORTAK yakalayicilara (swap/bridge -- EVM ve TON kollari BURADA bulusuyor) giren
// hata iki cesittir: TON kollarinin firlattigi bir KOD ya da ethers/SDK'nin ham
// istisna metni. Ilki oldugu gibi kod olarak gecer ve ekranda cevrilir; ikincisi
// ham kalir. Ayrim yapilmazsa TON takasinin kodu (orn. 'TON_ADDRESS_INVALID') ham
// metin sanilip karta OLDUGU GIBI basilirdi.
const txErrorFromException = (fallbackCode, error) => {
  // CANLI KUSUR: kart kirmizi satirda "TON_QUOTE_FEE_ABOVE_APPROVED" yaziyordu.
  // tonQuoteVerify ON ALTI ayri kod firlatiyor ve hicbiri TON_SEND_ERRORS'ta
  // DEGIL, yani asagidaki tablo kontrolunden GECMIYOR ve ham metin sayilip karta
  // oldugu gibi yaziliyordu. Kodlari tek tek tabloya yazmak yerine SINIFI
  // taniyoruz: hepsi ayni seyi anlatir (sunucunun kurdugu govde niyetten sapti)
  // ve tonSendErrorCode ile AYNI karsiliga duser -- iki yerde iki ayri kural
  // olmasin diye ayni kod kullaniliyor.
  //
  // SINIFLA taninmasinin sebebi TonQuoteVerifyError'a OZEL: onun `message`i
  // "KOD: detay" olabiliyor, yani tablo aramasi TUTMAZ. TonSwapRelayError'da ise
  // `message` KODUN KENDISI, o yuzden asagidaki tablo aramasindan gecer.
  if (error?.name === 'TonQuoteVerifyError') return txErrorMeta('TON_QUOTE_VERIFY_FAILED')
  // LCX takas yurutmesi (utils/lcx/calls.js): alti koddan biri (LCX_EXEC_CODES dordu + LCX_SHARED_CODES ikisi); ONCHAIN_FAILED
  // disindakiler imzadan ONCE. Kod TX_ERRORS'ta cevrilir.
  if (error instanceof LcxExecError) return txErrorMeta(error.code)
  // K12: capraz-zincir ucreti dogrulanana kadar yeni imza alinmadi (atsPaymaster). Ham metin
  // degil, kullanicinin adimini soyleyen cevrilmis kart.
  if (error?.code === 'xc-fee-pending') return txErrorMeta('ATS_FEE_PENDING')
  const raw = error?.message
  if (raw && Object.prototype.hasOwnProperty.call(TON_SEND_ERRORS, raw)) return txErrorMeta(raw)
  if (isKnownTonSwapError(raw)) return txErrorMeta(raw)
  return txErrorMeta(fallbackCode, raw)
}

/**
 * Bir Solana imzasinin zincirdeki durumu — SALT OKUR, hicbir sey degistirmez.
 *
 * Cozulduyse kayda islenecek YAMA nesnesini, cozulmediyse null doner. Kaydi
 * BURADA degistirmemesi bilerek: bu cagri agda gecen bir istektir ve
 * asagida bekleyen liste KILIDININ DISINDA calistirilir (bkz.
 * collectPendingResolutions). Kayda dokunmak, kilit disinda tutulan ESKI bir
 * anlik goruntuyu degistirmek demek olurdu.
 *
 * Kayit hala gorunmuyorsa (henuz yayilmadi/dusmus olabilir) null doner - sure
 * dolunca prunePendingTransactions zaten temizler.
 */
async function fetchSolanaResolution(signature) {
  const statuses = await solanaRpc('getSignatureStatuses', [[signature], { searchTransactionHistory: true }])
  const status = statuses?.value?.[0]
  if (!status) return null

  if (status.err) return { receipt_status: '0' }
  // 'processed' YETMEZ: o asamadaki bir islem hala geri alinabilir. Ancak
  // 'confirmed'/'finalized' cozulmus sayilir.
  if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') {
    return { receipt_status: '1' }
  }
  return null
}

/**
 * Bir EVM islem makbuzu — SALT OKUR. Sozlesmesi fetchSolanaResolution ile ayni.
 */
async function fetchEvmResolution(pTx, current_transactions) {
  // Zincir ID'ye ulasmak icin current_transactions eslesmesine bakiyoruz.
  const matchCtx = current_transactions.find(c => c.meta && c.meta.txHash === pTx.hash)
  const chainId = matchCtx ? matchCtx.meta.chainId : null
  // Deneme yanilma yapmiyoruz: zinciri bilemedigimiz kayit es geciliyor.
  if (!chainId) return null

  const found = supported_chains.find(c => isSameChainId(c.chainId, chainId))
  if (!found) return null

  // rpcUrlsOf EVM olmayan bir kayda [] doner ve `rpc` alaninin hem dizi hem
  // nesne bicimini kabul eder (repairNetworkData mirasi); `found.rpc[0].url`
  // ikincisinde patliyordu.
  const [url] = rpcUrlsOf(found)
  if (!url) return null

  const provider = new ethers.JsonRpcProvider(url)
  const receipt = await provider.getTransactionReceipt(pTx.hash)
  if (!receipt) return null

  return {
    receipt_status: receipt.status === 0 ? "0" : "1",
    block_number: receipt.blockNumber.toString(),
    transaction_fee: ethers.formatEther(receipt.gasUsed * (receipt.effectiveGasPrice || 0n)),
  }
}

/**
 * Bekleyen kayitlar icin zincir durumunu TOPLAR — AG ISI BURADA, KILIT DISINDA.
 *
 * Bu ayrimin sebebi: bu sorgular withStorageList'in mutate geri cagrisi ICINDE
 * yapiliyordu, yani PENDING_TRANSACTIONS kuyrugu bir ag turu boyunca TUTULUYORDU
 * (txStorage.js:19-33 anahtar basina tek bir soz zinciri). O kuyrugu bekleyen
 * herkes de bekliyordu: ozellikle sendSolanaTransfer'in yayindan SONRAKI
 * saveOrUpdateTxInStorage cagrisi. Takilan tek bir RPC ile o await hic donmez,
 * dolayisiyla sendResponse da hic cagrilmaz: popup ZATEN ZINCIRE GITMIS bir
 * islem icin donmeye devam eder, kullanici basarisiz sandigi gonderimi TEKRAR
 * yapar -- tam olarak "yayindan sonra hicbir sey duz hata olarak donmez"
 * kuralinin onlemek icin var oldugu CIFT GONDERIM, bu kez oteki yondan.
 *
 * (Zaman asimi da yardim etmiyordu: ethers'in FetchRequest varsayilani 300000 ms,
 * yani BES DAKIKA; solana/client.js'de ise hic yoktu — bu turda eklendi.)
 *
 * @returns {Promise<Map<string, object>>} hash -> kayda islenecek yama
 */
async function collectPendingResolutions(pending_transactions, current_transactions) {
  const resolutions = new Map()

  for (const pTx of pending_transactions) {
    if (!isStillPending(pTx) || !pTx.hash) continue

    // Kaydin KENDI chainId'sinden zincir kaydi bulunur. Kural POZITIF: "Solana
    // DEGIL mi?" diye degil, "KULLANILABILIR BIR EVM UCU VAR MI?" diye sorulur.
    //
    // Sebep: chainVm BILINMEYEN her `vm` degerini EVM'e dusurur (utils/vm.js) --
    // bilinmeyeni ozel bir yola sokmak, o yolun olmadigi yerde sessiz cokme
    // uretecegi icin oyle tasarlandi. Ama burada tam tersi gerekiyor: yarin
    // eklenecek `vm: 'ton'` gibi bir zincir "Solana degil" diye EVM dalina
    // duser ve base58/baska bicimli bir hash ile ethers.JsonRpcProvider'a
    // gider. rpcUrlsOf DURUST TESTTIR: EVM ucu olmayan bir zincirin ethers
    // saglayicisi da olamaz -- Solana kaydinda `rpc` alaninin BILEREK
    // bulunmamasinin sebebi zaten budur.
    //
    // chainId'si HIC OLMAYAN kayitlar (bugunku EVM iskeletleri hicbir chainId
    // yazmiyor) EVM dalina birakilir: zinciri orada current_transactions
    // eslesmesinden okunuyor. Kaydin BEYAN ETTIGI ama taninmayan bir zincir ise
    // atlanir; onu ctx'ten gelen BASKA bir zincire sorarak "cozmek" yanlis
    // zincire soru sormaktir.
    //
    // (isSameChainId 1 ile '1'i ayni sayar: metin chainId tasiyan bir EVM kaydi
    // -- yeni bir iskelet kurucusu, bir JSON gidis-donusu, gocurulmus bir kayit
    // -- bu yuzden SESSIZCE atlanmaz. 3. turda kapatilan tuzak buydu.)
    const chain = pTx.chainId == null
      ? null
      : supported_chains.find(c => isSameChainId(c.chainId, pTx.chainId))

    if (pTx.chainId != null) {
      if (!chain) continue                                  // beyan edilen zincir TANINMIYOR
      if (chainVm(chain) !== 'evm' || rpcUrlsOf(chain).length === 0) {
        // EVM-DISI zincirler: kendi yollari varsa oraya, yoksa atlanir.
        if (chainVm(chain) === 'solana') {
          try {
            const patch = await fetchSolanaResolution(pTx.hash)
            if (patch) resolutions.set(pTx.hash, patch)
          } catch (e) { }
        }
        continue
      }
    }

    try {
      const patch = await fetchEvmResolution(pTx, current_transactions)
      if (patch) resolutions.set(pTx.hash, patch)
    } catch (e) { }
  }

  return resolutions
}

/**
 * Ayni anda EN FAZLA BIR kurtarma turu.
 *
 * Ag isi 3. turda kilidin disina cikarilinca, kilidin kazara sagladigi
 * SERILESTIRME de kayboldu: HEARTBEAT kurtarmayi AWAIT ETMEDEN tetikliyor ve
 * kullanici hareket ettikce 5 saniyede bir gelebiliyor, yani onceki tur hala
 * agdayken ikincisi baslayip AYNI kayitlar icin AYNI sorgulari bir kez daha
 * yapiyordu. Birlestirme hash ile ve taze liste uzerinde oldugu icin sonuc
 * DOGRU kaliyor -- sorun dogruluk degil, kendi proxy'mize karsi surekli
 * ikilenen yuk (IP ile hiz sinirli ve ucretli bir saglayici anahtarini
 * paylasiyor).
 *
 * Devam eden tur varsa onun sozu donulur: cagiran ister await etsin ister
 * etmesin davranis ayni.
 */
let pendingRecoveryRun = null

function checkAndRecoverPendingTxs() {
  if (pendingRecoveryRun) return pendingRecoveryRun
  // finally: tur nasil biterse bitsin bayrak TEMIZLENIR. Temizlenmezse
  // kurtarma bir daha HIC calismaz ve bekleyen kayitlar yalnizca 24 saatte
  // eskiyerek duser.
  pendingRecoveryRun = runPendingRecovery().finally(() => { pendingRecoveryRun = null })
  return pendingRecoveryRun
}

// Kurtarma fonksiyonu: SW tekrar başlarsa kayıp pending'leri kontrol eder.
async function runPendingRecovery() {
  try {
    // GIZLI MOD KAPISI (yayin 1.10): bekleyen kayitlar (Solana imzasi, EVM hash'i) normal hesaplara aittir ve kayitta sahip
    // kimligi yoktur; gizli moddayken onlar icin /solana/rpc ve zincir RPC'sine istek atmak NORMAL hesabi bu IP ile
    // birlestirir. Hangi tetikleyiciden (HEARTBEAT, onStartup, onInstalled) gelirse gelsin burada durur; kayitlar kalicidir,
    // gizli moddan cikinca sonraki HEARTBEAT kaldigi yerden surdurur. Depo okunamazsa activeIsPrivate gizli sayar (fail-closed).
    if (await activeIsPrivate()) return;
    // Kart cozumu utils/pendingRecovery.js'te (kendi gizli mod kapisi da var).
    await recoverStuckCards({
      activeIsPrivate,
      supportedChains: supported_chains,
      providerFactory: (found) => new ethers.JsonRpcProvider(found.rpc[0].url),
      getAtsConfig,
      extractUserOpSuccess,
      privateAccountKey: async () => {
        const { vaults } = await chrome.storage.local.get('vaults');
        return findPrivateAccount(vaults)?.account?.key || null;
      },
      now: () => Date.now(),
      readCards: async () => {
        const { current_transactions = [] } = await chrome.storage.local.get('current_transactions');
        return Array.isArray(current_transactions) ? current_transactions : [];
      },
      mutateCards: (fn) => withStorageList(CURRENT_TRANSACTIONS, fn),
    });
    const { current_transactions = [] } = await chrome.storage.local.get('current_transactions');

    // Check global pending_transactions stuck in pending
    //
    // IKI ASAMA, ve ayrim BILEREK:
    //
    //   1) Zincir sorgulari KILIT DISINDA (collectPendingResolutions). Bunlar
    //      ag turlaridir ve dakikalar surebilirler.
    //   2) Yalnizca birlestirme + budama KILIT ICINDE (withStorageList), tek bir
    //      get->set araligi kadar.
    //
    // Kilit PENDING_TRANSACTIONS anahtarinin TEK kuyrugudur (txStorage.js) ve
    // butun yazicilar onu paylasir: bu fonksiyon, sendSolanaTransfer, swap ve
    // kopru akislari. Bu fonksiyon HEARTBEAT'te AWAIT EDILMEDEN tetikleniyor ve
    // kullanici hareket ettikce 5 saniyede bir gelebiliyor, yani her an bir
    // gonderimle ayni anda calisabilir. Sorgular kilit icinde kalsaydi, takilan
    // TEK bir RPC yayin sonrasi kaydini yazmaya calisan bir gonderimi de
    // kilitler ve o gonderim hicbir zaman yanit dondurmezdi.
    //
    // withStorageList'in birakilmamasinin sebebi degismedi: birlestirme, kilit
    // icinde TAZE okunan liste uzerinde yapilir. 1. asamanin anlik goruntusu
    // eskimis olabilir; bu yuzden asagida yamalar listeye HASH ILE eslenir,
    // anlik goruntu geri YAZILMAZ. Arada yazilmis yeni bir kayit (orn. yeni
    // biten bir gonderim) boylece ezilmez, yalnizca bu turda cozulmemis olur.
    // withStorageList ayrica bozuk/dizi-olmayan bir anahtari sessizce []'e indirger.
    const { pending_transactions: pendingSnapshot } = await chrome.storage.local.get(PENDING_TRANSACTIONS);
    const resolutions = await collectPendingResolutions(
      Array.isArray(pendingSnapshot) ? pendingSnapshot : [], current_transactions
    );

    await withStorageList(PENDING_TRANSACTIONS, (pending_transactions) => {
      let pendingChanges = false;
      for (const pTx of pending_transactions) {
        const patch = resolutions.get(pTx.hash);
        // Kayit arada BASKA bir yazici tarafindan cozulmus olabilir; o zaman
        // elimizdeki yama eskidir ve uzerine yazmamalidir.
        if (!patch || !isStillPending(pTx)) continue;
        Object.assign(pTx, patch);
        pendingChanges = true;
      }
      // Cozulmus ve eskimis kayitlar listeden CIKARILIR. Listede birakilirlarsa golge
      // bakiye onlari sonsuza dek dusmeye devam eder: zincir gonderiyi zaten yansitmisken
      // ayni tutar bir kez daha dusuldugu icin bakiye kalici olarak eksik gorunur.
      const stillPending = prunePendingTransactions(pending_transactions);
      if (!pendingChanges && stillPending.length === pending_transactions.length) {
        return undefined; // degisiklik yok - gereksiz yazim atlanir
      }
      return stillPending;
    });

  } catch (e) {
    console.error("Recover pending txs error:", e);
  }
}

// --- TON ucret kurtarmasi ("odendi ama gitmedi", tasarim belgesi bolum 6) ---
//
// KARARIN TAMAMI utils/ton/tonFeeRecovery.js'te; burasi yalnizca ona zincire ve diske
// erisimi verir. Kurtarma KILITLI cuzdanda da calismak zorunda oldugu icin burada
// HICBIR anahtar acilmaz: imzali govde zaten diskteki makbuzda duruyor.

// Kurtarma bir MESAJDAN degil, bir alarmdan/onStartup'tan tetiklenir - ortada
// `message.apiBase` yok. Uc, TON yollarinin geri kalaniyla AYNI proxy (ConfirmTransaction
// `config.api`'yi yolluyor, o da bu env degerinden geliyor).
const TON_RECOVERY_API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// Zincirden TAZE seqno. Task 6'dan tasinan yukumluluk 1: makbuzdaki `seqno` gonderim
// anindaki degerdir; kurtarma onu diskteki degerle DEGIL, zincirin SU ANKI degeriyle
// karsilastirmak zorunda - "ilerledi mi" sorusunun baska cevabi yok.
//
// FIRLATABILIR (RPC kesintisi, dagitilmamis cuzdan): tonFeeRecovery bunu "bu turda
// karar verme" olarak okur ve saklanan govdeyi KORLEMESINE oynatmaz.
async function tonSeqnoFor(tonWallet) {
  const client = getTonClient(TON_RECOVERY_API_BASE)
  const res = await client.runMethod(Address.parse(String(tonWallet)), 'seqno')
  return res.stack.readNumber()
}

// ZINCIRDE EYLEM ARAMASI HENUZ YOK. 'unknown' dondurmek, kurtarmayi guvenli tarafa
// ('unresolved') dusurur: ucret alindi, sonuc dogrulanamadi. Buraya 'found' donduren
// bir kestirme YAZILMAMALI - seqno'nun ilerlemesi bizim eylemimizin gittigini
// GOSTERMEZ (kullanici ayni cuzdandan self-pay/Tonkeeper ile baska bir sey gondermis
// olabilir) ve o durumda ucreti yanmis bir islem ekranda 'success' gorunur.
async function tonFindActionOnChain() {
  return 'unknown'
}

// HICBIR ZAMAN FIRLATMAZ: alarm isleyicisinde kilit mantiginin ONUNDE calisiyor;
// buradan cikan bir hata otomatik kilidi de dusururdu.
async function recoverTonFees() {
  try {
    // GIZLI MOD KAPISI (yayin 1.10): yarim kalmis TON ucreti normal hesaba aittir; gizli moddayken /ton/rpc'ye (seqno) ve
    // ucret ucuna istek atmak NORMAL hesabi bu IP ile birlestirir. Kapi isin KENDISINDE: alarm tiki, HEARTBEAT, onStartup ve
    // onInstalled hepsi buradan gecer. Makbuz diskte kalir; gizli moddan cikinca sonraki tik surdurur. Depo okunamazsa
    // activeIsPrivate gizli sayar (fail-closed). Alarm kapsayicisi bunu BEKLEMEZ: kilit karari bu okumadan etkilenmez.
    if (await activeIsPrivate()) return
    await recoverTonSettlements({
      getSeqnoFor: tonSeqnoFor,
      findActionOnChain: tonFindActionOnChain,
      updateTxStatus,
      listTransactions: async () => {
        const stored = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
        return stored[CURRENT_TRANSACTIONS] || []
      },
    })
  } catch (e) {
    console.error('[ton] ucret kurtarma basarisiz:', e)
  }
}


// GIZLI MOD KAPISI yardimcilari (spec 6).
//
// WeakSet: kapidan GECMIS mesaj nesneleri. Kontrol bir mesaj ALANI olsaydi bir
// sayfa onu kendisi yazip kapiyi atlayabilirdi; nesne kimligi uydurulamaz.
const privacyChecked = new WeakSet()

// Ayni siteden art arda gelen dapp istekleri icin popup bekleme suresi (spec 6.2).
const privacyPopupAt = new Map()
const PRIVACY_POPUP_COOLDOWN_MS = 30000

// Kapinin zincir turunu cozdugu alan, aksiyona gore degisir (her isleyici kendi
// mesaj seklini okur). ATS onboarding'in islemi her zaman BSC'de (kaynak zincir) calisir.
function privacyChainIdFor(action, data) {
  if (action === 'PRIVATE_QUOTE') return data?.sourceChainId
  if (action === 'BRIDGE') return data?.chain
  if (action === 'BRIDGE_QUOTE') return data?.fromChain
  if (action === 'ATS_RUN_ONBOARDING') return ATS_SRC_CHAIN_ID
  // ATS satin alma (K13): zincir ATS_RUN_ONBOARDING gibi SABITTEN gelir, mesajdan degil (satis yalniz BSC'dedir).
  if (action === 'ATS_SALE_QUOTE' || action === 'ATS_SALE_EXECUTE') return ATS_SALE_CHAIN_ID
  return data?.chainId
}

// Kapi baglami DEPODAN TAZE okunur: aktif hesap UI'nin mesajiyla ayni anda
// degismis olabilir.
//
// IMZACI: yalniz CONDITIONAL aksiyonlarda (UI'ye ozel; kokeni jeton kapisi zaten
// zorluyor) mesajdan cozulur, ve isleyicilerin KENDI cozucusuyle (resolveAccount:
// mesajdaki hesap nesnesi, yoksa aktif hesap) -- kapi tam olarak imzalayacak hesabi
// yargilar. Sayfadan cagrilabilen her aksiyonda (dapp, tonconnect_*, solana_*)
// message.message SAYFANIN denetimindedir: orada imzaci YALNIZ depodaki aktif
// hesaptir; yoksa bir sayfa sahte `account.private` ile kapinin cevabini degistirip
// kullanicinin hangi modda oldugunu yoklayabilirdi.
//
// GIZLI SIPARIS (PRIVATE_ACTIONS): imzaci ve cikti sayfa/arayuz nesnesinden degil, kasadan
// anahtarla ve saklanan tekliften cozulur; cozulemezse karar PRIVATE_UNSUPPORTED olur.
// Yukte Gizli adres taramasi (privacyGate PAYLOAD_SCANNED_ACTIONS). Sayfa istegi: message.params; onay sonrasi
// SEND_TRANSACTION: data.tx. Gizli Hesap yoksa taranacak adres de yok (false).
function payloadHasPrivate(action, message, data, privateAddress) {
  if (!privateAddress) return false
  // IMZACI ADRESI TARANMAZ (from / personal_sign params[1] / typedData params[0]): bu alan hibe denetimine gider ve Gizli
  // adres orada 4100 (yetkisiz) alir; hibe kapisinin mevcut cevabi degismez. Para/imza HEDEFI olabilecek her sey taranir.
  const params = Array.isArray(message?.params) ? message.params : []
  if (action === 'eth_sendTransaction') {
    const [tx, ...rest] = params
    const body = tx !== null && typeof tx === 'object' && !Array.isArray(tx) ? { ...tx, from: undefined } : tx
    return payloadTouchesPrivate([body, ...rest], privateAddress)
  }
  if (action === 'personal_sign') {
    const [content, , ...rest] = params
    return payloadTouchesPrivate([content, ...rest], privateAddress)
  }
  if (action === 'eth_signTypedData_v4') return payloadTouchesPrivate(params.slice(1), privateAddress)
  if (action === 'SEND_TRANSACTION') return payloadTouchesPrivate(data?.tx, privateAddress)
  return false
}

async function checkPrivacy(action, message) {
  const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
  const data = message?.message || {}
  const privateAccount = findPrivateAccount(vaults)?.account || null
  let signer = active_account || null
  let chainId = privacyChainIdFor(action, data)
  let outputAddress = null
  if (PRIVATE_ACTIONS.has(action)) {
    // GIZLI SIPARIS: kaynak, cikti ve zincir arayuzun gonderdigi hesap NESNESINDEN degil,
    // kasadan anahtarla / arka planda saklanan tekliften cozulur (message.account OKUNMAZ).
    // Depo okuma hatasi yayilir: dagitici onu PRIVATE_CHECK_FAILED yapar (fail-closed).
    if (action === 'PRIVATE_QUOTE') {
      signer = accountByKey(vaults, data.sourceAccountKey)
      outputAddress = typeof data.outputAddress === 'string' ? data.outputAddress : null
    } else if (action === 'PRIVATE_ORDER') {
      const rec = await loadQuoteRecord(chrome.storage.session, data.ticket)
      signer = rec ? accountByKey(vaults, rec.sourceAccountKey) : null
      outputAddress = typeof rec?.outputAddress === 'string' ? rec.outputAddress : null
      chainId = rec?.sourceChainId
    }
    // PRIVATE_ORDERS / PRIVATE_REFUND: karar imzaciya bakmaz (isleyici kaynagi siparis kaydindan cozer).
  } else if (CONDITIONAL.has(action)) {
    try {
      signer = await resolveAccount(data)
    } catch (e) {
      signer = null
    }
  }
  return privacyDecision(action, {
    activeAccount: active_account || null,
    signer,
    privateAccount,
    privateAddress: privateAccount?.address || null,
    recipient: action === 'SEND_TRANSACTION' ? (evmRecipient(data.tx) || null) : null,
    // Islemin `to` alani: cagri verisi taninmasa da Gizli Hesap'a giden her islem engellenir.
    txTo: action === 'SEND_TRANSACTION' && typeof data.tx?.to === 'string' ? data.tx.to : null,
    // Normal mod dApp kapisi: Gizli adres yukun HERHANGI bir yerinde mi (privateAddressScan). Sayfanin verdigi
    // parametreler (message.params) ya da onay sonrasi islem (data.tx) ham haliyle taranir; yalnizca tarama yapan
    // aksiyonlarda hesaplanir, digerlerinde hic maliyet yok.
    payloadHasPrivate: payloadHasPrivate(action, message, data, privateAccount?.address),
    outputAddress,
    chainKind: kindOf(chainId),
    tonMethod: action === 'tonconnect_send' ? message?.params?.[0]?.method : undefined,
  })
}

// Engel yaniti. Sayfa yalniz cuzdanin NORMAL kullanici retlerini gorur
// (privacyBlockResponse) ve gizli modda aldigi cevap, aktif hesap o siteye BAGLI
// DEGILKEN normal modda alacagi cevapla ayni olmalidir (yoksa cevap farki modu
// sizdirir). Gizli modda HER SITE "bagli degil" gorunur (A-I2):
//   - eth_accounts [] ve accountsChanged [] (kapi / duyuru),
//   - eth_sendTransaction / personal_sign: isleyicilerin KENDI yetki-yok cevabi (4100),
//     bagli olsun olmasin HER site icin, popup YOK (privacyNoGrantOpener pencere yerine bunu verir),
//   - eth_requestAccounts / wallet_switchEthereumChain: normal modun da bagli olmayan
//     siteye popup actigi iki metot. Switch'te popup'tan ONCE isleyicinin kendi erken
//     cevaplari (bozuk parametre, zincir yok, zaten o zincirdeyiz) aynen verilir;
//     eth_requestAccounts'ta dogrudan popup acilir.
//   - TonConnect / Solana: Gizli Hesap'in TON/Solana tarafi ve hicbir sitenin oturumu
//     yoktur; cevap, TON/Solana hesabi olmayan aktif hesap + oturumsuz site icin normal
//     modun cevabidir ve gercek isleyicilerin KENDI kodundan gelir (A-I1; kopya sabit yok).
// Kabul edilen kalinti: popup gosterildikten sonraki 30 sn icinde ayni siteden gelen
// istek aninda normal bir ret alir (bekleme yalniz popup GERCEKTEN acilinca baslar).
const PRIVACY_DAPP_HANDLERS = {
  wallet_switchEthereumChain: handleSwitchChain,
}

// Solana isleyicileri: Gizli Hesap Solana'yi desteklemez (isSolanaUnsupportedAccount) ve
// oturum kapilari pencereden ONCE calisir; gizli modda hicbiri popup acamaz. signIn'de
// oturumlar yok sayilir (bkz. handleSolanaSignIn).
// Isleyiciler CAGRI ANINDA cozulur (modul yuklenirken degil): isleyici modulunu kismen
// taklit eden test duzenekleri yuklemede eksik bir export'a erismez.
const PRIVACY_SOLANA_HANDLERS = {
  solana_connect: (message, sender, respond) => handleSolanaConnect(message, sender, respond),
  solana_signMessage: (message, sender, respond) => handleSolanaSignMessage(message, sender, respond),
  solana_signIn: (message, sender, respond) => handleSolanaSignIn(message, sender, respond, { ignoreSessions: true }),
  solana_signTransaction: (message, sender, respond) => handleSolanaSignTransaction(message, sender, respond),
  solana_signAndSendTransaction: (message, sender, respond) => handleSolanaSignAndSend(message, sender, respond),
}

// Gizli modda imza/gonderim isleyicilerine verilen "pencere acici": pencere ACMAZ, istege
// isleyicilerin KENDI yetki-yok cevabini (4100) verir. `false`: pencere acilmadi.
async function privacyNoGrantOpener(_requestId, respond) {
  respond({ error: UNAUTHORIZED })
  return false
}

async function respondPrivacyBlock(action, code, message, sender, sendResponse) {
  const response = privacyBlockResponse(action, code, message)
  // Yalniz kapinin "gizli modda dapp" karari bu yola girer; baska kodlar (fail-closed
  // PRIVATE_CHECK_FAILED dahil) ordinary ret olarak doner.
  if (code !== 'PRIVATE_DAPP_BLOCKED') {
    sendResponse(response)
    return
  }
  // eth_sendTransaction / personal_sign / eth_signTypedData_v4: isleyicinin KENDI kodu calisir
  // (hiz siniri, parametre dogrulamasi, zincir kapisi, yetki yok: normal modda hibesi olmayan
  // bir sitenin alacagi cevaplarin TAMAMI, ayni sirayla) ve pencere acilacagi noktada
  // `privacyNoGrantOpener` pencere yerine "yetki yok" (4100) cevabini verir: gizli modda her
  // site "bagli degil" gorunur, bagli olsun olmasin (A-I2). Cevaplar iki modda ayrisamaz.
  if (action === 'eth_sendTransaction') {
    await sendTxDapp(message, sender, sendResponse, privacyNoGrantOpener)
    return
  }
  if (action === 'personal_sign') {
    await signMessageDapp(message, sender, sendResponse, privacyNoGrantOpener)
    return
  }
  if (action === 'eth_signTypedData_v4') {
    // ignoreGrants: hibeden SONRAKI dogrulamalar (cok buyuk veri, ozet) hibesiz bir siteye
    // 4100'den once gorunmez; bagli bir site farkli bir ret alip modu yoklayamaz.
    await signTypedDataDapp(message, sender, sendResponse, privacyNoGrantOpener, { ignoreGrants: true })
    return
  }
  if (action === 'wallet_revokePermissions') {
    // Gizli modda site "bagli degil" gorunur: iptal edilecek bir hibe, gonderilecek bir olay
    // ve reddedilecek bir bekleyen istek YOK. Isleyici kendi parametre dogrulamasini ve `null`
    // cevabini verir; yazma / bildirim / ret baglantilari BOS (normal modda hibesiz bir
    // sitenin revoke'u da ayni sekilde etkisizdir). Genel hesabin hibesi gizli modda silinmez.
    await revokePermissionsDapp(message, sender, sendResponse, {
      notify: async () => {},
      rejectPendingForOrigin: async () => 0,
      updateDapps: async () => {},
    })
    return
  }
  if (action.startsWith('tonconnect_')) {
    sendResponse(tonNoAccountResponse(action, message, sender))
    return
  }
  if (PRIVACY_SOLANA_HANDLERS[action]) {
    await PRIVACY_SOLANA_HANDLERS[action](message, sender, sendResponse)
    return
  }
  // Popup yalniz ozellik bayragi ACIKKEN (ekran var); acilis geri almasi basarisiz olmus
  // bayrak-kapali durumda her site dogrudan ordinary ret alir.
  if (!PRIVACY_ENABLED || !POPUP_DAPP_METHODS.has(action)) {
    sendResponse(response)
    return
  }
  const { origin, hostname } = resolveSenderOrigin(sender)

  // Isleyicinin bu yolda urettigi bir BASARI sonucu (hesap listesi, zincir degisti vb.)
  // sayfaya gitmez: gizli modda dapp'e hicbir sey basariyla donmez. Tek istisna:
  // wallet_switchEthereumChain'in "zaten o zincirdeyiz" cevabi (null), hesaptan bagimsiz.
  const respond = (r) => {
    const ok = !r || !('result' in r) || (action === 'wallet_switchEthereumChain' && r.result === null)
    sendResponse(ok ? r : response)
  }

  const openBlockedPopup = async (_id, popupRespond) => {
    const now = Date.now()
    if (now - (privacyPopupAt.get(hostname) || 0) < PRIVACY_POPUP_COOLDOWN_MS) {
      popupRespond(response)
      return
    }
    const requestId = crypto.randomUUID()
    const opened = await openApprovalWindow(requestId, popupRespond, {
      type: 'PRIVACY_BLOCKED', id: requestId, origin, favicon: sender?.tab?.favIconUrl, method: action,
    })
    if (opened === true) privacyPopupAt.set(hostname, Date.now())
  }

  const handler = PRIVACY_DAPP_HANDLERS[action]
  if (handler) {
    await handler(message, sender, respond, openBlockedPopup)
    return
  }
  await openBlockedPopup(null, respond)
}

// Onay sonucu denetimi (A-C1). Aktif hesap Gizli Hesap iken ya da sonuc Gizli Hesap adresini
// tasiyorsa sonuc, o onay ekraninin NORMAL "kullanici reddetti" cevabina cevrilir ve Gizli
// Hesap adresi dapps kaydindan temizlenir (ConnectDapp eski surumleri kaydi kendisi yazar).
// Kapsar: gecis penceresi, servis calisani yeniden baslamasiyla pendingRequests'in kaybolmasi.
// FAIL-CLOSED: depo okunamazsa sonuc sayfaya gitmez, ret gider.
async function guardApprovalResult(action, message) {
  try {
    const stored = await chrome.storage.local.get(['active_account', 'vaults', 'dapps', 'current_request'])
    const ctx = { activeAccount: stored.active_account || null, ...privateContextFrom(stored.vaults) }
    if (!approvalResultDecision(action, message, ctx).reject) return message

    // Temizlik TEK ortak yardimci (scrubPrivate) uzerinden: updateDapps ile kilit altinda TAZE
    // kayda uygulanir (spec 7.1 madde 1): ham `set({ dapps })` baska bir baglamin eszamanli iptalini
    // geri alabilirdi. Hata burada YUTULMAZ: catch dali fail-closed ret verir.
    await scrubPrivate(ctx.privateAddress)
    const type = stored.current_request?.id === message?.requestId ? stored.current_request.type : undefined
    return { requestId: message?.requestId, status: 'error', error: approvalRejectionFor(type) }
  } catch (e) {
    console.error('onay sonucu kapisi:', e)
    return { requestId: message?.requestId, status: 'error', error: approvalRejectionFor(undefined) }
  }
}

// Typed data imzaciya anahtar VERILMEZ: yalniz "ozeti imzala" yetenegi (utils/eip712/sign.js
// signer sozlesmesi). Anahtar createWalletInstance icinde kalir.
async function createTypedDataSigner(account) {
  const wallet = await createWalletInstance(account)
  return { signDigest: async (digestHex) => wallet.signingKey.sign(digestHex).serialized }
}

// SIGN_TYPED_DATA_CONFIRM (IC AKSIYON, messageGate): onay ekraninin imzalat aksiyonu.
// Imza yalnizca arka planin KENDI kaydindan uretilir; ekrandan gelen yuk imzalanmaz.
// KAPALI-BASARISIZ: ne firlatirsa firlatsin ekran sayisal kodlu bir hata alir ve
// yanit kanali asili kalmaz.
async function signTypedDataConfirm(message, sender, sendResponse) {
  try {
    sendResponse(await confirmStoredTypedData({
      message,
      sender,
      deps: {
        hasPendingRequest,
        createSigner: createTypedDataSigner,
        findAccountByAddress,
        isWalletUiMessage,
      },
    }))
  } catch (e) {
    console.error('SIGN_TYPED_DATA_CONFIRM error:', e)
    sendResponse({ success: false, error: { code: -32603, message: 'Internal error' } })
  }
}

// `default:` dalinin hata govdesi (spec 6 G5/N2). Her bilinmeyen/yasak ad 4200.
//
// Ad SAYFADAN gelir ve hata mesajina yansir: kontrol/gorunmez bicim karakterleri
// atilir, ONDAN SONRA 64 KOD NOKTASIYLA sinirlanir (atma-sonra-kesme: kirli karakterler
// sinir payini yemesin). AppKit "kullanici reddi"ni mesajdaki ifadeden de anlar;
// sayfa kendi sectigi bir adla bu cuzdanin hatasini kullanici reddi gibi
// gosterememeli, bu yuzden o ifadeyi tasiyan ad hic yansitilmaz.
const UNSUPPORTED_METHOD_NAME_MAX = 64
const UNSUPPORTED_METHOD_UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu
const USER_REJECT_LOOKALIKE = /user[\s_-]*(rejected|denied|cancell?ed)/i

function unsupportedMethodError(action) {
  // Kesme KOD NOKTASI birimiyle (Array.from): String.slice UTF-16 birimiyle keser ve
  // emoji gibi cift kodlu karakteri ortadan bolup yalniz (lone) surrogate birakabilir.
  // T4b evmRpcPolicy.unsupportedMethodError ile AYNI davranis (parite: T14b Task 3 Step 3.1; parite testi yalniz DAL A, T4b KAPANDI iken).
  let name = typeof action === 'string'
    ? Array.from(action.replace(UNSUPPORTED_METHOD_UNSAFE, '')).slice(0, UNSUPPORTED_METHOD_NAME_MAX).join('')
    : ''
  if (!name || USER_REJECT_LOOKALIKE.test(name)) name = 'unknown'
  return { code: 4200, message: `The method ${name} is not supported by this wallet.` }
}

// Dapp'e SUNULABILIR adres. Hesabin EVM oldugu KANITLANMADIYSA (accountHasEvm false:
// `type:'ton'`, tipi eksik/bilinmeyen) adres `0x...` gibi gorunse bile dapp'e EVM adresi
// olarak verilmez/duyurulmaz (Header'daki `accountHasEvm(acc) ? acc.address : null`
// kuraliyla AYNI, fail-closed; spec 9 madde 10). T3 uygulayicisi EVM olmayan bir degeri
// "EVM'siz hesap" sayar, bu yuzden kanitsiz 0x adresi yerine EVM olmayan bir isaret gider.
//
// GIZLI HESAP da "EVM'siz hesap" olarak sunulur (isPrivateForDapps): adresi planlayiciya,
// kayitlara ya da herhangi bir sitenin bildirimine HIC ulasmaz (bkz. yukaridaki "HESAP
// DEGISIMININ EVM YARISI" notu). Isaret `non-evm:private`: adres degil, sayfaya gitmez.
function dappFacingAddress(account, vaults) {
  const address = account?.address
  if (typeof address !== 'string' || !address) return ''
  if (isPrivateForDapps(account, vaults)) return 'non-evm:private'
  if (accountHasEvm(account) || !isEvmDappAddress(address)) return address
  return `non-evm:${account.key || 'unknown'}`
}

// Hesap degisiminin TEK tetikleyicisi (spec 6 G4 f, 7.4 C): Header ve bes sessiz
// yazicinin (CreatePassword, CreatePassword2, ImportPhrases, ImportPrivate,
// settings/CreateAccount) hepsi `active_account`i yazar; hepsini bu dinleyici yakalar.
//
// - `previousAddress` olayin `oldValue`sundan gelir (SW belleginden DEGIL: SW yeniden
//   basladiysa bile olay eskisini tasir). `oldValue` yoksa (ilk yazim) cagri YAPILMAZ.
// - `nextAddress` olay yukunden DEGIL, DISKTEKI guncel `active_account`tan alinir.
// - Idempotans (ayni olayin iki kez teslimi, yeniden adlandirma) applyAccountSwitchToDapps
//   icindedir: degisen kayit yoksa yazmaz ve bildirmez.
// - `ACCOUNT_CHANGED` mesaji bu islevi CAGIRMAZ (cift bildirim onlemi): o case yalniz
//   Solana blogunu korur.
async function handleActiveAccountChanged(changes, area) {
  if (area !== 'local') return
  const change = changes?.active_account
  if (!change?.oldValue) return

  try {
    // Gecis planlanmadan ONCE kirli kayit temizlenir: okuyucular (bildirim yuku dahil)
    // Gizli Hesap adresi tasiyan bir kaydi hic gormez (I2, idempotent, yalniz kirliyse yazar).
    // Temizlik BASARISIZSA gecis YINE de uygulanir (hibe yazimlari, bekleyen onay retleri, Gizli girisin
    // accountsChanged [] duyurusu EVM'siz dalin kendi kuralidir ve kayit icerigini okumaz): aksi halde bir
    // depo hatasi hesap degisimini sessizce yarim birakirdi. Kirli kayittan Gizli adres sizmasin diye
    // applyAccountSwitchToDapps yazilan ve duyurulan her listeyi privateAddress'ten suzer (T28 R3).
    if (!(await scrubPrivateFromDapps())) {
      console.error('active_account onChanged: dapps temizligi basarisiz, gecis suruyor (Gizli adres yuklerden suzulur)')
    }
    const { active_account: current, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
    const nextFacing = dappFacingAddress(current, vaults)
    await applyAccountSwitchToDapps(
      { previousAddress: dappFacingAddress(change.oldValue, vaults), nextAddress: nextFacing },
      {
        privateAddress: findPrivateAccount(vaults)?.account?.address,
        updateDapps,
        notifyDappHostnames,
        // YALNIZ acik sekmelerin UST CERCEVE hostname'leri. iframe icindeki dapp bu kumede
        // gorunmez ve EVM'e giden gecislerde "uykuda" sayilir (guvenli yon: kaydina dokunulmaz).
        // EVM'siz hedefte (Gizli Hesap'a giris ya da yalniz-TON hesap) "bagli her siteye
        // accountsChanged []" kurali planAccountSwitch'in KENDI icindedir (dappAccountSync.js
        // kural 4); bu kume orada okunmaz.
        getOpenHostnames: async () => collectOpenHostnames(await chrome.tabs.query({})),
        rejectPendingForOrigin,
      }
    )
  } catch (e) {
    console.error('active_account onChanged error:', e)
  }
}

// ORTAK TEMIZLIK YAZICISI (R5): `dapps` kayitlarindan Gizli Hesap adresini kilit altinda TAZE
// kayda uygulayarak siler. scrubPrivateFromDapps ve guardApprovalResult AYNI mutator'u kullanir
// (iki el yazimi kopya sessizce ayrisirdi). Idempotent: temizse yazmaz (storage.onChanged tetiklenmez).
// Hata FIRLATIR; cagiran karar verir (biri yutar ve false doner, digeri fail-closed ret verir).
async function scrubPrivate(privateAddress) {
  await updateDapps((fresh) => {
    const scrubbed = scrubPrivateAddress(fresh, privateAddress)
    if (scrubbed.changed) return scrubbed.dapps
  })
}

// Gizli Hesap adresini `dapps` kayitlarindan temizleyen TEK merkezi savunma (I2). Okuyucular
// (wallet_getPermissions, hesap gecisi yuku, typed-data hibesi) kirli bir kayitta Gizli
// Hesap adresini gorebilirdi. Gizli Hesap yoksa depoya hic yazmaz. HICBIR ZAMAN firlatmaz.
// Doner: kayit TEMIZ (temizlendi ya da temizlenecek bir sey yoktu) ise true, temizlik BASARISIZ ise
// false; hesap gecisi (handleActiveAccountChanged) false'ta gecisi DUSURMEZ, yalniz loglar ve yukleri suzer.
async function scrubPrivateFromDapps() {
  try {
    if (typeof chrome.storage?.local?.get !== 'function') return true
    const { vaults } = await chrome.storage.local.get('vaults')
    const privateAddress = findPrivateAccount(vaults)?.account?.address
    if (!privateAddress) return true
    await scrubPrivate(privateAddress)
    return true
  } catch (e) {
    console.error('dapps Gizli Hesap temizligi:', e)
    return false
  }
}
// SW her acildiginda bir kez (kirli kayit uyku sirasinda ya da eski surumden kalmis olabilir).
scrubPrivateFromDapps()

// OPSIYONEL cagri BILEREK (bkz. `vaults` dinleyicisi): bircok arka plan test takimi
// `chrome.storage.onChanged` tanimlamiyor.
chrome.storage.onChanged?.addListener?.(handleActiveAccountChanged)

// Kullanici istatistigi baska baglamdan (Ayarlar / bilgilendirme karti) kapatirsa kimlik ve
// sayac, sayac yazimlariyla AYNI seri kuyruktan silinir: kuyruktaki bir artis ya da ucustaki
// ping kapatmadan sonra bir sey geri yazamaz. Opsiyonel cagri: bazi test stub'larinda
// onChanged yok (yukaridaki vaults dinleyicisiyle ayni gerekce).
// YALNIZ analytics_enabled -> false siler: analytics_consent_version degisimi (kabul/yeniden onay) HICBIR SEY silmez.
chrome.storage.onChanged?.addListener?.((changes, area) => {
  if (area === 'local' && changes.analytics_enabled?.newValue === false) {
    void forgetQueued(chrome.storage.local)
  }
})

// net_version (spec 7.3 "net_version -> yerel"; boss karari: T4b'den BAGIMSIZ ve KOSULSUZ).
// Aktif agi O ANDA diskten okur. Kayit YOKSA varsayilan Ethereum'dur (eth_chainId'in "kayit
// yoksa 0x1" varsayimiyla AYNI); kayit VARKEN EVM disina (Solana/TON) cozuluyorsa 4901
// (requireEvmVm, mevcut kapi). Cevap aktif EVM zincirinin ONDALIK kimligi (metin); ag/fetch YOK.
// catch BIRAKILIR: depo okumasi/kapi firlatabilir ve dapp'in istegi askida kalmamali.
async function handleNetVersion(sendResponse) {
  try {
    // Siteler gizli modda DONMUS zinciri gorur (eth_chainId ile AYNI kaynak, A-I3): canli ag
    // okunursa net_version ile eth_chainId ayrisir ve sayfa gizli modu yoklayabilir.
    const currentNetwork = await dappVisibleNetwork()
    if (currentNetwork) requireEvmVm(currentNetwork)
    const raw = currentNetwork ? currentNetwork.chainId : 1
    const usable = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')
    const id = usable ? Number(raw) : NaN
    if (!Number.isSafeInteger(id) || id <= 0) {
      sendResponse({ error: { code: -32603, message: 'The active network has no numeric chain id.' } })
      return
    }
    sendResponse({ result: String(id) })
  } catch (e) {
    sendResponse({
      error: {
        code: dappErrorCode(e),
        message: e?.message === 'CHAIN_NOT_EVM' ? 'CHAIN_NOT_EVM' : 'Internal error',
      },
    })
  }
}

// Salt-okuma RPC gecidi (T4b, spec 6 G2 / 7.4 D). `default:` dalinda siniflandirma
// (classifyRpcMethod) YAPILDIKTAN SONRA cagrilir; yasak adlar buraya HIC gelmez.
//
// - Aktif agi O ANDA diskten okur. Kayit YOKSA varsayilan Ethereum'dur (eth_chainId'in
//   "kayit yoksa 0x1" varsayimiyla AYNI); kayit VARKEN EVM disina (Solana/TON) cozuluyorsa
//   4901 (requireEvmVm, mevcut kapi) -- okuma hic yapilmaz.
// - `chain` olarak kayit verilir ama forwardRead URL'leri PAKETLI veriden cozer; depodaki
//   `rpc` alani yok sayilir.
// - forwardRead ASLA firlatmaz ve hata govdesini suzer (kod araligi, URL sizdirmama,
//   "user rejected" ifadesi yok); yine de catch BIRAKILIR: depo okumasi/kapi firlatabilir
//   ve dapp'in istegi askida kalmamali.
async function handleReadRpc(action, message, sender, sendResponse) {
  try {
    // Salt-okuma DONMUS zincirin RPC'sine gider (siteler gizli modda donmus zinciri gorur,
    // A-I3): canli ag okunursa ayni sayfa eth_chainId'de baska, eth_call'da baska zincir gorur
    // ve gizli modu yoklayabilir. Okuma Gizli Hesap'a dair hicbir sey tasimaz (sayfa adresi
    // bilmez); iki modda ayni cevap icin gizli modda ENGELLENMEZ.
    const currentNetwork = await dappVisibleNetwork()
    if (currentNetwork) requireEvmVm(currentNetwork)
    const read = await forwardRead({
      method: action,
      params: message.params,
      chain: currentNetwork || { chainId: 1 },
      origin: resolveSenderOrigin(sender).origin,
    })
    sendResponse(read.ok ? { result: read.result } : { error: read.error })
  } catch (e) {
    sendResponse({
      error: {
        code: dappErrorCode(e),
        message: e?.message === 'CHAIN_NOT_EVM' ? 'CHAIN_NOT_EVM' : 'Internal error',
      },
    })
  }
}

function handleRuntimeMessage(message, sender, sendResponse) {
  const action = message.method || message.type;

  // KOKEN KAPISI — switch'ten ve ignoredResponses'tan ONCE.
  //
  // KAPATILAN ACIK: content.js sayfadan gelen mesajin payload'ini OLDUGU GIBI buraya
  // iletiyordu (tek kontrol, herhangi bir sayfanin yazabilecegi bir 'target' metni).
  // Asagidaki isleyiciler `sender`i parametre olarak aliyor ama GOVDELERINDE HIC
  // KULLANMIYORDU ve createWalletInstance yalnizca oturum anahtarina bakiyor. Sonuc:
  // cuzdan kilidi ACIKKEN, kullanicinin acik tuttugu HERHANGI bir site tek bir
  // postMessage ile keyfi bir islemi imzalatip yayinlayabiliyordu - onay ekrani hic
  // acilmadan (onay ekrani popup'ta yasar ve bu mesaj zaten popup'in onaydan SONRA
  // gonderdigi mesajdir).
  //
  // Kapi ADIN KENDISINE bakar, adin `type`ta mi `method`ta mi geldigine DEGIL:
  // dagitici `method || type` okudugu icin saldirgan ic aksiyon adini `method`
  // alanina saklayabilir. Politikanin tamami utils/messageGate.js'te.
  if (messageBlockReason(action, { fromWalletUi: isWalletUiMessage(sender) })) {
    // Solana isleyicileri (asagida) ayni reddi kendi koken kontrollerinde
    // 'FORBIDDEN_ORIGIN' dizgesiyle veriyordu ve arayuz o dizgeyi cevirip gosteriyor
    // (utils/solana/sendErrors.js). Kapi switch'ten ONCE calistigi icin red artik
    // buradan cikiyor; sekli korunmazsa AYNI reddin iki farkli gorunumu olur ve
    // ekranda cevrilmemis bir hata belirirdi. EVM/dapp tarafi EIP-1193 sekliyle
    // (4100) yanitlanmaya devam eder.
    sendResponse(String(action).startsWith('SOLANA_')
      ? { error: 'FORBIDDEN_ORIGIN' }
      : { error: { code: 4100, message: 'Unauthorized' } })
    return false
  }

  // SOLANA OZELLIK KAPISI — koken kapisindan hemen SONRA, switch'ten ONCE.
  //
  // Zincir kaydini listeden dusurmek (data/supportedChains) yalnizca EKRANLARI
  // kapatir: isleyiciler dagiticida durur ve cagrilabilir kalir. Arka plana mesaj
  // arayuzden DEGIL, acik bir sayfadan (content.js) ya da guncelleme oncesinden
  // kalmis bir popup penceresinden de gelebilir -- yani "arayuz gostermiyor"
  // kapi DEGILDIR.
  //
  // Koken kapisindan SONRA olmasi bilincli: yetkisiz koken reddi, ozellik
  // kapali/acik olmasindan BAGIMSIZ ayni cevabi vermeli; sira ters olsaydi
  // kapali bayrak, koken ihlalini 'SOLANA_DISABLED' diye maskeleyip guvenlik
  // kapisinin olctugu davranisi degistirirdi.
  //
  // Yanit TEK SEKILDE ('SOLANA_DISABLED'): bayrak kapaliyken solanaInjected.js
  // manifest'e HIC yazilmaz (manifest.config.js), yani sayfa tarafinda bu cevabi
  // EIP-1193/Wallet Standard sekline cevirecek bir dinleyici zaten yoktur.
  if (!SOLANA_ENABLED && isSolanaAction(action)) {
    sendResponse({ error: 'SOLANA_DISABLED' })
    return false
  }

  // XSTOCKS (CoW Al/Sat) OZELLIK KAPISI -- Solana kapisiyla AYNI kural: koken kapisindan SONRA
  // (sayfa kokenli COW_* bayraktan bagimsiz 'internal-only' ile duser), switch'ten ONCE.
  // Kapi 'COW_' ONEKINE baglidir (fail-closed): yeni bir COW_ aksiyonu eklenip buraya
  // yazilmasa bile bayrak kapaliyken calismaz. Arayuzun Al/Sat yuzeyini gizlemesi KAPI DEGILDIR:
  // arka plana mesaj eski bir popup'tan da gelebilir. pollCowOrders BURADAN GECMEZ (alarm yolu,
  // K10): bayrak surum arasinda kapansa bile havadaki emir izlenmeye devam eder.
  if (!XSTOCKS_ENABLED && isCowAction(action)) {
    sendResponse({ success: false, code: 'XSTOCKS_DISABLED' })
    return false
  }

  // GIZLI SIPARIS OZELLIK KAPISI: bayrak kapaliyken privacyGateActive() false olabilir ve
  // kapi hic calismaz; bu aksiyonlar yine de HIC calismamali (SOLANA_ENABLED kapisiyla ayni desen).
  // Aile, sayfa kokeni kuraliyla (isPrivateModeAction: PRIVATE_ oneki / _PRIVATE_ icerigi)
  // AYNI kuraldan turetilir; elle yazilmis bir liste iki kuralin ayrismasina yol acardi.
  if (!PRIVACY_ENABLED && isPrivateModeAction(action)) {
    sendResponse({ success: false, error: PRIVATE_GATE_CODES.DISABLED })
    return false
  }

  // ACILIS GERI ALMASI BEKLEMESI (A-M9): bayrak kapali ve depoda Gizli Hesap aktifse, sayfa
  // istekleri cikis gecisi bitene kadar bekletilir; yoksa o aralikta dapp yuzeyi acik kalirdi.
  if (privacyStartup && DAPP_METHODS.has(action)) {
    privacyStartup.then(() => handleRuntimeMessage(message, sender, sendResponse))
    return true
  }

  // GIZLI MOD KAPISI (spec 6) -- Solana kapisindan SONRA, switch'ten ONCE.
  // Karar depodan taze okunan aktif hesaba bakar; bu yuzden asenkron. Kontrol
  // gecerse AYNI mesaj nesnesiyle dagitici yeniden cagrilir (privacyChecked).
  // FAIL-CLOSED: karar verilemezse islem YAPILMAZ.
  if (privacyGateActive() && privacyNeedsCheck(action) && !privacyChecked.has(message)) {
    checkPrivacy(action, message)
      .then((decision) => {
        // Yalnizca TAM izin degeri (null) isleyiciye gecirir; tanimsiz / beklenmeyen
        // herhangi bir sey FAIL-CLOSED engeldir.
        if (decision === null) {
          privacyChecked.add(message)
          handleRuntimeMessage(message, sender, sendResponse)
          return
        }
        if (decision?.respond) return sendResponse(decision.respond)
        return respondPrivacyBlock(action, decision?.block || PRIVATE_GATE_CODES.CHECK_FAILED, message, sender, sendResponse)
      })
      .catch((e) => {
        console.error('privacy gate:', e)
        sendResponse(privacyBlockResponse(action, PRIVATE_GATE_CODES.CHECK_FAILED, message))
      })
    return true
  }

  // Etkinlik damgasi IKI kapidan birden gecer:
  //
  // 1) KOKEN: yalnizca cuzdan arayuzunden gelen mesajlar. Aksi halde acik bir
  //    sekmede provider'i periyodik yoklayan HERHANGI bir site
  //    (eth_chainId/eth_accounts cok yaygin) sayaci surekli sifirlar.
  //
  // 2) AKSIYON: yalnizca kullanicinin KENDI hareketi (utils/activityActions.js).
  //    Koken kapisi tek basina yetmiyordu: yan panel kapanmadigi icin cuzdanin
  //    KENDI kotasyon donguleri (SWAP_QUOTE 10 sn, BRIDGE_QUOTE 20 sn) saatlerce
  //    eklenti kokenli mesaj atiyor ve damgayi hic bayatlatmiyordu -- zaman
  //    asimi kilidi HIC gelmiyordu.
  if (isWalletUiMessage(sender) && isUserActivity(action)) refreshSession()

  // ONAY SONUCU KANALI: popup'in onay / ret yanitlari switch'e girmez ama bekleyen dapp
  // istegini COZER. Dizi messageGate'in INTERNAL_RESPONSES kumesiyle birebir ayni olmak
  // zorunda (messageGate.test.js) ve her adi gizli mod siniflandirmasinda TAM BIR kumede
  // (privacyGate.test.js). Gizli kapi etkinken SUCCESS yanitlari resolvePendingRequest'e
  // gecmeden once denetlenir (A-C1, guardApprovalResult).
  const ignoredResponses = [
    'SIGN_MESSAGE_SUCCESS', 'SIGN_MESSAGE_REJECTED',
    'CONNECT_WALLET_SUCCESS', 'CONNECT_WALLET_REJECTED',
    'SEND_TX_SUCCESS', 'SEND_TX_REJECTED'
  ]
  if (ignoredResponses.includes(action)) {
    if (privacyGateActive() && APPROVAL_RESULTS_CHECKED.has(action)) {
      guardApprovalResult(action, message).then((guarded) => resolvePendingRequest(guarded, sender))
      return
    }
    resolvePendingRequest(message, sender)
    return
  }

  switch (action) {
    case 'CHECK_UNLOCK':
      isUnlocked().then(unlocked => sendResponse({ unlocked }))
      return true
      
    case 'UNLOCK_WALLET':
      unlockWalletSession(message.masterKeyJwk).then(() => { countAnalytics('unlock'); sendResponse({ success: true }) })
      return true
      
    case 'LOCK':
      lockWallet().then(() => sendResponse({ success: true }))
      return true

    case 'SET_UI_MODE':
      // Switch burada GECERLILIK icin OTORITER: writeUiMode gecersiz bir modu
      // yazmayi kendi basina reddeder ama applyUiMode gecersiz girdide PANEL'e
      // DUSER -- ikisi ayri ayri cagrilirsa depodaki tercih (degismez) ile
      // UYGULANAN davranis (panele kayar) birbirinden AYRILIRDI. Bu yuzden
      // gecersiz mod switch'te, herhangi bir yazma/uygulama cagrisindan ONCE
      // reddedilir.
      //
      // Tercih diske yazilir ve ANINDA uygulanir; eklenti yeniden yuklenmesi
      // gerekmez. Uygulama ayrica onStartup/onInstalled/SW acilisinda tekrarlanir
      // (setPopup kalici degil). Politikanin tamami utils/uiMode.js'te.
      // KOKEN KAPISI, IKINCI KEZ (S4.6, savunma derinligi). Switch'ten ONCEKI
      // genel kapi bu mesaji zaten blokluyor -- yani bugun bir delik DEGIL --
      // ama Solana isleyicileri (SOLANA_GET_ADDRESS / SOLANA_SEND) kendi
      // kontrollerini tekrarliyor ve bu isleyici de arayuze ozel bir yetki
      // kullaniyor. Kapinin tek bir yerde durmasi, o tek yer yarin gevsetildiginde
      // bir sayfanin kullanicinin cuzdan yuzeyini degistirebilmesi demekti.
      if (!isWalletUiMessage(sender)) {
        sendResponse({ error: { code: 4100, message: 'Unauthorized' } })
        return false
      }

      if (!isValidUiMode(message.mode)) {
        sendResponse({ error: 'Invalid ui mode' })
        return false
      }
      writeUiMode(message.mode)
        .then(() => applyUiMode(message.mode))
        .then(mode => sendResponse({ success: true, mode }))
        .catch(e => sendResponse({ error: e.message }))
      return true

    case 'SOLANA_GET_ADDRESS':
      // Kasa acma yetkisi yalnizca cuzdan arayuzunde. Bir web sayfasi bu mesaji
      // gonderebilseydi kullanicinin gormedigi bir parola istemi tetiklenirdi.
      if (!isWalletUiMessage(sender)) {
        sendResponse({ error: 'FORBIDDEN_ORIGIN' })
        return false
      }
      resolveSolanaAddress()
        .then(result => sendResponse({ result }))
        .catch(e => sendResponse({ error: e.message }))
      return true

    case 'SOLANA_SEND':
      // Ayni gerekce: kasa acma yetkisi yalnizca cuzdan arayuzunde.
      if (!isWalletUiMessage(sender)) {
        sendResponse({ error: 'FORBIDDEN_ORIGIN' })
        return false
      }
      sendSolanaTransfer(message)
        .then(result => sendResponse({ result }))
        // e.message BAZI hatalarda BOS ("") olabilir (ornegin @solana/spl-token
        // TokenOwnerOffCurveError argumansiz firlatilir) - bos dizge FALSY
        // oldugu icin sinir otesine `{ error: '' }` gecerdi. Bir UI ekrani
        // `if (res.error) ... else res.result.signature` yazarsa bu durumda
        // BASARI dalina duser ve result yok diye patlar. Hicbir hata falsy
        // olarak sinir otesine GECEMEZ.
        .catch(e => {
          if (!SOLANA_UNCOUNTED_FAILURES.has(e?.message)) countAnalyticsFailure('transfer')
          sendResponse({ error: e?.message || e?.name || 'SOLANA_SEND_FAILED' })
        })
      return true

    case "HEARTBEAT":
      checkAndRecoverPendingTxs(); // Kurtarmayı tetikle
      // TON ucret makbuzlari ("odendi ama gitmedi") ayni tetikleyiciden. Alarm
      // dakikada bir; arayuz acildiginda kullaniciyi bir dakika bekletmeyelim.
      // Kendi ic kilidi (tonFeeRecovery) alarmla ust uste binmeyi engelliyor.
      recoverTonFees();
      sendResponse({ success: true })
      return false

    case "CHAIN_CHANGED":
      handleChainChanged(message, sendResponse)
      return true

    // Aktif hesap degistiginde EVM `accountsChanged` bu case'ten YAYILMAZ (spec 6 G4 f):
    // hesap degisiminin TEK tetikleyicisi `active_account` icin chrome.storage.onChanged
    // dinleyicisidir (handleActiveAccountChanged) -- Header VE bes sessiz yazici (hesap
    // olusturma/ice aktarma) ayni yoldan gecer. Burada da yayinlansaydi ayni gecis dapp'e
    // IKI KEZ bildirilirdi. Bu case yalniz Solana serisini korur (K10 askiya alma).
    case "ACCOUNT_CHANGED":
      (async () => {
        try {

          // SOLANA SERIDI (K10 / spec 7.3.1): kurallar announceSolanaAccountsCleared'in
          // basindaki notta (solana_dapps degismez, bagli her origin `change -> []` alir,
          // oturum askiya alinir). EVM `accountsChanged` artik storage.onChanged kapisindan
          // gider; bu case yalniz Solana serisini korur. KENDI try/catch'inde: Solana
          // tarafindaki bir hata asagidaki success:true yanitini bozmaz.
          await announceSolanaAccountsCleared()

          // Hesap degisimi modu da degistirmis olabilir (Gizli Hesap'a giris / cikis):
          // yan etkiler depodaki duruma gore tamamlanir (healPrivacyTransitionState).
          // EVM `accountsChanged` BURADAN gitmez: tek tetikleyici active_account onChanged
          // dinleyicisidir (handleActiveAccountChanged; gizli hesap orada 'EVM'siz hesap' sayilir).
          await reconcilePrivacyTransitionState()
          sendResponse({ success: true })
        } catch (e) {
          console.error('ACCOUNT_CHANGED error:', e)
          sendResponse({ success: false })
        }
      })()
      return true

    // GIZLI MOD gecisi (spec 4.2). INTERNAL_ACTIONS'ta: yalniz cuzdan arayuzu.
    case "PRIVACY_MODE_SET":
      handlePrivacyModeSet(message, sendResponse)
      return true

    // GIZLI SIPARIS teklifi (spec 4.2 akis 2-3). Kapi kaynagi ve ciktiyi denetledi.
    case "PRIVATE_QUOTE":
      privateQuote(message, sendResponse)
      return true

    // SilentSwap durum ozeti (salt okunur; kapi ALWAYS_ALLOWED): yalniz { feeBps, minUsdc, maxUsdc, available }.
    case "PRIVATE_PROVIDER_INFO":
      privateProviderInfo(sendResponse)
      return true

    // GIZLI SIPARIS yatirmasi (Task 7). Mesaj yalniz { ticket, gas, atsQuoted } tasir; kaynak,
    // cikti ve yatirma verisi saklanan tekliften gelir (kapi da ayni kaydi okur).
    case "PRIVATE_ORDER":
      privateOrder(message, sendResponse)
      return true

    // Gizli siparis listesi ve iadesi (Task 8). Kapi yalniz gizli modda gecirir; iade yetkisi
    // isleyicide TAZE getOrder ile verilir.
    case "PRIVATE_ORDERS":
      privateOrdersList(sendResponse)
      return true

    case "PRIVATE_REFUND":
      privateRefund(message, sendResponse)
      return true

    case "DISCONNECT_DAPP":
      (async () => {
        try {
          const { hostname } = message
          // Tell the specific dapp that the connected user address is null.
          await notifyDappTab(hostname, 'accountsChanged', [])
          sendResponse({ success: true })
        } catch(e) {
          console.error('DISCONNECT_DAPP error:', e)
          sendResponse({ success: false })
        }
      })()
      return true

    // TON'un DISCONNECT_DAPP karsiligi. DISCONNECT_DAPP'ten FARKI: silme burada
    // (arka planda) yapilir, cagiran bilesen (Dapps.vue) yalniz listeyi tazeler --
    // EVM tarafinda oldugu gibi iki yerde (bilesen + arka plan) silmek, biri
    // basarisiz oldugunda ekranla disk arasinda kalici bir ayrisma birakirdi.
    // UI baglamlarinin (onboarding) islem sayaci istegi. SW TEK YAZAR: UI sayaca dogrudan
    // yazmaz. messageGate.INTERNAL_ACTIONS'ta; kaba beyaz listeyle sinirli (transfer/swap/
    // bridge arka plandan dogrudan sayilir, mesajla ISTENEMEZ).
    case "ANALYTICS_COUNT": {
      const kind = message?.message?.kind
      // Beyaz liste: transfer/swap/bridge/unlock/*Failed mesajla ISTENEMEZ (arka plandan sayilir).
      if (kind === 'walletCreate' || kind === 'walletImport' || kind === 'open') countAnalytics(kind)
      else if (kind === 'screen' && typeof message?.message?.key === 'string') {
        try {
          void countAnalyticsGated('screen', { screen: message.message.key }).catch(() => {})
        } catch { /* yan ozellik: sessiz */ }
      }
      sendResponse({ success: true })
      return true
    }

    case "DISCONNECT_TON_DAPP":
      (async () => {
        try {
          const hostname = message.hostname
          const { ton_dapps = {} } = await chrome.storage.local.get('ton_dapps')
          // OKU-DEGISTIR-YAZ yalnizca SILINECEK bir oturum GERCEKTEN VARSA
          // yapilir. Hostname icin kayit yoksa butun ton_dapps haritasini GERI
          // YAZMAK, TAM O ANDA baska bir istekten gelen bir putTonSession'i
          // (or. kullanici baska bir sekmede TAM O SIRADA yeni bir TON dapp'ine
          // baglaniyorken) EZEBILIR -- klasik kayip-guncelleme yarisi (bkz.
          // tonDappFunctions.js:handleTonSend disconnect dalindaki AYNI gerekce).
          // Yaziya hic GEREK yoksa yazma.
          if (ton_dapps[hostname]) {
            await chrome.storage.local.set({ ton_dapps: removeTonSession(ton_dapps, hostname) })
          }
          // Dapp'e HABER VERILMEZSE bagli oldugunu sanmaya devam eder ve her
          // isteginde kod 100 (UNKNOWN_APP) yer -- kullanici bunu "cuzdan bozuk"
          // diye okur. Oturum onceden yoksa bile bildirim ZARARSIZ (idempotent):
          // boyle bir durumda dapp zaten baglanti gormuyordur.
          await notifyTonDapp(hostname, { event: 'disconnect', id: Date.now(), payload: {} })
          sendResponse({ success: true })
        } catch (e) {
          console.error('DISCONNECT_TON_DAPP error:', e)
          sendResponse({ success: false, error: e.message })
        }
      })()
      return true

    case "SWAP":
      swap(message, sender, sendResponse)
      return true

    case "SWAP_QUOTE":
      swapQuote(message, sender, sendResponse)
      return true

    case "BRIDGE_QUOTE":
      getBridgeQuote(message, sender, sendResponse)
      return true

    case "BRIDGE":
      bridge(message, sender, sendResponse)
      return true

    case "SIGN":
      signInternal(message, sender, sendResponse)
      return true

    // IC AKSIYON (messageGate): eth_signTypedData_v4 onay ekraninin imzalat aksiyonu.
    // Koken kapisi bunu sayfadan gelirse switch'e ulasmadan 4100 ile reddeder; imza
    // yalniz arka planin KENDI kaydindan uretilir (confirmStoredTypedData).
    case "SIGN_TYPED_DATA_CONFIRM":
      signTypedDataConfirm(message, sender, sendResponse)
      return true

    case "SEND_TRANSACTION":
      sendTxInternal(message, sender, sendResponse)
      return true

    case "SEND_TON_TRANSACTION":
      sendTonInternal(message, sender, sendResponse)
      return true

    case "TON_DAPP_SEND":
      tonDappSend(message, sender, sendResponse)
      return true

    case "TON_DAPP_SIGN":
      tonDappSign(message, sender, sendResponse)
      return true

    // IC AKSIYON (messageGate). Kapat-yalniz TonConnect ekrani current_request'i
    // silmeden once sorar: kayit hala bir pencereye bagliysa kayit onundur (B1).
    case "TON_DAPP_REQUEST_STATE":
      sendResponse({ state: pendingRequestState(message.requestId) })
      return false

    // IC AKSIYON (messageGate): Solana onay ekraninin imzalat aksiyonu.
    // Sayfadan gelebilseydi kullanicinin hic gormedigi bir Solana islemi
    // imzalanip dapp'e teslim edilirdi -- TON_DAPP_SIGN ile AYNI gerekce.
    case "SOLANA_DAPP_SIGN_TX":
      handleSolanaDappSignTx(message, sender, sendResponse)
      return true

    case "SEND_TON_JETTON":
      sendJettonInternal(message, sender, sendResponse)
      return true

    case "TON_FEE_IDENTITY":
      tonFeeIdentity(message, sender, sendResponse)
      return true

    case "TON_SWAP_FEE_ACTION":
      tonSwapFeeAction(message, sender, sendResponse)
      return true

    case "TON_CONNECT_IDENTITY":
      tonConnectIdentity(message, sender, sendResponse)
      return true

    case "GASLESS_TOKEN_OPTIONS":
      gaslessTokenOptions(message, sender, sendResponse)
      return true

    case "ATS_FUEL_BALANCE":
      atsFuelBalance(message, sender, sendResponse)
      return true

    case "ATS_FEE_QUOTE":
      atsFeeQuote(message, sender, sendResponse)
      return true

    case "ATS_SWAP_FEE_QUOTE":
      atsSwapFeeQuote(message, sender, sendResponse)
      return true

    case "ATS_BRIDGE_FEE_QUOTE":
      atsBridgeFeeQuote(message, sender, sendResponse)
      return true

    case "ATS_PRIVATE_FEE_QUOTE":
      atsPrivateFeeQuote(message, sendResponse)
      return true

    case "ATS_RUN_ONBOARDING":
      atsRunOnboarding(message, sender, sendResponse)
      return true

    case "ATS_SALE_QUOTE":
      atsSaleQuote(message, sender, sendResponse)
      return true

    case "COW_QUOTE":
      cowQuote(message, sender, sendResponse)
      return true

    case "COW_PLACE_ORDER":
      cowPlaceOrder(message, sender, sendResponse)
      return true

    case "COW_ORDERS_REFRESH":
      cowOrdersRefresh(message, sender, sendResponse)
      return true

    case "COW_APPROVE_QUOTE":
      cowApproveQuote(message, sender, sendResponse)
      return true

    case "COW_APPROVE_EXECUTE":
      cowApproveExecute(message, sender, sendResponse)
      return true

    // IC AKSIYONLAR (messageGate): ilk alim kapisi. Sayfa kokenli mesaj switch'e ulasmadan 4100 ile
    // reddedilir. Adlar COW_ ile baslamaz (xStocks bayragi kapisina girmez; bStocks'u da kapsarlar).
    case "STOCK_GATE_STATUS":
      stockGateStatus(message, sendResponse)
      return true

    case "COW_FEE_STATUS":
      cowFeeStatus(message, sender, sendResponse)
      return true

    case "COW_FEE_PAY":
      cowFeePay(message, sender, sendResponse)
      return true

    case "COW_FEE_APPROVE_CHANGE":
      cowFeeApproveChange(message, sender, sendResponse)
      return true

    case "ATS_SALE_EXECUTE":
      atsSaleExecute(message, sender, sendResponse)
      return true

    case "CHECK_TX_STATUS":
      checkTransactionStatus(message, sender, sendResponse)
      return true

    case 'eth_requestAccounts':
      handleConnectWallet(message, sender, sendResponse)
      return true

    case 'eth_accounts':
      handleGetAccounts(message, sender, sendResponse)
      return true

    case "eth_sendTransaction":
      sendTxDapp(message, sender, sendResponse)
      return true

    case "personal_sign":
      signMessageDapp(message, sender, sendResponse)
      return true

    // EIP-712 v4 (spec 6 G1): `personal_sign`in ikizi. v3/v1 (`eth_signTypedData_v3`,
    // `eth_signTypedData`) BILEREK case'siz: `default:` 4200 verir.
    case 'eth_signTypedData_v4':
      signTypedDataDapp(message, sender, sendResponse)
      return true

    case 'eth_chainId':
      handleGetChainId(sendResponse)
      return true

    // EIP-3326. Bu iki ad DAPP_METHODS'a da yazildi (utils/messageGate.js):
    // messageGate.test.js buradaki HER `case` adinin ya INTERNAL_ACTIONS ya
    // DAPP_METHODS icinde olmasini sart kosuyor. INTERNAL_ACTIONS'a YAZILMAZ --
    // oraya yazilan ad sayfadan gelince 4100 ile reddedilir ve metot hic
    // calismaz; bu ikisi tam da SAYFADAN gelmek zorunda.
    case 'wallet_switchEthereumChain':
      handleSwitchChain(message, sender, sendResponse)
      return true

    case 'wallet_addEthereumChain':
      handleAddChain(sendResponse)
      return true

    // EIP-2255 (spec 6 G3). Iki ad DAPP_METHODS'a da yazildi (utils/messageGate.js):
    // INTERNAL_ACTIONS'a YAZILMAZ -- sayfadan GELMEK zorunda. wagmi disconnect'te
    // `wallet_revokePermissions`i 100 ms zaman asimiyla cagirir: yol pencere acmaz ve kisa.
    // `wallet_requestPermissions` BILEREK case'siz (default: 4200).
    case 'wallet_getPermissions':
      // Kirli kayit okunmadan once temizlenir (I2); temizlik hata verse bile cevap verilir.
      scrubPrivateFromDapps().then(() => getPermissionsDapp(message, sender, sendResponse))
      return true

    case 'wallet_revokePermissions':
      // `notify` hedef hostname'e accountsChanged([]) yollar; `rejectPendingForOrigin` izni
      // kaybeden origin'in bekleyen onaylarini 4100 ile reddedip pencereyi kapatir (T8).
      revokePermissionsDapp(message, sender, sendResponse, { notify: notifyDappTab, rejectPendingForOrigin })
      return true

    case 'tonconnect_connect':
      handleTonConnect(message, sender, sendResponse)
      return true

    case 'tonconnect_restore':
      handleTonRestore(message, sender, sendResponse)
      return true

    case 'tonconnect_send':
      handleTonSend(message, sender, sendResponse)
      return true

    // Solana Wallet Standard serit. Her case YALNIZCA `return true` yapar: govde
    // solanaDappFunctions.js'te ve KENDI try/catch'inde -- dagitici buraya hicbir
    // .catch() koymuyor, yani isleyicinin icinde yakalanmayan bir hata sessizce
    // reddedilmemis bir promise birakir ve dapp'in await'i sonsuza kadar asilir.
    case 'solana_connect':
      handleSolanaConnect(message, sender, sendResponse)
      return true

    case 'solana_disconnect':
      handleSolanaDisconnect(message, sender, sendResponse)
      return true

    // IC AKSIYON (messageGate): kasayi ACAR. Yukaridaki koken kapisi bunu switch'e
    // hic ulasmadan reddeder; buradaki case yalnizca cuzdan arayuzunden gelen
    // mesaj icin vardir.
    case 'SOLANA_CONNECT_IDENTITY':
      handleSolanaConnectIdentity(message, sender, sendResponse)
      return true

    // IC AKSIYON: keyfi bir TAM ORIGIN alir ve o oturumu siler. Sayfadan
    // gelebilseydi bir web sayfasi KENDI DISINDAKI origin'lerin Solana
    // baglantilarini kesebilirdi.
    case 'DISCONNECT_SOLANA_DAPP':
      handleDisconnectSolanaDapp(message, sender, sendResponse)
      return true

    case 'solana_signMessage':
      handleSolanaSignMessage(message, sender, sendResponse)
      return true

    case 'solana_signIn':
      handleSolanaSignIn(message, sender, sendResponse)
      return true

    // IC AKSIYON (messageGate): onay ekraninin imzalat aksiyonu (mesaj + SIWS).
    // Sayfadan gelebilseydi kullanicinin hic gormedigi bir mesaj kasa acilarak
    // imzalanirdi.
    case 'SOLANA_DAPP_SIGN_MESSAGE':
      handleSolanaDappSignMessage(message, sender, sendResponse)
      return true

    // Task 29 isleyiciyi yaziyor, kabloyu BURASI kuruyor. Dagitici ACIK bir
    // switch ve sonu `default:` (4200, bkz. unsupportedMethodError)
    // -- genel bir DAPP_METHODS yonlendiricisi YOK. Bu case olmadan hem Wallet
    // Standard'in `solana:signTransaction`i (Task 33) hem de legacy
    // `signTransaction`/`signAllTransactions` (Task 46/47) 'Unknown message
    // type' alir ve M3'un kabul olcutu ("v0 agregator islemi cozumlenip
    // imzalaniyor") TARAYICIDA gecemez -- birim testleri isleyiciyi dogrudan
    // cagirdigi icin hepsi yesil kalirken.
    case 'solana_signTransaction':
      // Kendi try/catch'i ISLEYICININ ICINDE: dagitici .catch() koymuyor.
      handleSolanaSignTransaction(message, sender, sendResponse)
      return true

    case 'solana_signAndSendTransaction':
      // Kendi try/catch'i ISLEYICININ ICINDE (sozlesme): dagitici .catch()
      // koymuyor. `return true` yanit kanalini acik tutar -- onay penceresi
      // kapanana kadar sendResponse cagrilmayabilir.
      handleSolanaSignAndSend(message, sender, sendResponse)
      return true

    // Bilinmeyen/yasak HER ad 4200 (spec 6 G5/N2): kodsuz dizge hatasi viem'de
    // `UnknownRpcError` (-1) sayilip uc kez yeniden denenirdi. Mesaja sayfanin adi
    // sinirli/temizlenmis yansir (unsupportedMethodError).
    default:
      // net_version (boss karari): T4b'den BAGIMSIZ, KOSULSUZ yerel cevap; case DEGIL (spec 7.3).
      // Siniflandirmadan (varsa T4b okuma gecidi) ONCE yapilir.
      if (action === 'net_version') {
        handleNetVersion(sendResponse)
        return true
      }
      // T4b (spec 6 G2, 7.4 D): izinli salt-okuma adlari upstream RPC'ye gider; yasak/bilinmeyen
      // HER ad 4200 (T14a). Siniflandirma BURADA yapilir: yasak ad forwardRead'e (ve fetch'e) HIC
      // ulasmaz. net_version yukarida (Task 2) yerelde cevaplandi ve buraya hic gelmez.
      if (classifyRpcMethod(action) !== 'deny') {
        handleReadRpc(action, message, sender, sendResponse)
        return true
      }
      sendResponse({ error: unsupportedMethodError(action) })
      return false
  }
}
chrome.runtime.onMessage.addListener(handleRuntimeMessage)

async function swap(message, sender, sendResponse) {
  // LCX HISSESI (Bolum 2, Gorev 6): satir katmani bellekte degilse (servis isci yeni kalkti) depodan yuklenir; sonra hisse istegi
  // (lcxKind 'rwa') ya da genel takasta LCX hissesi (use_rwa reddi) KART ACILMADAN, ag istegi ve imzadan ONCE karara baglanir.
  // Bayrak kapaliyken ve lcxKind 'rwa' degilken ek async YOK: akis bugunku gibi.
  let rwa = null
  if (LCX_ENABLED) await ensureLcxStockRows()
  if (LCX_ENABLED || message.message?.lcxKind === 'rwa') {
    const route = await lcxStockExecRoute(message.message, (issuer) => getStockGate().evaluateIssuer({ issuer }), { signing: true })
    if (route?.body) return sendResponse(route.body)
    if (route?.gateReason) return sendResponse({ error: stockGateError(route.gateReason) })
    rwa = route?.rwa ?? null
  }
  // ATS SATISI ERKEN DALI (spec §6.2) -- TON dalinin karsiligi, ama kuyruktan ve islem
  // kaydindan ONCE: satis teklif tazeligi kararini (requote) kayit acmadan kendisi verir.
  // Satis cifti Pancake'e HIC gitmez. Bayrak kapaliyken liveSaleRequest null: yol birebir ayni.
  // LCX teklifi tasiyan mesaj satis motoruna da gitmez: satis cifti icin LCX teklifi uretilmez (swapQuote satisi once
  // dallar), yani bu teklif ciftle eslesmiyor; kullanicinin gordugu fiyat baska bir motordan imzalanmaz.
  if (hasLcxQuote(message.message) && liveSaleRequest(message.message)) return sendResponse(lcxErrorBody(new LcxExecError('LCX_QUOTE_MISMATCH')))
  if (liveSaleRequest(message.message)) return atsSaleExecute(message, sender, sendResponse)
  const { chainId, inTokenAddress, outTokenAddress, amount, slippage,
          inTokenData, outTokenData } = message.message
  // ILK ALIM KAPISI (spec ilk-alim-kapisi 5.2): anahtar CIKTI tokenidir; girdisi hisse olan Sat ve cikti hisse
  // olmayan her takas acik kalir, hisse->hisse Al sayilir. Hisse olmayan ciktida SIFIR ek async: stockOutputIssuer
  // esitzamanli sorulur, null ise ne await ne depo okumasi ne ag. Kapi 'queued' kaydindan ve her ag
  // cagrisindan ONCE durur (ret hayalet "Takas" karti birakmaz). Karar hesaba bagli degildir (K39): imza hesabini
  // resolveAccount mesajda hesap yokken depodaki active_account'tan alir.
  if (stockOutputIssuer(chainId, outTokenAddress)) {
    const g = await getStockGate().evaluate({ chainId, outAddress: outTokenAddress })
    if (!g.ok) return sendResponse({ error: stockGateError(g.reason) })
  }
  const txId = uniqueKey()
  // Alanlar YALNIZ ilk yazimda kurulur: updateTxStatus meta'yi YAYARAK
  // birlestiriyor, yani sonraki 'processing'/'success' yazimlari bunlari SILMEZ.
  //
  // `symbol` MIKTAR SATIRININ BIRIMIDIR: o alan yazilmadiginda kart "Takas
  // 0.01407177" gibi BIRIMSIZ bir sayi gosteriyordu. VERILEN tokenin sembolu.
  updateTxStatus(txId, 'queued', {
    chainId, amount, type: 'Swap',
    ...(inTokenData?.symbol ? { symbol: inTokenData.symbol } : {}),
    ...swapPairMeta(inTokenData, outTokenData),
  })
  
  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      // try'dan ONCE: catch bunu gormeli (try icinde bildirilen let catch'te ReferenceError atar ve acilir pencere hic yanit almaz).
      let lcxPrepared = false
      try {
        updateTxStatus(txId, 'processing', { chainId, amount, type: 'Swap' })
        const found = supported_chains.find(chain => chain.chainId === chainId)
        if (!found) throw new Error("Unsupported chain")
        // SIRA BILEREK BOYLE (iki dalin bulustugu yer):
        //  1) KIMLIK kapisi yalnizca TON OLMAYAN zincirlere uygulanir. TON kaydinin
        //     `rpc` dizisi BOS oldugu icin requireEvmChain TON'u da reddederdi -- oysa
        //     TON'da takas VAR (STON.fi) ve kendi koluna gitmeli. Solana buraya ULASIR
        //     ve burada durur: arayuz Swap ekranini Solana'da gizler ama bu mesaj eski
        //     bir popup'tan ya da baska bir sekmeden HER ZAMAN gelebilir; sessizce
        //     found.rpc[0] okumak (Solana kaydinda rpc YOK) yerine acik hata.
        //  2) AKIS kapisi HER zincir icin: "bu zincirde takas ozelligi var mi" (tek
        //     politika tablosu, chainKind.js). TON dalindan ONCE gelmeli, yoksa TON
        //     ikinci savunma katmanini atlar.
        //  3) TON dallanmasi -- provider KURULMADAN once (bkz. swapQuote'daki ayni not).
        if (!isTon(chainId)) requireEvmChain(found)
        assertChainFlow(found, 'swap')

        // TON bir LCX agi degil: LCX teklifi tasiyan mesaj TON motoruna gitmez (bkz. satis dali notu).
        if (hasLcxQuote(message.message) && isTon(chainId)) throw new LcxExecError('LCX_QUOTE_MISMATCH')
        if (isTon(chainId)) {
          const out = await tonSwapExecute(message, txId)
          resolve(out)
          return
        }

        const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
        const account = await resolveAccount(message.message)
        const wallet = await createWalletInstance(account, provider)
            
        const swapManager = new MultiChainSwapManager(wallet.privateKey, chainId)

        // LCX dali (Bolum 1, Gorev 7): mesaj `lcxQuote` tasiyorsa cagri listesi LCX build'inden kurulur ve DOGRULANIR
        // (prepareLcxSwap); asagidaki UC yol (ATS / gazsiz / normal) bugunku cagri listesi yerine bunu kullanir. Ret
        // varsa burada firlatir: hicbir yola, imzaya ya da bugunku motora (yedek) ulasilmaz. lcxQuote yoksa null.
        const lcx = hasLcxQuote(message.message)
          ? await prepareLcxSwap({ message: message.message, account, wallet, provider, swapManager, now: Date.now(), rwa, preview: false })
          : null
        // Hazirlik dondu (LCX olmayan mesajda da): bundan sonraki hata imzadan onceki ret sayilmaz, kart ve sayim eski yolda kalir
        // (tek istisna K25: catch'teki capRefusal). Bkz. catch'in basindaki erken donus dali.
        lcxPrepared = true

        // ATS: swap ucreti ATS ile + OP BASINA KOMISYON (belge "Swap ve Bridge Komisyonu").
        //
        // `atsSwap` BAYRAGI KAPIYI TUTAN TEK SEYDIR — sendTxInternal'daki `atsTransfer` ile
        // ayni desen: bayragi YALNIZCA Swap ekrani gonderir. Dapp'in tetikledigi bir swap bu
        // koldan GECMEZ ve mevcut Pimlico/native yolunda kalir. Zincirden ("ATS zinciri mi")
        // TURETMEK, kullanicinin onaylamadigi islemleri ATS paymaster'ina sokardi.
        //
        // Komisyon, buildOpCallData icinde calls[0]'a konur ve YALNIZ 'local' bolgede
        // (BSC) — spoke zincirlerde komisyon zaten BSC tahsilatinin icindedir.
        // Gonderim yolu TEK yardimcidan okunur (lcxSendPath): prepareLcxSwap makerSwap'in gazsiz yolda reddi icin ayni kurali kullanir.
        const sendPath = lcxSendPath(message.message, chainId)
        const { atsQuoted } = message.message
        if (sendPath === 'ats') {
          // NATIVE GIRDILI SWAP (BNB -> token) ENGELLENMEZ ve bu bilincli:
          // §06.3'un hedefi native->native KOPRU rotalaridir (bkz. buildBridgeCalls). Bir
          // swap'ta `msg.value` kullanicinin KENDI hesabindan cikar — paymaster yalnizca
          // gazi oder. Bu, Send akisindaki native transferin ATS ile calismasiyla ayni
          // durumdur: kullanici gonderecek native'e sahiptir, GAZ icin native'i yoktur.
          // Blanket bir yasak, ATS zorunlu oldugu icin BNB -> token swap'ini bu on agda
          // tumden imkansiz kilardi. Yetersiz native zaten ekrandaki bakiye kontrolune takilir.
          const { calls } = lcx || await swapManager.buildSwapCalls(inTokenAddress, outTokenAddress, amount, slippage)
          let atsResult
          let atsSwapUserOpHash = null
          // Asil op relay edilince (hash geldi, unconfirmed/bootstrap degil) popup cevabi serbest kalir;
          // kuyruk gorevi makbuza (executeAtsTransfer donusune) kadar acik kalir.
          const swapRelayedGate = makeRelayedGate({
            resolve: ({ txHash: relayedHash }) => resolve({ success: true, hash: relayedHash, pending: true }),
          })
          try {
            atsResult = await executeAtsTransfer({
              privateKey: wallet.privateKey, chainId, rpcUrl: found.rpc[0].url,
              calls, quoted: atsQuoted,
              // SABIT dizge — UI'dan OKUNMAZ: mesajdan gelen bir opKind komisyon tohumunu
              // dusurup fazladan bir /quote turu (ve kotu halde sessiz gelir kaybi) uretirdi.
              opKind: 'swap',
              onProgress: ({ step, total, kind }) => updateTxStatus(txId, 'processing', {
                chainId, amount, type: 'Swap', step, total, stepKind: kind,
              }),
              onUserOp: ({ userOpHash, kind }) => { if (kind === 'swap') atsSwapUserOpHash = userOpHash },
              // ats:true isareti: kart yalniz userOp olayiyla 'success' olur (TX status 1 ic revert'u gizler).
              onRelayed: (info) => {
                const { txHash: relayedHash, kind } = info
                updateTxStatus(txId, 'processing', {
                  txHash: relayedHash, chainId, amount, type: 'Swap', stepKind: kind,
                  ats: true, ...(kind === 'swap' && atsSwapUserOpHash ? { userOpHash: atsSwapUserOpHash } : {}),
                })
                swapRelayedGate(info)
              },
            })
          } catch (e) {
            // MAKBUZ DOGRULANAMADI (atsPaymaster.confirmUserOp): hata txHash TASIYORSA islem ZINCIRE
            // GITMISTIR (2026-08-05 "makbuz vermeyen RPC" olayi). Bunu "basarisiz" diye atmak kullaniciya
            // "gonderilemedi, tekrar dene" dedirtir ve ikinci (CIFT) alima yol acar. Hata DEGIL, belirsiz
            // sonuc: kayit 'processing' + txHash kalir (Gecmis'ten izlenir), yanit `unverified:true` tasir.
            if (e && e.txHash) {
              updateTxStatus(txId, 'processing', {
                txHash: e.txHash, chainId, amount, type: 'Swap', ats: true,
                ...((e.userOpHash || atsSwapUserOpHash) ? { userOpHash: e.userOpHash || atsSwapUserOpHash } : {}),
              })
              countAnalytics('swap', chainId)
              resolve({ success: true, hash: e.userOpHash || e.txHash, txHash: e.txHash, unverified: true })
              return
            }
            throw e
          }
          // executeAtsTransfer userOp `success !== true` iken ZATEN FIRLATIR ('transfer islemi basarisiz veya sonucu
          // dogrulanamadi', txHash'siz): ic revert 'success' diye yazilmaz, asagidaki catch kaydi 'error' yapar.
          const { hash, txHash } = atsResult
          updateTxStatus(txId, 'success', { txHash: txHash || hash, chainId, amount, type: 'Swap' })
          countAnalytics('swap', chainId)
          resolve({ success: true, hash })
          return
        }

        // GASLESS: approve + swap tek UserOp'ta (token ile gas)
        const { gasToken, bundlerBase } = message.message
        if (sendPath === 'gasless') {
          // LCX cagri listesi tanimlayici (lcxGas) tasiyabilir: bundler'a / viem'e YALNIZ duz { to, value, data } gider.
          const { calls: rawCalls } = lcx || await swapManager.buildSwapCalls(inTokenAddress, outTokenAddress, amount, slippage)
          const calls = lcx ? plainCalls(rawCalls) : rawCalls
          const bundlerToken = await getBundlerToken({ signer: wallet, bundlerBase })
          const { hash, waitPromise } = await executeSponsored({
            privateKey: wallet.privateKey, chainId, rpcUrl: found.rpc[0].url, bundlerBase, calls, gasToken, bundlerToken,
          })
          updateTxStatus(txId, 'processing', { txHash: hash, userOpHash: hash, chainId, amount, type: 'Swap' })
          countAnalytics('swap', chainId)
          resolve({ success: true, hash })
          waitPromise.then((rcpt) => {
            const ok = rcpt && rcpt.receipt?.status !== 'reverted'
            updateTxStatus(txId, ok ? 'success' : 'error', { txHash: rcpt?.receipt?.transactionHash || hash, chainId, amount, type: 'Swap' })
          }).catch(() => updateTxStatus(txId, 'error', { ...txErrorMeta('SWAP_USEROP_FAILED'), chainId, amount, type: 'Swap' }))
          return
        }

        // LCX: onaylar sirayla gonderilip makbuzlari beklenir, sonra takas (sendLcxCalls); donus sekli executeSwap'inki.
        const data = lcx
          ? await sendLcxCalls(wallet, lcx.calls)
          : await swapManager.executeSwap(inTokenAddress, outTokenAddress, amount, slippage)

        updateTxStatus(txId, 'processing', { txHash: data.hash, chainId, amount, type: 'Swap' })
        countAnalytics('swap', chainId)
        resolve({ success: true, hash: data.hash })

        // Kuyruğu bloke etmeden Promise'in arka planda tamamlanmasını bekle!
        data.waitPromise.then((receipt) => {
          if (receipt && receipt.status === 0) {
            updateTxStatus(txId, 'error', { ...txErrorMeta('ONCHAIN_FAILED'), chainId, amount, type: 'Swap' })
          } else {
            updateTxStatus(txId, 'success', { txHash: data.hash, chainId, amount, type: 'Swap' })
          }
        }).catch((e) => {
          // Sonuc BILINMIYOR (RPC kopmasi): kart hash'li 'processing' kalir, kurtarma cozer.
          if (e?.unresolved) return
          updateTxStatus(txId, 'error', { ...txErrorMeta('SWAP_EXECUTION_FAILED', e.message), chainId, amount, type: 'Swap' })
        });
        
      } catch (error) {
        // K25: ATS islem sinirina takilan LCX takasi (ATS_OP_ABOVE_TX_CAP) too_large_for_block'a eslenir (modul duzeyi lcxTxCapRefusal).
        const capRefusal = lcxTxCapRefusal(message.message, error)
        // IMZADAN ONCE RET (spec 4.4.4): prepareLcxSwap donmeden firlayan LcxExecError (teklif, bakiye, build, koruma retleri; maker_unsupported
        // ve too_large_for_block dahil) ve K25 (ATS_OP_ABOVE_TX_CAP: paymaster'dan hicbir sey istenmeden durur) hayalet kart birakmaz ve
        // takas hatasi sayilmaz: kart silinir, yanit gider, donulur. Silme sinirli beklenir, hatasi reddi gizlemez. Hazirlik dondukten sonraki
        // hatalar (ONCHAIN_FAILED, route_not_executable, K37 govdesi, ucret tavani, ATS_PREVIEW_ON_SEND) asagidaki eski yolda kalir.
        const refusedBeforeSend = capRefusal !== null || (hasLcxQuote(message.message) && !lcxPrepared && error instanceof LcxExecError)
        if (refusedBeforeSend) {
          // Silme en cok LCX_REFUSAL_DELETE_WAIT_MS beklenir: depo hic donmezse yanit ve transactionQueue gorevi tikanmaz (T13 oncesi ret
          // yaniti depoya bagli degildi). Silme sinirdan sonra da surer. Hatasi bir kez, SABIT etiketle izlenir (adres, tutar, anahtar ya da
          // hata iletisi gunluge GIRMEZ): silinemeyen kart 'processing' kalir (kurtarma txHash'siz karti atlar), nedeni gorunur olsun.
          let timer
          const deleted = (async () => {
            try { await withStorageList(CURRENT_TRANSACTIONS, (list) => list.filter((t) => t.id !== txId)) } catch { console.warn('LCX ret: kart silinemedi') }
          })()
          await Promise.race([deleted, new Promise((resolve) => { timer = setTimeout(resolve, LCX_REFUSAL_DELETE_WAIT_MS) })])
          clearTimeout(timer)
          reject(lcxErrorBody(capRefusal || error))
          return
        }
        // Basari dali hata sayimindan ONCE kosar ve catch'te basari yok. Belirsiz ya da gonderim sonrasi ATS sonucu
        // (isUncountedOutcomeFailure: txHash, userOpHash, opMayHaveRun, opSuccess) ile bekleme/kilit/desteklenmeyen zincir
        // kapilari takas denemesi hatasi degil: sayilmaz. TON kodlari SWAP_UNCOUNTED_FAILURES'ta; kilit cumlesi, zincir/akis
        // kapilari ve ATS ucret beklemesi isUncountedGateFailure'da.
        if (!isUncountedOutcomeFailure(error) && !SWAP_UNCOUNTED_FAILURES.has(error?.message) && !isUncountedGateFailure(error)) countAnalyticsFailure('swap')
        // OGRENME (spec 4.3.6): ucret tavani asimi hatanin KENDI atsFeeCeiling isaretiyle taninir (atsFeeCeilingOf toplamdir; kod yok) ve
        // LCX takasindaysa ogrenen tabana yazilir. Isaret nesnesi oldugu gibi gecer (callGasLimit'i yardimci okur). Yanit ogrenmeyi bekler
        // (en cok 500 ms okuma + 500 ms yazim); ogrenme hicbir durumda firlatmaz.
        const ceiling = atsFeeCeilingOf(error)
        if (ceiling && hasLcxQuote(message.message)) await learnLcxGasBreach(message.message, chainId, ceiling)
        // ATS: sonuc belirsiz ya da islem zincire gitmis ise kart 'error' YAZILMAZ (bkz. sendTxInternal / bridge).
        if (message.message?.atsSwap && isAtsChain(chainId)) {
          const outcome = atsSendOutcome(error)
          if (outcome.kind === 'unverified') {
            updateTxStatus(txId, 'processing', {
              chainId, amount, type: 'Swap', ats: true,
              ...(outcome.txHash ? { txHash: outcome.txHash } : {}),
              ...(outcome.userOpHash ? { userOpHash: outcome.userOpHash } : {}),
            })
            reject({ error: 'unverified', unverified: true })
            return
          }
        }
        updateTxStatus(txId, 'error', { ...txErrorFromException('SWAP_FAILED', error), chainId, amount, type: 'Swap' })
        // LCX reddi arayuze KODUYLA gider ({ error, code } + field / lcxCode); arayuz yeniden teklif ya da ret metni secer.
        reject(capRefusal ? lcxErrorBody(capRefusal) : error instanceof LcxExecError ? lcxErrorBody(error) : { error: error.message })
      }
    });
    processQueue();
  });

  promise.then(sendResponse).catch(sendResponse);
}

// LCX ISTEK TURETMESI -- teklif (lcxQuoteResponse) ve yurutme (prepareLcxSwap) AYNI fonksiyondan gecer. Ikisi ayri kopya
// olsaydi bir taraftaki degisiklik (orn. MAX kirpmasi) digerine yansimaz ve assertLcxQuoteMatches yurutmeyi sessizce
// reddederdi. Donus: { tokenIn, tokenOut, amountIn (ham ondalik dizge), inDecimals, outDecimals, slippageBps,
// balance: bigint | null }; katalog / emekli hisse (girdi YA DA cikti) ve genel takastan dislanan xStocks adresi (urun kapsami
// disindaki var olunan zincirler dahil) icin null -- hicbir okuma yapilmadan.
//   - Adresler LCX bicimi (toLcxToken); ondaliklar ZINCIRDEN (LCX'in ondaligina guvenilmez); ham tutar
//     parseUnits(clampToDecimals(amount, inDecimals), inDecimals).
//   - MAX artigi (A-4; buildSwapCalls ile ayni kural): ERC-20 girdide tutar zincirdeki ham bakiyeye YALNIZ kayan nokta
//     gurultusu kadar sinirlanir (clampFloatDust); gercek fazla degismez. Bakiye okunamazsa tutar DEGISMEZ, balance null.
//   - Native girdide bakiye de okunur (yurutmenin bakiye kapisi icin) ama tutar KIRPILMAZ: gaz payi ayri dusunulur.
// Firlatabilir (toLcxToken / ondalik / parseUnits); cagiran karar verir (teklif: yedek yol, yurutme: LCX_QUOTE_MISMATCH).
async function deriveLcxRequest({ swapManager, chainId, inTokenAddress, outTokenAddress, amount, slippage, owner }) {
  for (const address of [inTokenAddress, outTokenAddress]) {
    if (stockEntry(chainId, address) || isRetiredBstock(chainId, address) || isRetiredXstock(chainId, address)) return null
  }
  // GENEL TAKAS DISLAMASI (bugunku motorun assertNotXStock'u ile AYNI yardimcilar): xStocks adresi urun kapsami (`chains`) disinda
  // ama VAR OLDUGU zincirlerde (Optimism 10, Arbitrum 42161, BSC 56...) katalog satiri tasimaz, yani yukaridaki dal onu gormez.
  // Bugunku motor bu adresleri her var olunan zincirde reddeder; LCX dali onlari LCX'e goturseydi bu engel dusmus olurdu. null:
  // teklif bugunku yola gider (orada main'deki gibi reddedilir), yurutme LCX_QUOTE_MISMATCH.
  if (isGeneralSwapExcluded(chainId, inTokenAddress) || isGeneralSwapOutputExcluded(chainId, outTokenAddress)) return null
  const tokenIn = toLcxToken(inTokenAddress)
  const tokenOut = toLcxToken(outTokenAddress)
  const inDecimals = await swapManager.getTokenDecimals(inTokenAddress)
  const outDecimals = await swapManager.getTokenDecimals(outTokenAddress)
  let amountIn = ethers.parseUnits(clampToDecimals(amount, inDecimals), inDecimals)

  const nativeIn = tokenIn === LCX_NATIVE
  // Native isaretcisi motorun tanidigi bicime (ZeroAddress -> provider.getBalance) cevrilir; 0xEeee balanceOf'a gitmesin.
  const balance = await readLcxBalance(swapManager, nativeIn ? ethers.ZeroAddress : inTokenAddress, owner)
  if (!nativeIn && balance !== null) amountIn = clampFloatDust(amountIn, balance)

  return {
    tokenIn, tokenOut, amountIn: amountIn.toString(), inDecimals, outDecimals,
    slippageBps: slippageToBps(slippage), balance,
  }
}

// Hesabin ham bakiyesi (bigint) ya da okunamazsa null. `token`: motorun tanidigi bicim (native icin ethers.ZeroAddress).
async function readLcxBalance(swapManager, token, owner) {
  try {
    const read = await swapManager.getTokenBalance(token, owner)
    return typeof read === 'bigint' ? read : null
  } catch {
    return null
  }
}

// Mesaj LCX teklifi tasiyor mu? null / undefined disindaki HER deger tasiyor sayilir (bozuk bir teklif LCX dalina girer ve
// orada reddedilir; bugunku yola sessizce dusmez).
function hasLcxQuote(msg) {
  return msg?.lcxQuote !== undefined && msg?.lcxQuote !== null
}

// Takasin gonderim yolu: 'ats' (ATS paymaster), 'gasless' (token ile gaz, executeSponsored) ya da 'eoa' (duz hesap, sendLcxCalls).
// swap()'in UC dali bu yardimcidan okunur (iki ayri kosul kopyasi surunurdu); prepareLcxSwap makerSwap'in gazsiz yolda reddi icin ayni
// kurali kullanir. `msg` IC mesajdir (message.message): prepareLcxSwap kendi parametresini, swap() message.message'i verir; dis nesne
// verilirse sonuc hep 'eoa' olurdu. Oncelik: ATS, sonra gazsiz (gazsiz yalniz GASLESS_CHAINS aglarinda), geri kalani duz hesap.
function lcxSendPath(msg, chainId) {
  if (msg?.atsSwap && isAtsChain(chainId)) return 'ats'
  if (msg?.gasToken && isGaslessChain(chainId)) return 'gasless'
  return 'eoa'
}

// K25: executeAtsTransfer, LCX gonderim tanimlayicili batch'in beklenen gazi aglarin islem sinirini asarsa ucretten ONCE
// ATS_OP_ABOVE_TX_CAP ile durur (utils/atsPaymaster.js). Imzadan onceki ret ile ayni cumle: too_large_for_block. YALNIZ bu kodu eslar:
// ATS_PREVIEW_ON_SEND ve atsFeeCeiling isareti tasiyan ucret tavani hatasi genel hata yolunda kalir. LCX teklifi olmayan takas eslenmez.
// Gonderim SONRASI isareti tasiyan hata (txHash, userOpHash, opMayHaveRun, opSuccess: isUncountedOutcomeFailure'in ayni dort alani)
// kodu ne olursa olsun eslenmez (K47): `code` dizgesi sunucudan da gelebilir (GaslessError.code, atsPaymaster sendOneOp'un e.code
// kopyasi); op gonderilmis olabilecekken "hicbir sey gonderilmedi" retine donusturmek yanlis olurdu. Kapinin kendi hatasi hicbir sey
// istenmeden firlar: isaret tasimaz. Dort alan burada AYRI yazilir: o yardimci sayim catch'lerinin kaynak pinidir (cagri sayisi sabit).
// swap() govdesinde DEGIL burada durur: atsSendOutcome.test.js penceresi (opKind 'swap' ... basari yazimi) dar.
function lcxTxCapRefusal(msg, error) {
  if (!hasLcxQuote(msg) || error?.code !== ATS_OP_ABOVE_TX_CAP) return null
  if (error.txHash || error.userOpHash || error.opMayHaveRun || error.opSuccess !== undefined) return null
  return new LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'too_large_for_block' })
}

// Imzadan once retlerde (swap() yakalayicisi) kart silme yaniti en cok bu kadar bekletir (ogrenen tabanin ayna okuma / yazim sinirlariyla
// ayni, utils/lcx/gas.js).
const LCX_REFUSAL_DELETE_WAIT_MS = 500

// slippage_mismatch dongu kirici (utils/lcx/calls.js): yalniz SWAP'in build'ine bakar. ATS ucret teklifi (onizleme) build etmez: bu ornege
// ne yazar ne ondan etkilenir (prepareLcxSwap tek kapi; onizleme dali build'e hic gitmez).
const recentMismatch = createMismatchBreaker()

// Ogrenen gaz tabani (utils/lcx/gas.js createLcxLearnedFloor): ucret tavani asilinca bir sonraki ONIZLEMENIN alt siniri. Bu dosya yalniz
// tekil ornegi ve chrome.storage.session bagdastiricisini tutar; onizleme burada OKUR (prepareLcxSwap), ucret tavani asiminda swap()
// yakalayicisi burada YAZAR (learnLcxGasBreach). Bagdastirici chrome'u HER cagrida o anda cozer: chrome.storage.session yoksa ya da
// okunamazsa taban bellek-ici calisir ve firlatmaz (servis isciligi yeniden basladiginda ayna geri yuklenir).
const lcxGasLearned = createLcxLearnedFloor({
  storage: {
    get: (k) => chrome.storage.session.get(k),
    set: (o) => chrome.storage.session.set(o),
  },
})
// bigint | null; asla firlatmaz. Anahtar lcxLearnKey (zincir|tokenIn|tokenOut); sonuc lcxGasCap(zincir) ile sinirli.
const recallLcxLearned = (key, chainId) => lcxGasLearned.recall(key, chainId)

// Ucret tavani asimi (swap() yakalayicisi, atsFeeCeilingOf(error) dolu): ogrenen tabana yazar; bir sonraki ONIZLEME (prepareLcxSwap
// onizleme dali) bunu alt sinir olarak okur, yani ayni retle tekrar karsilasilmaz. Anahtar onizlemenin okuyucusuyla AYNI parcalardan
// kurulur: teklifin KENDI tokenIn / tokenOut alanlari (mesajin inTokenAddress'i DEGIL: native girdide '0x0' kanonik olmayan anahtar
// verir, remember null doner ve taban native girdide hic uygulanmazdi; K35.14). `ceiling` isaret NESNESIDIR: callGasLimit (ondalik
// dize, Number() yapilmaz) YALNIZ burada, try icinde okunur; T20 tagCeiling'i isareti okunamayan hatayi bilerek oldugu gibi gecirir
// (K38.4), cagri yerinde okunsaydi dis catch'te firlar, reject hic cagrilmaz ve acilir pencere yanitsiz kalirdi. remember null donerse
// (kanonik olmayan anahtar ya da gecersiz deger) ogrenilmemistir: ne yazilir ne gunluge gecer. Hicbir durumda firlatmaz: taban yan
// ozelliktir ve retin yerini alamaz. En kotu bekleme ayna okumasi 500 ms + yazimi 500 ms (createLcxLearnedFloor sinirlari).
async function learnLcxGasBreach(innerMessage, chainId, ceiling) {
  try {
    const key = lcxLearnKey(chainId, innerMessage.lcxQuote.tokenIn, innerMessage.lcxQuote.tokenOut)
    await lcxGasLearned.remember(key, ceiling.callGasLimit, chainId)
  } catch {
    /* ogrenme yan ozelliktir: yanit ve hata karti yolunu hicbir durumda bozmaz */
  }
}

// LCX YURUTMESI (Bolum 1, Gorev 7): mesajdaki `lcxQuote` icin imzalanacak cagri listesi. swap() ve atsSwapFeeQuote() AYNI
// fonksiyondan gecer: ucret teklifi gonderilecek op'un yer tutuculu karsiligiyla fiyatlanir (asagidaki IKI KIP). Arka planda
// teklif HAFIZASI YOKTUR (servis iscisi her an olebilir); baglayici olan mesajdaki teklif ile kullanicinin YAZDIGI takasin bire
// bir eslesmesidir.
//
// IKI KIP (L5, spec 4.4): `preview = false` GONDERIM (swap(): build + koruma, imzalanacak liste); `preview = true` ONIZLEME
// (atsSwapFeeQuote(): /lcx/build'e HIC gitmez, yer tutuculu takasla ucret fiyatlanir). 1-4 iki kipte AYNI sirada kosar; fark yalniz
// 5'tedir. Onizlemede build'e bagli retler (price_moved, QUOTE_EXPIRED, impact_too_high, too_large_for_block, transfer_tax,
// slippage_mismatch, calldata uyusmazligi) onizlemede gorunmez; gonderimde (SWAP) gorunur.
//
// KAPALI BASARISIZ ve YEDEKSIZ: her ret bir LcxExecError'dur (utils/lcx/calls.js) ve hicbiri bugunku takas motoruna dusmez
// (kullanici LCX fiyatini gordu). Sira:
//   1. Gizli Hesap imzacisi (isPrivateSigner, depo okunamazsa true) ya da LCX uygun degil (bayrak, ag, kayma): LCX_UNAVAILABLE.
//      /lcx/*'a ve zincire HICBIR istekten once.
//   2. Istek deriveLcxRequest ile teklifteki (lcxQuoteResponse) AYNI yoldan yeniden turetilir. Katalog / emekli hisse (girdi
//      YA DA cikti) ya da genel takastan dislanan xStocks adresi (isGeneralSwapExcluded / isGeneralSwapOutputExcluded):
//      LCX_QUOTE_MISMATCH -- swapQuote bu ciftler icin LCX teklifi uretmez. Turetme hatasi da LCX_QUOTE_MISMATCH.
//   3. BAKIYE KAPISI (executeSwap'in "Insufficient balance" kapisinin karsiligi, imzadan ve onaydan ONCE): bakiye okunamadiysa
//      LCX_UNAVAILABLE; ham bakiye < amountIn ise INSUFFICIENT_BALANCE (native girdide gaz HARIC, yalniz tutar). Olmasa MAX
//      artigi ya da tekliften sonra azalan bakiye, onayi imzalatip zincire yazdirir ve takas gaz tahmininde duserdi.
//      HISSE (Bolum 2, Gorev 6): `rwa` doludur (lcxStockExecRoute: lcxRwaRequest + teklif kaydi + alimda kapi, imzadan ONCE
//      cagiranda yapildi) ve deriveLcxRequest YERINE o kullanilir; zincirden yalniz bakiye okunur (ondaliklar satirdan / tablodan).
//      `rwa` ile teklifin kind'i birbirinin esi olmali: rwa teklifi yalniz bu yoldan, bu yol yalniz rwa teklifiyle yurur.
//   4. Teklif eslesmesi: uymazsa LCX_QUOTE_MISMATCH, suresi dolmussa LCX_REQUOTE -- build istenmeden.
//   5. GONDERIM (preview = false): Build (alici ve izin sahibi HESAP adresi: buildSwapCalls ile ayni) -> routerGuard dogrulamasi
//      (inspectLcxSwapTx, ayni `now`; { minAmountOut, fn, poolHops, fallbackHops }) -> swap.gas ipucu burada ayristirilir (parseLcxGasHint;
//      gecersizse null) -> lcxSendGas (yedek, maxTotal, tooLarge, tanimlayici) -> RET SIRASI (imzadan, ucretten ve cagri listesi
//      kurulmadan ONCE): makerSwap + gazsiz yol = maker_unsupported, sonra tavan kurali (tooLarge, HER fn) = too_large_for_block; ikisi
//      birden ise ilki -> ERC-20 girdide onay hedefi (Permit2 reddedilir) -> izin ZINCIRDEN okunur ve cagri listesi kurulur; swap
//      cagrisi gerekirse `lcxGas` tasir. Takas cagrisinin adresi SABIT router'dir (LCX_ROUTERS); build'in `to`su yalniz dogrulanir,
//      yansitilmaz. Donus { calls, minAmountOut, fn }. Yol lcxSendPath'ten okunur (message IC mesajdir).
//      ONIZLEME (preview = true): build, koruma ve ipucu YOK. ERC-20 girdide onay hedefi tekliften (`spender`) okunur: router degilse
//      LCX_TX_MISMATCH('approval') artik basista degil onizlemede durur. Takas cagrisi yer tutucudur ({ to: router, data: '0x',
//      value: native girdide tutar }) ve `lcxGas.standIn` tasir (lcxPreviewGas; teklifin routeHops / usdIn'i popup'tan gelir, yalniz
//      kullanicinin KENDI onizleme gazini boyutlar) + ogrenen taban varsa `learnedTotal`; onaylar gercektir (izin zincirden). Donus
//      { calls, minAmountOut: null, fn: null }.
async function prepareLcxSwap({ message, account, wallet, provider, swapManager, now, rwa = null, preview = false }) {
  const { chainId, inTokenAddress, outTokenAddress, amount, slippage, lcxQuote } = message
  const privateSigner = Boolean(await isPrivateSigner(account))
  if (privateSigner) throw new LcxExecError('LCX_UNAVAILABLE')
  if (!lcxEligible({ enabled: LCX_ENABLED, privateSigner, chainId, slippageBps: slippageToBps(slippage) })) {
    throw new LcxExecError('LCX_UNAVAILABLE')
  }

  if ((lcxQuote?.kind === 'rwa') !== (rwa !== null)) throw new LcxExecError('LCX_QUOTE_MISMATCH', { field: 'kind' })

  let req
  if (rwa) {
    // MAX'ta kirpma / yuvarlama artigi yok (lcxRwaRequest tutari ham birime tam cevirir; teklif AYNI tutarla alindi). LCX_NATIVE
    // sifir adrestir: motorun native isaretcisi (provider.getBalance).
    req = { ...rwa, balance: await readLcxBalance(swapManager, rwa.tokenIn, wallet.address) }
  } else {
    try {
      req = await deriveLcxRequest({ swapManager, chainId, inTokenAddress, outTokenAddress, amount, slippage, owner: wallet.address })
    } catch {
      throw new LcxExecError('LCX_QUOTE_MISMATCH', { field: 'request' })
    }
    if (!req) throw new LcxExecError('LCX_QUOTE_MISMATCH', { field: 'stock' })
  }
  const { tokenIn, tokenOut, amountIn, slippageBps, balance } = req

  if (balance === null) throw new LcxExecError('LCX_UNAVAILABLE')
  if (balance < BigInt(amountIn)) throw new LcxExecError('INSUFFICIENT_BALANCE')

  // LCX_REQUOTE (teklifin suresi doldu ya da sunucu build'de fiyat kaydi / sure doldu dedi): ekranin yeniden teklifi ayni
  // (bayat) teklifi 18 sn'lik istemci onbelleginden almasin, bu istegin onbellek girdisi silinir. Anahtar teklifi ureten
  // istekle AYNIDIR (deriveLcxRequest ciktisi + teklifin kind'i); baska retlerde onbellege dokunulmaz.
  const evictQuote = () => evictLcxQuote({ kind: lcxQuote.kind, chainId, tokenIn, tokenOut, amountIn, slippageBps })
  try {
    assertLcxQuoteMatches(lcxQuote, { chainId, tokenIn, tokenOut, amountIn, slippageBps }, now)
  } catch (err) {
    if (err instanceof LcxExecError && err.code === 'LCX_REQUOTE') evictQuote()
    throw err
  }

  try {
    if (preview) {
      // ONIZLEME (L5): /lcx/build, calldata korumasi ve ipucu ayristirmasi YOK; tavan kurallari da yok (build'e bagli retler SWAP'ta).
      const nativeIn = tokenIn === LCX_NATIVE
      // Native girdide onay yoktur. ERC-20'de hedef tekliften okunur (build: null): router disi / Permit2 -> LCX_TX_MISMATCH('approval').
      const target = nativeIn ? null : approvalTargetFor({ chainId, build: null, quote: { spender: lcxQuote.spender } })
      // Anahtar teklif alanlariyla (assertLcxQuoteMatches yukarida dogruladi). recallLcxLearned bigint | null doner ve firlatmaz.
      const learned = await recallLcxLearned(lcxLearnKey(chainId, lcxQuote.tokenIn, lcxQuote.tokenOut), chainId)
      const lcxGas = {
        standIn: lcxPreviewGas({ chainId, tokenIn, hops: lcxQuote.routeHops, usdIn: lcxQuote.usdIn }),
        ...(learned ? { learnedTotal: learned } : {}),
      }
      // Yer tutucu takas: kodlayicilar yalniz to/value/data okur; `data: '0x'` simule EDILMEZ (estimateBatchCallGas standIn'i kullanir).
      const calls = await buildLcxCalls({
        provider, owner: wallet.address, tokenIn, amountIn: BigInt(amountIn), target,
        tx: { to: LCX_ROUTERS[chainId], data: '0x', value: nativeIn ? amountIn : '0' },
        lcxGas,
      })
      return { calls, minAmountOut: null, fn: null }
    }
    // Kayma teklifinkidir (LCX'in uyguladigi; /v1/build teklifinkini ister): her turde kullanicininkinden buyuk olamaz ve
    // alt sinir kullanicinin kaymasina bagli (yukarida assertLcxQuoteMatches dogruladi).
    const build = await fetchLcxBuild({
      kind: lcxQuote.kind, quoteId: lcxQuote.quoteId, recipient: wallet.address, slippageBps: lcxQuote.slippageBps,
    })
    const { minAmountOut, fn, poolHops, fallbackHops } = inspectLcxSwapTx({
      chainId,
      tx: build.tx,
      expect: { tokenIn, tokenOut, amountIn: BigInt(amountIn), minOut: BigInt(lcxQuote.minOut), recipient: wallet.address },
      now,
    })
    // Gaz ipucu (swap.gas) fetchLcxBuild'te degil BURADA ayristirilir (client.js tx'i oldugu gibi dondurur); gecersiz ipucu null (atilir,
    // build basarili). Sayilar ve esikler YALNIZ lcxSendGas'tan gelir; chainId tam sayidir (assertLcxQuoteMatches dogruladi, build'den once).
    const hint = parseLcxGasHint(build.tx.gas)
    const { tooLarge, lcxGas } = lcxSendGas({ fn, poolHops, fallbackHops, hint, chainId })
    // RET SIRASI (ikisi de approvalTargetFor'dan ve herhangi bir cagri listesi kurulmadan, yani buildLcxCalls'tan ONCE; ucret ve imza yok):
    // (a) makerSwap gazsiz yolda desteklenmez (bundler butceyi genisletmek icin kol vermez); (b) tavan kurali HER fn icin: gonderim yedegi
    // lcxMaxTotalGas'i asan rota tek islem olarak calismaz. Ikisi birden ise (a) kazanir.
    if (fn === 'makerSwap' && lcxSendPath(message, chainId) === 'gasless') throw new LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'maker_unsupported' })
    if (tooLarge) throw new LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'too_large_for_block' })
    // Native girdide onay yoktur; onay hedefi yalniz ERC-20 girdide sorulur.
    const target = tokenIn === LCX_NATIVE ? null : approvalTargetFor({ chainId, build, quote: { spender: lcxQuote.spender } })
    // `gas` kodlayiciya hic ulasmaz: tx yalniz { to, data, value }.
    const calls = await buildLcxCalls({
      provider, owner: wallet.address, tokenIn, amountIn: BigInt(amountIn), target,
      tx: { to: LCX_ROUTERS[chainId], data: build.tx.data, value: build.tx.value },
      lcxGas,
    })
    return { calls, minAmountOut, fn }
  } catch (err) {
    // LCX kaynakli her hata koduna cevrilir; digerleri (orn. izin okunamadi) oldugu gibi: ikisinde de imza yok.
    let mapped = toLcxExecError(err)
    if (mapped?.code === 'LCX_REQUOTE') {
      // Her iki dalda da: build edilemeyen teklif 18 sn'lik onbellekten yeniden sunulmasin.
      evictQuote()
      // Dongu kirici: AYNI takas icin 60 sn icinde IKINCI slippage_mismatch sonsuz "fiyat degisti" dongusu olmasin. Yalniz LCX'in
      // slippage_mismatch reddi sayilir (price_moved, QUOTE_EXPIRED vb. asla); kapi && ile: baska retlerde sayaca dokunulmaz.
      if (err instanceof LcxRefusalError && err.code === 'slippage_mismatch'
        && recentMismatch.repeated(mismatchKey({ chainId, tokenIn, tokenOut, amountIn }), now)) {
        mapped = new LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'slippage_mismatch' })
      }
    }
    throw mapped ?? err
  }
}

// LCX normal (EOA) yolu: onay cagrilari SIRAYLA gonderilir ve her birinin makbuzu beklenir (zincirde dusen onayda takas
// GONDERILMEZ); takas en son gider. Donus executeSwap'inki gibi { hash, waitPromise }: swap() bugunku updateTxStatus akisini
// aynen kullanir. waitPromise'in sozlesmesi resolveWaitFailure ile ayni: revert / fiyatla yer degistirme makbuzla doner
// (status 0 -> ONCHAIN_FAILED), iptal firlatir, belirsiz sonuc `unresolved` ile firlatir (kart hash'li 'processing' kalir).
//
// GAZ (spec 4.3.4, duz hesap): cagrilar plainCalls ile duz { to, value, data }'ya cevrilir, `lcxGas` ethers'a HIC ulasmaz. Takas cagrisi
// `lcxGas` tasiyorsa ve ipucu (hint) ya da maker bayragi varsa, onay makbuzlarindan SONRA swap'tan hemen once
// `local = await wallet.estimateGas(duzCagri)` cagrilir; ipucu ya da maker, basarisiz bir tahminin yerine GECMEZ:
//   (a) local pozitif bigint: istek YENI nesnedir ({ ...duzCagri, gasLimit: lcxEoaGasLimit(...) }); tahmine verilen nesne degistirilmez.
//   (b) tahmin CALL_EXCEPTION (revert) ile biter: takas imzalanmaz ve gonderilmez; sonuc BU cagrida bir islemin gonderilip
//       gonderilmedigine baglidir (K37): (b1) hicbir sey gonderilmedi (calls.length === 1: native girdi ya da izin yetti) ->
//       LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'route_not_executable' }) (ekranlar "hicbir sey gonderilmedi" der: DOGRU);
//       (b2) en az bir onay islemi gonderildi (calls.length > 1; onay dongusu ilk basarisiz onayda firlattigindan tahmine gelindiginde
//       listedeki butun onaylar gonderilmis ve makbuzlari alinmistir) -> AYNI hata nesnesi sarilmadan firlar (lcxCode YOK): hata
//       gonderim sonrasidir, ret DEGIL; kart `error` kalir ve hata sayilir ("hicbir sey gonderilmedi" demek yanlis olurdu).
//   (c) baska hata (RPC kopmasi, zaman asimi) ya da gecersiz sonuc: `gasLimit` HIC eklenmez, ethers kendi tahminini yapar.
// Ipucu ve maker yoksa tahmin cagrilmaz ve istek { to, value, data } aynen gider (revert'te ethers'in kendi tahmini ham hatayi firlatir).
async function sendLcxCalls(wallet, calls) {
  const swapCall = calls[calls.length - 1]
  const lcxGas = swapCall.lcxGas
  const [flatSwap] = plainCalls([swapCall])
  for (const call of plainCalls(calls.slice(0, -1))) {
    const approveTx = await wallet.sendTransaction(call)
    let receipt
    try {
      receipt = await approveTx.wait()
    } catch (e) {
      // ethers v6 revert'te makbuzla FIRLATIR; fiyatla yer degistirme de makbuz tasir. Iptal / belirsiz: oldugu gibi
      // firlatir (takas gonderilmez; kart ham sebeple 'error').
      const c = classifyWaitError(e)
      if (c.kind !== 'reverted' && c.kind !== 'replaced') throw e
      receipt = c.receipt
    }
    // Onay zincirde dustu: ucret yandi, takas GONDERILMEZ. Mevcut ONCHAIN_FAILED kodu tam bunu soyler.
    if (receipt?.status === 0) throw new LcxExecError('ONCHAIN_FAILED')
    if (!receipt || receipt.status !== 1) throw new Error('Token harcama izni (Approve) başarısız oldu veya reddedildi.')
  }
  let request = flatSwap
  if (lcxGas && (lcxGas.hint !== undefined || lcxGas.maker === true)) {
    let local
    try {
      local = await wallet.estimateGas(flatSwap)
    } catch (e) {
      // `?.`: nesne olmayan ret (null / undefined) kural (c)'ye duser, TypeError firlatip takasi sessizce durdurmaz.
      if (e?.code === 'CALL_EXCEPTION') {
        if (calls.length > 1) throw e
        throw new LcxExecError('LCX_UNAVAILABLE', { lcxCode: 'route_not_executable' })
      }
    }
    if (typeof local === 'bigint' && local > 0n) {
      request = {
        ...flatSwap,
        gasLimit: lcxEoaGasLimit({ local, hint: lcxGas.hint ?? null, maker: lcxGas.maker === true, fallback: lcxGas.fallback, maxTotal: lcxGas.maxTotal }),
      }
    }
  }
  const swapTx = await wallet.sendTransaction(request)
  const waitPromise = swapTx.wait().catch((e) => {
    const c = classifyWaitError(e)
    if (c.kind === 'reverted' || c.kind === 'replaced') return c.receipt
    if (c.kind === 'cancelled') throw e
    const unresolved = new Error(e?.message || 'unresolved')
    unresolved.unresolved = true
    unresolved.cause = e
    throw unresolved
  })
  return { hash: swapTx.hash, waitPromise }
}

// Genel takas teklif yolunun TEK butcesi: liste + teklif (+ yeniden teklifler) bu surede biter; kendi router'imiza dusus bugunku en kotu 8 sn'den gec baslamaz.
const QUOTE_PATH_BUDGET_MS = 8000

// LCX (Liberty DEX) teklifi (Bolum 1): SWAP_QUOTE'un yeni yolu. Yanit nesnesi dondurur ya da `null` (= bugunku
// getExpectedOutput yoluna dus). KAPALI BASARISIZ: belirsiz her durum null'dir; kullaniciya yalniz LCX'in BILINCLI
// reddi gider.
//   - Gizli Hesap imzacisi (privateSigner) iken ne fetchLcxStablecoins ne fetchLcxQuote cagrilir: lcxEligible tek
//     koruyucudur ve `privateSigner` GERCEK bir boolean olmalidir (cagiran Boolean(...) ile verir).
//   - LcxUnavailableError (her sebep, bad_quote dahil): null. LcxRefusalError: LCX_REFUSED, YEDEGE DUSULMEZ; tek istisna
//     genel takasta (kind 'swap') no_route (rota yoksa bugunku yol denenir; stable'da rota yoklugu bir redtir).
//   - Beklenmeyen her hata: null ve yalniz hata ADI yazilir (adres / tutar gunluge girmez). Ulasilamazlikta yalniz sebep
//     ve (varsa) uyusmayan alanin adi yazilir; ikisi de sabit etiketlerdir.
//   - SOGUK YOL BUTCESI (QUOTE_PATH_BUDGET_MS, 8 sn): stablecoin listesi + teklif (+ oturtma yeniden teklifleri) tek butcede biter; saat sifir
//     tutarli erken donusten HEMEN sonra, liste cagrisindan once baslar (deriveLcxRequest'in RPC okumalari sayilmaz). Liste kalan sureyle
//     (en cok LCX_TIMEOUT_MS.list), teklif kalan sureyle ve en az 1000 ms ile istenir; 1000 ms tabani yeniden teklif esiginin (2000 ms)
//     altindadir: gereken yeniden teklif settle_timeout verir (kapali basarisiz, bilerek) ve yedege dusus bugunku 8 sn'den gec baslamaz.
//   - not_a_stablecoin reddi: stablecoin listesi bayat olabilir; onbellegi silinir (evictLcxStablecoins) ve sonraki liste yeniden istenir.
//     Ret YINE LCX_REFUSED olarak gosterilir ve etrafindan dolasilmaz (kendi router'imiza dusulmez).
//   - Katalog hissesi (bStocks + xStocks; girdi YA DA cikti) LCX'e HIC gitmez (spec 5): bugunku yol (Pancake motoru / Hisseler
//     sekmesi) kalir. Sunucunun use_rwa korumasi tum RWA kayitlarina bakar ve BSC bir LCX agidir; bu dal olmasa hisse
//     teklifi LCX_REFUSED ile bitip yedege dusmezdi. lcxEligible'dan hemen sonra, hicbir istekten once. EMEKLI hisse
//     adresleri (isRetiredBstock / isRetiredXstock) katalog degildir ama ayni sebeple ayni muameleyi gorur: eldeki artik
//     pozisyonu satmak isteyen kullanici use_rwa reddiyle yedeksiz kalmasin. Urun kapsami (`chains`) disindaki var olunan
//     zincirlerde (10, 42161, 56) xStocks adresi katalog satiri tasimaz; bugunku motorun dislamasi (assertNotXStock) ayni
//     yardimcilarla burada da uygulanir ve teklif bugunku yola (orada reddedilir) gider.
// Ham tutar kullanicinin yazdigi insan-okur tutardan OLCULEN ondaliklarla cevrilir; LCX'in ondaligina guvenilmez.
// Ham tutar ve adresler deriveLcxRequest'ten gelir (yurutmeyle AYNI turetme, MAX artigi dahil); `owner` imzaci adresidir.
async function lcxQuoteResponse({ swapManager, chainId, inTokenAddress, outTokenAddress, amount, slippage, privateSigner, owner }) {
  if (!lcxEligible({ enabled: LCX_ENABLED, privateSigner, chainId, slippageBps: slippageToBps(slippage) })) return null

  let kind
  try {
    const req = await deriveLcxRequest({ swapManager, chainId, inTokenAddress, outTokenAddress, amount, slippage, owner })
    // Katalog / emekli hisse: bugunku yol (yukaridaki not); hicbir okuma ya da istek yapilmadi.
    if (!req) return null
    const { tokenIn, tokenOut, amountIn, inDecimals, outDecimals, slippageBps } = req
    // Sifir tutari LCX reddeder; bugunku yol bu girdiyi zaten kendi bilir.
    if (BigInt(amountIn) === 0n) return null

    // Butce saati burada baslar (sifir tutari erken donusten sonra, liste cagrisindan once); Date.now kuresel kalir (testler izler).
    const pathStart = Date.now()
    // Taraflardan biri native ise lcxKindFor her durumda 'swap' dondurur: stablecoin listesi istenmez.
    const bothTokens = !isNativeAsset(tokenIn) && !isNativeAsset(tokenOut)
    const stablecoins = bothTokens
      ? await fetchLcxStablecoins({ timeoutMs: Math.min(LCX_TIMEOUT_MS.list, QUOTE_PATH_BUDGET_MS - (Date.now() - pathStart)) })
      : new Map()
    kind = lcxKindFor({ chainId, tokenIn, tokenOut, stablecoins })
    const data = await fetchLcxQuote(
      { kind, chainId, tokenIn, tokenOut, amountIn, slippageBps },
      { budgetMs: Math.max(QUOTE_PATH_BUDGET_MS - (Date.now() - pathStart), 1000) },
    )
    return {
      success: true,
      // slippageBps = LCX'e GONDERILEN (kullanicinin) kayma: alt sinir ona baglanir ve LCX'in uyguladigi onu asamaz (C1, I1).
      data: lcxSwapData(data, {
        kind, chainId, tokenIn, tokenOut, amountIn, inDecimals, outDecimals,
        slippagePercent: slippage, slippageBps, nativeSymbol: getNativeSymbol(chainId),
      }),
    }
  } catch (err) {
    if (err instanceof LcxRefusalError) {
      if (kind === 'swap' && err.code === 'no_route') return null
      if (err.code === 'not_a_stablecoin') evictLcxStablecoins()
      return { error: err.message, code: 'LCX_REFUSED', lcxCode: err.code, lcxDetails: err.details }
    }
    if (err instanceof LcxUnavailableError) console.warn('lcx quote fallback', err.reason, err.field ?? '')
    else console.warn('lcx quote fallback', err?.name)
    return null
  }
}

// ---- LCX HISSELERI (RWA; Bolum 2, Gorev 5) ----------------------------------------------------------------------------------
// Hisse teklifi (SWAP_QUOTE `lcxKind: 'rwa'`) KAPALI BASARISIZDIR ve YEDEKSIZDIR: LCX'in reddi LCX_REFUSED, ulasilamazlik (ve her
// beklenmeyen hata) LCX_UNAVAILABLE ile biter; HICBIRI bugunku takas motoruna (getExpectedOutput) dusmez. Genel takasta (lcxKind yok)
// LCX hissesi LCX_REFUSED(use_rwa) ile reddedilir: hisse yalniz bu yoldan, sunucunun referans korumasiyla islem gorur.

// Acilis tazelemesi en cok bu kadar bayat depoyu kabul eder (Global Constraints: arka plan 3 600 000 ms; sekme 60 000 ms).
const LCX_STOCK_ROWS_STARTUP_MAX_AGE_MS = 3_600_000

// Dinamik satirlari depodan yukler: bellekte hic yoksa (servis isci yeni kalkti) YA DA depodaki kayit bellektekinden DAHA YENIyse
// (popup depoyu 60 sn'de bir tazeler; yeni listelenen hisse yoksa LCX_QUOTE_MISMATCH(stock) verirdi). Karsilastirma stockRows.js'tedir:
// eski kayit daha yeni bellek satirlarini ezmez. YALNIZ DEPO OKUR (her cagrida ucuz bir okuma): ag istegi yok, bu yuzden gizli modda da
// serbesttir (kimlik amacli okuma: dislama ve kapi eski listeyle de calisir). Bayrak kapaliyken hicbir sey yapmaz (dinamik satir yok).
// Satir yoksa / depo okunamazsa katman bos kalir: hisse istegi LCX_QUOTE_MISMATCH(stock) ile durur, kimse hisse sanilmaz.
async function ensureLcxStockRows() {
  if (!LCX_ENABLED) return
  try {
    await hydrateLcxStockRows()
  } catch (err) {
    console.warn('lcx stock rows hydrate', err?.name)
  }
}

// Acilis (onStartup / onInstalled): once depodan yukle (tazeleme gecici arizada eldeki satirlari korusun), sonra -- YALNIZ gizli mod
// degilse -- tazele. activeIsPrivate depo okunamazsa gizli sayar: ag istegi atilmaz (privateRequestCoverage '/lcx/stocks').
async function lcxStockRowsStartup() {
  if (!LCX_ENABLED) return
  try {
    await ensureLcxStockRows()
    if (await activeIsPrivate()) return
    await refreshLcxStockRows({ maxAgeMs: LCX_STOCK_ROWS_STARTUP_MAX_AGE_MS })
  } catch (err) {
    console.warn('lcx stock rows startup', err?.name)
  }
}

const lcxRefusedBody = (err) => ({ error: err.message, code: 'LCX_REFUSED', lcxCode: err.code, lcxDetails: err.details })
const lcxUnavailableBody = () => lcxErrorBody(new LcxExecError('LCX_UNAVAILABLE'))

// KAYMA SINIRI IPUCU (YALNIZ hisse yolu: rwaQuoteResponse ve lcxStockExecRoute). LCX en fazla %20 (select.js: 2000 bps) kayma kabul eder; Takas
// ekranindaki kayma ayari (en fazla %50) bunu asarsa lcxEligible reddeder ve hisse yolu "hizmet kullanilamiyor" derdi: yanlis, hizmet acik, sorun
// kullanicinin ayari. lcxEligible reddettiginde cagrilir ve yanit govdesini secer: DIGER kosullar (bayrak, imzaci, ag) kayma %20'deymis gibi saglaniyorsa
// (lcxEligible ikinci kez, tavan kaymasiyla) VE kayma gercekten %20'nin ustundeyse LCX_SLIPPAGE_LIMIT; baska her durum LCX_UNAVAILABLE: bayrak kapali,
// Gizli Hesap (lcxEligible kayma ne olursa olsun reddeder: Gizli Hesap'tan LCX'e dair hicbir ipucu cikmaz), LCX agi degil, kayma 0 / negatif / sayi degil.
// Genel takas yolu (lcxQuoteResponse, prepareLcxSwap'in genel dali) bunu KULLANMAZ: orada kayma > %20 iken bugunku yonlendiriciye sessizce dusmek dogru.
// Hicbir LCX istegi ve kapi sorusu yapmaz; saf karar.
const LCX_MAX_SLIPPAGE_PERCENT = 20
function lcxStockIneligibleBody({ privateSigner, chainId, slippage }) {
  const pct = typeof slippage === 'number' || typeof slippage === 'string' ? Number(slippage) : NaN
  if (
    Number.isFinite(pct) && pct > LCX_MAX_SLIPPAGE_PERCENT &&
    lcxEligible({ enabled: LCX_ENABLED, privateSigner, chainId, slippageBps: slippageToBps(LCX_MAX_SLIPPAGE_PERCENT) })
  ) {
    return lcxErrorBody(new LcxExecError('LCX_SLIPPAGE_LIMIT'))
  }
  return lcxUnavailableBody()
}

// lcxErrorBody yalniz LCX_TX_MISMATCH'e `field` yazar; hisse isteginde uyusmayan alan (stock | side | payToken | amount | slippage) da gider.
const lcxMismatchBody = (err) => ({ ...lcxErrorBody(err), field: err.field })

// HISSE ISTEGI TURETMESI: girdi dogrulamasinin TEK YERI (teklif: rwaQuoteResponse; yurutme ve ATS ucret teklifi: Gorev 6 AYNI
// fonksiyonu cagirir). Zincirden OKUMAZ: hissenin ondaligi katalog satirindan, odeme tokeninin ondaligi LCX_PAY_TOKENS'tan gelir;
// satirlar bellekte olmali (cagiran once ensureLcxStockRows ile yukler).
//   girdi  { chainId, inTokenAddress, outTokenAddress, amount, slippage, side? } -- SWAP_QUOTE / SWAP / ATS_SWAP_FEE_QUOTE
//          mesaj yuklerinin ortak alanlari; `side` OPSIYONEL.
//   kurallar (R1): TAM OLARAK bir taraf LCX hissesi (isLcxStock) ve diger taraf odeme tokeni (lcxPayToken); yon KONUMDAN turetilir
//          (cikti hisse -> 'buy', girdi hisse -> 'sell'); mesajda `side` VARSA turetilene ESIT olmali, yoksa turetilen kullanilir.
//          Tutar parseUnits(clampToDecimals(...)) ile ham birime cevrilir (deriveLcxRequest ile AYNI yontem: MAX'ta kirpma / yuvarlama
//          artigi yok); sifir ya da gecersiz tutar reddedilir. Kayma LCX araliginda (1..2000 bps) olmali.
//   donus  { side, stock (katalog satiri), stockAddress (LCX bicimi), pay (odeme tokeni satiri), tokenIn, tokenOut (LCX bicimi),
//          amountIn (ham ondalik dizge), inDecimals, outDecimals, slippageBps }
//   hata   LcxExecError('LCX_QUOTE_MISMATCH', { field: 'stock' | 'side' | 'payToken' | 'amount' | 'slippage' }); baska hata firlatmaz.
// LCX'e giden adresler mesajdaki yazimdan DEGIL satirdan / tablodan alinir: bozuk checksum'lu bir mesaj adresi sunucuya gitmez.
function lcxRwaRequest({ chainId, inTokenAddress, outTokenAddress, amount, slippage, side }) {
  const mismatch = (field) => new LcxExecError('LCX_QUOTE_MISMATCH', { field })
  const inStock = isLcxStock(chainId, inTokenAddress)
  const outStock = isLcxStock(chainId, outTokenAddress)
  if (inStock === outStock) throw mismatch('stock') // ikisi de hisse ya da hicbiri
  const derivedSide = outStock ? 'buy' : 'sell'
  if (side !== undefined && side !== derivedSide) throw mismatch('side')

  const pay = lcxPayToken(chainId, outStock ? inTokenAddress : outTokenAddress)
  if (!pay) throw mismatch('payToken')
  const stock = stockEntry(chainId, outStock ? outTokenAddress : inTokenAddress)
  const stockAddress = ethers.getAddress(stock.address)
  const payAddress = pay.native ? LCX_NATIVE : pay.address

  const tokenIn = outStock ? payAddress : stockAddress
  const tokenOut = outStock ? stockAddress : payAddress
  const inDecimals = outStock ? pay.decimals : stock.decimals
  const outDecimals = outStock ? stock.decimals : pay.decimals

  let raw
  try {
    raw = ethers.parseUnits(clampToDecimals(amount, inDecimals), inDecimals)
  } catch {
    throw mismatch('amount')
  }
  if (raw <= 0n) throw mismatch('amount')

  const slippageBps = slippageToBps(slippage)
  if (slippageBps === null) throw mismatch('slippage')

  return { side: derivedSide, stock, stockAddress, pay, tokenIn, tokenOut, amountIn: raw.toString(), inDecimals, outDecimals, slippageBps }
}

// RWA TEKLIFI. Sira: bayrak -> imzaci (Gizli Hesap: LCX'e HICBIR istek yok) -> kayma (LCX araligi disindaysa LCX_UNAVAILABLE; kullanicinin kaymasi
// %20'nin ustundeyse LCX_SLIPPAGE_LIMIT, lcxStockIneligibleBody) -> istek dogrulamasi (lcxRwaRequest) -> ALIMDA ilk alim
// kapisi (evaluateIssuer; ihracci katalog satirindan, LCX'e hicbir sey gitmeden) -> LCX teklifi -> teklifin ihraccisi katalog satirinin
// ihraccisiyla ESLESMELI (esit degilse LCX_REFUSED issuer_mismatch: ayni adres baska ihracciyla etiketlenmis) -> REFERANSSIZ HISSE KURALI
// (unrefGuard.js admitUnrefQuote: imza kurali, guard blogu, tavan; ret LCX_UNAVAILABLE / LCX_UNREF_CAP, kayit yok) -> quoteId kaydi.
// REFERANSSIZ SATIR (`stock.referenced === false`) teklifi v2 isaretiyle ister (`{ v2: true }`); referansli satir TEK argumanli cagirir (bugunku yol).
// BAYAT KATALOG (final inceleme cli-catalog-engine-1): depodaki satir hala referansli derken LCX referansi dusurmus olabilir; isaretsiz SATIS
// (alinan token stable, native degil) LcxRefusalError no_reference_price ile reddedilirse ayni parametrelerle `{ v2: true }` TAM BIR KEZ istenir
// ve ikinci cevap ilk cevapmis gibi islenir (asagidaki ihracci, guard ve kayit adimlari aynen). Ikinci cevabin reddi / ulasilamazligi bugunku
// gibi doner. ALIM asla yeniden denenmez; v2 ile istenmis teklif de (dongu yok). Ayni redde Hisseler sekmesinin liste tazelemesi
// (refreshLcxStockRows, 60 sn kurali) BEKLENMEDEN baslar ve hatasi yutulur: depodaki bayrak iyilesir. Gizli modda (activeIsPrivate) tazeleme yok.
// Karar satira DEGIL cevabin kendisine bakar (imza kurali): referanssiz cevap gelen referansli satir da LCX_UNAVAILABLE'dir. `lcxSwapData` SAF
// kalir (guard blogunu tasimaz); blok HAM `data`dan okunur ve pencereye yalniz `data.unref` gosterimi gider, karar ve kayit arka plandadir.
// SATIS kapidan gecmez (acik kalir: eldeki hisse satilabilmeli). Donus daima bir yanit nesnesidir (null yok: yedek yol yok).
// `askIssuerGate(issuer)` kapiyi ihracci kimligiyle sorar (getStockGate().evaluateIssuer): getStockGate() cagrisi kaynak kilidi geregi
// YALNIZ edinme isleyicilerinin govdesinde yazilabilir (stockGateInvariants 5), bu yuzden sorucu isleyiciden ENJEKTE edilir.
async function rwaQuoteResponse(msg, askIssuerGate) {
  const { chainId, slippage } = msg
  if (!LCX_ENABLED) return lcxUnavailableBody()
  try {
    const account = await resolveAccount(msg)
    const privateSigner = Boolean(await isPrivateSigner(account))
    if (!lcxEligible({ enabled: LCX_ENABLED, privateSigner, chainId, slippageBps: slippageToBps(slippage) })) {
      return lcxStockIneligibleBody({ privateSigner, chainId, slippage })
    }

    let req
    try {
      req = lcxRwaRequest(msg)
    } catch (err) {
      if (err instanceof LcxExecError) return lcxMismatchBody(err)
      throw err
    }
    const { side, stock, stockAddress, pay, tokenIn, tokenOut, amountIn, inDecimals, outDecimals, slippageBps } = req

    if (side === 'buy') {
      const g = await gateVerdict(() => askIssuerGate(stock.issuer))
      if (!g.ok) return { error: stockGateError(g.reason) }
    }

    const quoteParams = { kind: 'rwa', chainId, tokenIn, tokenOut, amountIn, slippageBps }
    let data
    if (stock.referenced === false) {
      data = await fetchLcxQuote(quoteParams, { v2: true })
    } else {
      try {
        data = await fetchLcxQuote(quoteParams)
      } catch (err) {
        // Bayat katalog (yukaridaki not): yalniz stable'a SATIS ve yalniz no_reference_price; baska her durum bugunku gibi.
        const staleFlag = side === 'sell' && !pay.native && err instanceof LcxRefusalError && err.code === 'no_reference_price'
        if (!staleFlag) throw err
        // Tazeleme beklenmez; yas siniri Hisseler sekmesininkiyle ayni ortak sabit (stockRows.js LCX_STOCK_REFRESH_MAX_AGE_MS = 60 000 ms).
        activeIsPrivate()
          .then((priv) => (priv ? null : refreshLcxStockRows({ maxAgeMs: LCX_STOCK_REFRESH_MAX_AGE_MS })))
          .catch(() => {})
        data = await fetchLcxQuote(quoteParams, { v2: true })
      }
    }
    const swapData = lcxSwapData(data, {
      kind: 'rwa', chainId, tokenIn, tokenOut, amountIn, inDecimals, outDecimals,
      slippagePercent: slippage, slippageBps, nativeSymbol: getNativeSymbol(chainId),
    })
    // Ihracci kontrolu guard kararindan ONCE: ayni adres baska ihracciyla etiketlenmisse kayit ve gosterim hic kurulmaz.
    if (swapData.lcxQuote.rwa.issuer !== stock.issuer) return lcxRefusedBody(new LcxRefusalError('issuer_mismatch'))

    // `req.pay` guvenilir odeme tablosundan (lcxPayToken) gelir: alimda GIRDI stable'i, satista CIKTI stable'i (satis tavani onun ondaligiyla).
    const unref = admitUnrefQuote({ data, side, pay, amountIn, lcxQuote: swapData.lcxQuote })
    if (unref?.ok === false) {
      console.warn('lcx rwa quote unref refused', unref.code)
      return lcxErrorBody(new LcxExecError(unref.code))
    }

    rememberRwaQuote(swapData.lcxQuote.quoteId, { issuer: stock.issuer, chainId, stock: stockAddress, side, ...(unref ? { unref: unref.record } : {}) })
    return { success: true, data: unref ? { ...swapData, unref: unref.display } : swapData }
  } catch (err) {
    if (err instanceof LcxRefusalError) return lcxRefusedBody(err)
    if (err instanceof LcxUnavailableError) console.warn('lcx rwa quote unavailable', err.reason, err.field ?? '')
    else console.warn('lcx rwa quote unavailable', err?.name)
    return lcxUnavailableBody()
  }
}

// SWAP_QUOTE'un hisse dali: yanit nesnesi dondurur ya da null (bu mesaj hisse teklifi degil: akis bugunku gibi surer).
//   lcxKind 'rwa'        -> rwaQuoteResponse
//   lcxKind yok + taraflardan biri LCX hissesi -> LCX_REFUSED(use_rwa): LCX hissesi genel takas motoruna ve genel LCX teklifine
//   (kind swap) HIC gitmez; ne LCX'e ne bugunku yola istek atilir. Satir katmani yalniz bayrak aciksa dolar.
async function lcxStockQuoteResponse(msg, askIssuerGate) {
  if (msg.lcxKind === 'rwa') return rwaQuoteResponse(msg, askIssuerGate)
  if (LCX_ENABLED && (isLcxStock(msg.chainId, msg.inTokenAddress) || isLcxStock(msg.chainId, msg.outTokenAddress))) {
    return lcxRefusedBody(new LcxRefusalError('use_rwa'))
  }
  return null
}

// HISSE YURUTMESI / ATS UCRET TEKLIFI (SWAP, ATS_SWAP_FEE_QUOTE; Bolum 2, Gorev 6). Imzadan, kart acilmasindan ve LCX build istegindan
// ONCE karar verir; HICBIR yolu bugunku takas motoruna dusmez. `msg` mesaj yuku; `askIssuerGate(issuer)` kapiyi ihracci kimligiyle
// sorar (getStockGate() cagrisi kaynak kilidi geregi isleyicide yazilir, bkz. rwaQuoteResponse). Satirlar bellekte olmali (cagiran
// once ensureLcxStockRows ile yukler). `msg` bir nesnedir; kapi, depo ya da imzaci okumasi dahil baska hicbir hata DISARI SIZMAZ
// (kapali: LCX_UNAVAILABLE). Donus:
//   null          -> hisse istegi degil (lcxKind 'rwa' degil, taraflardan biri LCX hissesi degil): akis bugunku gibi surer
//   { body }      -> yanit nesnesi: LCX_REFUSED(use_rwa) | LCX_UNAVAILABLE | LCX_SLIPPAGE_LIMIT | LCX_QUOTE_MISMATCH (+field) | LCX_REQUOTE | LCX_UNREF_CAP | LCX_UNREF_ACK; cagiran gonderir
//   { gateReason }-> ilk alim kapisi reddi; cagiran kendi bicimiyle (STOCK_GATE:<neden>) gonderir
//   { rwa }       -> lcxRwaRequest ciktisi (dogrulanmis istek); prepareLcxSwap'a gecirilir
// Sira (hisse istegi): bayrak -> mesaj bicimi (lcxQuote, kind rwa) -> imzaci (Gizli Hesap: LCX'e HICBIR sey gitmez) -> kayma (LCX araligi disi:
// LCX_UNAVAILABLE; kullanicinin kaymasi %20'nin ustundeyse LCX_SLIPPAGE_LIMIT: kayit ve kapidan ONCE, LCX'e istek yok) -> istek
// dogrulamasi (lcxRwaRequest: tek yer) -> TEKLIF KAYDI (quoteId; yoksa LCX_REQUOTE: kapi ATLANMAZ) -> kayit istekle eslesmeli
// (chainId / stock / side) -> ALIMDA kapi, KAYITTAKI ihracciyla (teklif aninda katalog satirindan alinip LCX yanitiyla dogrulanan)
// -> REFERANSSIZ KAYIT (kayitta `unref` ANAHTARI varsa, degeri ne olursa olsun: null / false / bozuk deger checkUnrefExec'te LCX_QUOTE_MISMATCH
// field lcxQuote ile reddedilir, referansli rejime DUSMEZ; unrefGuard.js checkUnrefExec): penceredeki teklif kayitla bire bir esit mi, tavan, ve
// YALNIZ IMZADA kullanicinin uyari onayi (`msg.unrefAck`). `signing` ucuncu arguman ({ signing = true }): SWAP `{ signing: true }`, ATS ucret teklifi
// (imza uretmez) `{ signing: false }`; onayi yalniz LITERAL false atlar. Referansli kayitta `unrefAck` yok sayilir. Kapi onaydan ONCE sorulur
// (kapali kullanici STOCK_GATE alir, onay istegi degil); kayit tuketilmez (130 sn icinde tekrar ayni sinirdadir).
// SATIS kapidan gecmez (eldeki hisse satilabilmeli) ama kayit ister: teklif bu hizmet iscisinden cikmis olmali.
async function lcxStockExecRoute(msg, askIssuerGate, { signing = true } = {}) {
  const { chainId, inTokenAddress, outTokenAddress } = msg
  if (msg.lcxKind !== 'rwa') {
    // Genel takas (lcxKind yok): LCX hissesi genel motora ve genel LCX teklifine HIC gitmez (SWAP_QUOTE'taki use_rwa ile ayni).
    if (LCX_ENABLED && (isLcxStock(chainId, inTokenAddress) || isLcxStock(chainId, outTokenAddress))) {
      return { body: lcxRefusedBody(new LcxRefusalError('use_rwa')) }
    }
    return null
  }
  if (!LCX_ENABLED) return { body: lcxUnavailableBody() }
  const mismatch = (field) => ({ body: lcxMismatchBody(new LcxExecError('LCX_QUOTE_MISMATCH', { field })) })
  try {
    if (!hasLcxQuote(msg)) return mismatch('lcxQuote')
    if (msg.lcxQuote.kind !== 'rwa') return mismatch('kind')

    const account = await resolveAccount(msg)
    const privateSigner = Boolean(await isPrivateSigner(account))
    if (!lcxEligible({ enabled: LCX_ENABLED, privateSigner, chainId, slippageBps: slippageToBps(msg.slippage) })) {
      return { body: lcxStockIneligibleBody({ privateSigner, chainId, slippage: msg.slippage }) }
    }

    let req
    try {
      req = lcxRwaRequest(msg)
    } catch (err) {
      // lcxRwaRequest yalniz LcxExecError firlatir; satir adresi bozuksa (getAddress) bile kapali: bilinmeyen hisse.
      return mismatch(err instanceof LcxExecError ? err.field : 'stock')
    }

    const rec = recallRwaQuote(msg.lcxQuote.quoteId)
    if (!rec) return { body: lcxErrorBody(new LcxExecError('LCX_REQUOTE')) }
    if (rec.chainId !== chainId) return mismatch('chainId')
    if (rec.stock !== req.stockAddress) return mismatch('stock')
    if (rec.side !== req.side) return mismatch('side')

    if (req.side === 'buy') {
      const g = await gateVerdict(() => askIssuerGate(rec.issuer))
      if (!g.ok) return { gateReason: g.reason }
    }

    if (Object.hasOwn(rec, 'unref')) {
      // `req` lcxRwaRequest'in CIKTISIDIR (side, amountIn, stockAddress, pay): pencerenin yazdigi degil, guvenilir tablodan turetilen istek.
      const bad = checkUnrefExec({ record: rec.unref, chainId: rec.chainId, lcxQuote: msg.lcxQuote, req, unrefAck: msg.unrefAck, signing })
      if (bad?.code === 'LCX_QUOTE_MISMATCH') return mismatch(bad.field)
      if (bad) return { body: lcxErrorBody(new LcxExecError(bad.code)) }
    }
    return { rwa: req }
  } catch (err) {
    console.warn('lcx rwa exec route', err?.name)
    return { body: lcxUnavailableBody() }
  }
}

async function swapQuote(message, sender, sendResponse) {
  try {
    const { chainId, inTokenAddress, outTokenAddress, amount, slippage } = message.message
    const found = supported_chains.find(chain => chain.chainId === chainId)
    if (!found) throw new Error("Unsupported chain")
    if (!isTon(chainId)) requireEvmChain(found) // bkz. swap(): ayni sira, ayni gerekce
    assertChainFlow(found, 'swap')

    // LCX hisse satirlari bellekte degilse (servis isci yeni) depodan yuklenir: asagidaki kapi ve hisse dali onlari gorebilsin. Bayrak
    // kapaliyken ek async YOK.
    if (LCX_ENABLED) await ensureLcxStockRows()

    // ILK ALIM KAPISI (spec 5.2): bkz. swap(). Teklif de kapidan gecer (engelli kullanici RPC / yonetici
    // cagrisi yapamaz). Hesap atamasi YOK: teklif imza uretmez.
    if (stockOutputIssuer(chainId, outTokenAddress)) {
      const g = await getStockGate().evaluate({ chainId, outAddress: outTokenAddress })
      if (!g.ok) return sendResponse({ error: stockGateError(g.reason) })
    }

    // LCX HISSESI (Bolum 2): RWA teklifi ya da genel takasta use_rwa reddi; bu dal hicbir durumda asagidaki bugunku yola dusmez.
    // Kapi bloklarindan SONRA, lcxQuoteResponse'tan ONCE. Bayrak kapali ve lcxKind yoksa ek async yok.
    if (LCX_ENABLED || message.message.lcxKind === 'rwa') {
      const stockResponse = await lcxStockQuoteResponse(message.message, (issuer) => getStockGate().evaluateIssuer({ issuer }))
      if (stockResponse) return sendResponse(stockResponse)
    }

    // ATS SATISI (spec §6.2): satis cifti Pancake'e HIC gitmez -- TON dali gibi provider
    // kurulmadan dallanir. Bayrak kapaliyken liveSaleRequest null: davranis birebir ayni.
    if (liveSaleRequest(message.message)) return atsSaleQuote(message, sender, sendResponse)

    // TON EVM DEGIL ve dallanma PROVIDER KURULMADAN ONCE olmali: TON kaydinin
    // `rpc` dizisi BOS, yani `found.rpc[0].url` bir satir asagida TypeError
    // firlatirdi. Akis kapisi TON takasa acildiginda (chainKind.js) bu dal
    // olmasaydi ozellik ILK CAGRIDA patlardi - native TON gonderiminde
    // (sendTonInternal) alinan ayni karar.
    if (isTon(chainId)) return tonSwapQuoteInternal(message, sendResponse)

    const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account, provider)
    
    const swapManager = new MultiChainSwapManager(wallet.privateKey, chainId)
    // GIZLI MOD (gizli-mod cok-ag spec 4.7 satir 4): imzaci Gizli Hesap iken gaz ucretinin dolar fiyati icin
    // `api.coingecko.com`a istek ATILMAZ (yerel coin kimligi + IP ucuncu tarafa giderdi); `gasCostUSD` null kalir.
    const skipPrice = await isPrivateSigner(account)

    // LCX dali (Bolum 1): uygunsa LCX teklifi; ulasilamazsa / uygun degilse null ve asagidaki bugunku yol aynen surer.
    const lcxResponse = await lcxQuoteResponse({
      swapManager, chainId, inTokenAddress, outTokenAddress, amount, slippage, privateSigner: Boolean(skipPrice),
      owner: wallet.address,
    })
    if (lcxResponse) return sendResponse(lcxResponse)

    const data = await swapManager.getExpectedOutput(inTokenAddress, outTokenAddress, amount, slippage, { skipPrice })

    sendResponse({ success: true, data })
  } catch (error) {
    sendResponse({ error: error.message })
  }
}

// --- TON TAKASI ---------------------------------------------------------------
//
// EVM kolunun TEK SATIRI degismedi; TON kendi yoluna dallaniyor. Yanit SEKLI ise
// EVM'inkiyle BIREBIR ayni olmak zorunda: arayuz (Swap.vue) `expectedOutput`,
// `exchangeRate`, `depthGateWarning` ve `estimatedGasFee.totalCost` okuyor ve
// sagalayiciyi HIC bilmiyor. Sekil ayrisirsa takas ekrani TON'da bos gorunur.
//
// ONDALIKLAR MESAJLA GELIR ve varsayilani YOKTUR. Jettonlar 9 ondalik degildir
// (USDT-TON 6); bir varsayilan koymak gosterilen ciktiyi 1000 kat yanlis yapar
// ve kullanici o rakama bakarak takas onaylar.

// Teklif icin miktari HAM birime cevirir. Arayuz insan-okur ondalik gonderiyor
// ('1.5'); teklif ucu ham tamsayi bekliyor. Donusum dize tabanli
// (decimalToRawUnits) - kayan nokta carpimi miktari sessizce degistirir.
function tonSwapAssets(msg) {
  const inDecimals = Number(msg.inDecimals)
  const outDecimals = Number(msg.outDecimals)
  if (!Number.isInteger(inDecimals) || !Number.isInteger(outDecimals)) {
    throw new Error('JETTON_DECIMALS_MISSING')
  }
  return {
    offerAsset: { address: msg.inTokenAddress, decimals: inDecimals },
    askAsset: { address: msg.outTokenAddress, decimals: outDecimals },
  }
}

async function tonSwapQuoteInternal(message, sendResponse) {
  try {
    const msg = message.message
    const { offerAsset, askAsset } = tonSwapAssets(msg)

    // Arayuz kaymayi YUZDE gonderiyor (0.5 = %0.5); teklif ucu ORAN bekliyor.
    // Cevrilmezse kullanici %0.5 isterken %50 kayma ile takas ederdi.
    const slippage = Number(msg.slippage) / 100

    const quote = await getTonSwapQuote({
      apiBase: msg.apiBase,
      offerAddress: offerAsset.address,
      askAddress: askAsset.address,
      units: decimalToRawUnits(msg.amount, offerAsset.decimals).toString(),
      slippage,
    })

    const expectedOutput = toDecimalString(BigInt(quote.askUnits), askAsset.decimals)
    const minimumReceived = toDecimalString(BigInt(quote.minAskUnits), askAsset.decimals)
    const rate = Number(expectedOutput) / Number(msg.amount)

    sendResponse({
      success: true,
      data: {
        // Arayuzun OKUDUGU alanlar
        expectedOutput,
        exchangeRate: rate.toFixed(6),
        depthGateWarning: quote.priceImpact > MAX_PRICE_IMPACT,
        estimatedGasFee: {
          // TON'da onay aninda canli gaz teklifi YOK (imzali govde henuz kurulmadi).
          // Gosterilen deger SDK'nin olculmus sabitidir; fazlasi zincirde iade edilir.
          totalCost: String(TON_SWAP_GAS_DISPLAY),
          totalCostFormatted: `${TON_SWAP_GAS_DISPLAY} GRAM`,
          totalCostUSD: null,
          gasType: 'ton',
        },
        // Sozlesme uyumu icin doldurulan, arayuzun bugun okumadigi alanlar
        minimumReceived,
        slippageTolerance: `${Number(msg.slippage).toFixed(2)}%`,
        priceImpact: `${(quote.priceImpact * 100).toFixed(2)}%`,
        liquidityProviderFee: quote.feeUnits
          ? toDecimalString(BigInt(quote.feeUnits), askAsset.decimals)
          : 'N/A',
        reverseExchangeRate: rate > 0 ? (1 / rate).toFixed(6) : '0',
        routerType: { name: quote.router.routerType, version: quote.router.majorVersion },
        // TON'A OZEL: Gorev 10 bunu geri gonderir; kapilar (tazelik, cift
        // eslesmesi) bu nesne olmadan calisamaz.
        tonQuote: quote,
      },
    })
  } catch (error) {
    console.error('[ton] takas teklifi basarisiz:', error?.message, error)
    // Ham anahtar SIZMAZ: native TON/jetton yollariyla AYNI tablo ve AYNI yedek.
    sendResponse({
      error: tonSendErrorCode(error),
      // Arayuz EVM tarafinda hata TURUNU metin icerigiyle ayirt ediyor
      // (`includes('No liquidity source found')`). TON makine anahtari
      // kullaniyor; ikisi ayni alanda bulusamaz. `code` EK bir alan olarak
      // tasiniyor: EVM kolu onu hic yazmiyor, yani mevcut davranis degismiyor.
      code: error.message,
    })
  }
}

// TAKASIN ROLE EYLEMINI ARAYUZE VERIR - onizleme icin.
//
// NEDEN ARKA PLANDA: eylem, SDK'nin kurdugu GERCEK mesajdan cikariliyor ve o
// mesaj router sozlesmesini, zincirden okunan jetton cuzdanini ve kasadan cikan
// anahtari gerektiriyor. Bir arayuz bileseni bunlarin hicbirine erisemez.
//
// ONIZLEMENIN NIYETI = GONDERIMIN NIYETI olmak ZORUNDA: ayrisirlarsa teklif
// BASKA bir govde icin fiyatlanir, gonderim bir baskasini ister ve dogrulama
// (V5) kullanicinin FIYATINI GORDUGU bir takasta duser. Bu yuzden eylem iki
// yerde AYRI AYRI kurulmuyor - ayni `prepareTonSwap` + `swapRelayAction`
// ikilisinden geciyor.
async function tonSwapFeeAction(message, sender, sendResponse) {
  try {
    const msg = message.message
    const { chainId, amount } = msg
    if (!isTon(chainId)) throw new Error('CHAIN_NOT_TON')

    const { offerAsset, askAsset } = tonSwapAssets(msg)
    const testnet = Number(chainId) === TON_TESTNET_ID
    const account = await resolveAccount(msg)
    const { keyPair } = await createTonKeyPair(account, { testnet })

    const client = getTonClient(msg.apiBase)
    const contract = walletFromKeyPair(keyPair, testnet)
    const owner = contract.address.toString({ bounceable: false, testOnly: testnet })

    const { current_transactions } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)

    const hazir = await prepareTonSwap({
      client, quote: msg.tonQuote, offerAsset, askAsset, amount,
      owner, chainId, storage: chrome.storage.local,
      pendingTransactions: current_transactions || [],
      testnet,
      // FIYAT ETKISI KAPISI ONIZLEMEDE ATLANIR ve yalniz burada: bu cagri
      // hicbir sey GONDERMIYOR, yalniz ucreti soruyor. Kapiyi burada
      // uygulamak, yuksek etkili bir takasta ucret kartini GIZLERDI -- oysa
      // kullanici onayi ekranda, kartin YANINDA veriliyor. Gercek gonderim
      // ayni kapiyi kullanicinin ASIL onayiyla yeniden calistirir.
      priceImpactAcknowledged: true,
      relayMode: true,
      routerFactory, dexFactory,
    })

    const action = swapRelayAction({
      direction: hazir.direction,
      params: hazir.params,
      offerJettonMaster: offerAsset.address,
      offerUnits: hazir.offerUnits,
    })

    // Acik anahtar BURADAN gider: bilesen kasaya erisemez ve gonderim yolundaki
    // AYNI yardimciyla uretilir (bkz. tonPublicKeyHex notu) - ayrisirsa V6 duser.
    sendResponse({ success: true, action, tonWallet: owner, tonPublicKey: tonPublicKeyHex(keyPair) })
  } catch (error) {
    // HAM KOD ARAYUZE GIDER ve bu bilincli: cagiran onu kullaniciya YAZMIYOR,
    // yalnizca "role teklifi istenemedi" diye karti gizliyor. Kod teshis icin.
    sendResponse({ success: false, error: error.message })
  }
}

async function tonSwapExecute(message, txId) {
  const msg = message.message
  const { chainId, amount } = msg
  // Native/jetton kollariyla AYNI kural: bayrak yalnizca "hangi yol", YETKI
  // DEGIL - gercek kapilar executeTonViaRelayer'in icinde ve taze /status ile
  // olculuyor. Bayrak ILK yazmada konur, role dalina girildikten SONRA degil:
  // service worker her await'te olebilir ve bayraksiz kalan bir kayit
  // kurtarmanin gorus alanina HIC girmez.
  const relayMode = msg.payWithTonFee === true
  const meta = tonTxMeta({ chainId, amount, type: 'Swap' }, relayMode)

  // Bekleyen islem kapisi KENDI KAYDIMIZI SUZER: yukaridaki
  // updateTxStatus(txId, 'queued') bu islemi zaten listeye yazdi ve
  // hasPendingTonTx 'queued' durumunu bekleyen sayiyor (bkz. sendTonInternal).
  const { current_transactions } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
  const otherPending = (current_transactions || []).filter((t) => t?.id !== txId)

  const { offerAsset, askAsset } = tonSwapAssets(msg)
  const testnet = Number(chainId) === TON_TESTNET_ID
  const account = await resolveAccount(msg)
  const { keyPair } = await createTonKeyPair(account, { testnet })

  const client = getTonClient(msg.apiBase)
  const contract = walletFromKeyPair(keyPair, testnet)
  const owner = contract.address.toString({ bounceable: false, testOnly: testnet })
  const wallet = client.open(contract)

  // ROLE KOLU. Kapilarin TAMAMI prepareTonSwap'ta ve self-pay ile PAYLASILIYOR -
  // burada KOPYA YOK. Ayrilan tek sey son adim: gonderim yerine ANLAMSAL eylem.
  //
  // MAKBUZ KAPISI BURADA YOK ve olmamali: role yolunun kendi kapisi
  // executeTonViaRelayer'in 4. adiminda (hasUnsettledTonFee) ve orasi taze
  // /status'u da okuyor. Ikinci bir kopya iki farkli karar uretebilirdi.
  if (relayMode) {
    const hazir = await prepareTonSwap({
      client, quote: msg.tonQuote, offerAsset, askAsset, amount,
      owner, chainId, storage: chrome.storage.local,
      pendingTransactions: otherPending, testnet,
      priceImpactAcknowledged: Boolean(msg.priceImpactAcknowledged),
      relayMode: true,
      routerFactory, dexFactory,
    })

    // SDK'nin kurdugu mesajdan role eylemini CIKAR. Anlayamadigi bir govdede
    // FIRLATIR - sessizce self-pay'e dusmek, kullanicinin ekranda ATS ucretini
    // gorup GRAM ile odemesi olurdu.
    const action = swapRelayAction({
      direction: hazir.direction,
      params: hazir.params,
      offerJettonMaster: offerAsset.address,
      offerUnits: hazir.offerUnits,
    })

    const out = await tonRelayExecute({
      account, keyPair, wallet, tonWallet: owner,
      approvedAtsFee: msg.approvedAtsFee, txId, meta,
      actions: [action],
    })

    // 200 KESIN BASARI DEGIL (sozlesme ss03 adim 8): yuk sendMode 3
    // (IGNORE_ERRORS) ile kurulur ve inis kontrolu yalniz seqno'ya bakar --
    // fonlanamayan bir eylem ATLANIR, islem basarili sayilir ve seqno YINE
    // ilerler. Kesin sonucu hedef durumdan (jetton bakiyesi) dogrulamak
    // cagiranin isi; burada durum `tonRelayExecute`in verdigi sekilde birakilir.
    if (out?.status === 'sent') countAnalytics('swap', chainId)
    return { success: true, address: owner, direction: hazir.direction, ...out }
  }

  // SELF-PAY YOLUNUN MAKBUZ KAPISI - gonderimden ONCE (bkz. assertNoUnsettledTonFee).
  // Takas da AYNI cuzdanin seqno'sunu ilerletir ve cozulmemis bir makbuzun saklanan
  // govdesini kalici olarak oldurur - native/jetton self-pay kollariyla AYNI risk.
  // Ham kod BURADA normalize ediliyor (tonSendErrorCode): bu kolun ortak hata
  // yakalayicisi (`swap`, EVM ile PAYLASILAN) `error.message`i karta tasiyor --
  // txErrorFromException onu TANINAN bir TON kodu olarak gorup KOD alanina yaziyor
  // ve ekran cevirebiliyor.
  try {
    await assertNoUnsettledTonFee()
  } catch (error) {
    throw new Error(tonSendErrorCode(error))
  }

  const { seqno, direction } = await sendTonSwap({
    client, wallet, keyPair,
    quote: msg.tonQuote, offerAsset, askAsset, amount,
    owner, chainId, storage: chrome.storage.local,
    pendingTransactions: otherPending, testnet,
    priceImpactAcknowledged: Boolean(msg.priceImpactAcknowledged),
    routerFactory, dexFactory,
  })

  // TON'da islem hash'i gonderim aninda ELDE DEGIL; seqno degisimi islemin
  // cuzdan sozlesmesince islendiginin kanitidir (native yolla ayni).
  waitForSeqno({ contract: wallet, previous: seqno })
    .then((confirmed) => updateTxStatus(txId, confirmed ? 'success' : 'processing', meta))
    .catch(() => updateTxStatus(txId, 'processing', meta))

  countAnalytics('swap', chainId)
  return { success: true, seqno, address: owner, direction }
}

async function getBridgeQuote(message, sender, sendResponse) {
  try {
    const { fromChain, toChain, inToken, outToken, amount, filter, slippage } = message.message
    // LCX hisse satirlari bellekte degilse (servis isci yeni) depodan yuklenir: kaynak dislamasi (bridgeQuote > isBridgeBlocked) ve
    // hedef kapilari (stockOutputIssuer, isBridgeTargetBlocked) onlari gorsun. Bayrak kapaliyken ek async / depo okumasi YOK.
    if (LCX_ENABLED) await ensureLcxStockRows()
    const found = supported_chains.find(chain => chain.chainId === fromChain)
    if (!found) throw new Error("Unsupported chain")
    requireEvmChain(found) // bkz. swap(): ayni gerekce
    // AKIS kapisi (TON dalinin ikinci katmani): kimlik kapisi "bu zincir EVM mi",
    // bu tablo "bu zincirde KOPRU var mi" diye sorar. Kopru TON'da BILINCLI OLARAK
    // kapali (LI.FI EVM disi zincir tasimiyor; bkz. chainKind.js FLOW.BRIDGE), yani
    // TON ikisinden de gecemez -- ama sira onemli: hatanin ADINI kimlik kapisi verir.
    assertChainFlow(found, 'bridge')

    // KOD INCELEMESI (F2): yukaridaki requireEvmChain yalnizca KAYNAK zinciri
    // (fromChain) dogruluyordu. Aktif ag her zaman EVM oldugu icin (kopru ekrani
    // zaten Task 15'te bunu zorunlu kilar) bu kontrol HER ZAMAN gecerdi -- ama
    // HEDEF (toChain) tamamen ayri bir alan ve bridge/selectToChains.vue Solana'yi
    // filtrelemeden once buraya 'solana-mainnet' gecirebiliyordu: outToken base58,
    // toChain metin, ama fromChain/toAddress hala EVM -- karisik bir teklif istegi
    // LI.FI'ye giderdi. Hedef de bir kapidan gecer -- ama AYNI kapidan degil:
    // Kapi KIMLIK kapisi: HEDEF zincirin RPC'si BIZIM tarafimizdan hic acilmaz
    // (asagidaki JsonRpcProvider KAYNAK zinciri kullanir, kopru motoru hedefi kendi
    // altyapisiyla cozer). Uc noktasi da istemek, `rpc` dizisi bos girilmis gecerli
    // bir EVM hedefine kopru kurmayi gerekcesizce engellerdi -- bkz. vm.js'teki iki
    // kapinin gerekcesi.
    const toFound = supported_chains.find((c) => isSameChainId(c.chainId, toChain))
    requireEvmVm(toFound)

    // ILK ALIM KAPISI (spec ilk-alim-kapisi 5.3): HEDEF zincir `toChain`, hedef token `outToken.address`
    // (aktif ag DEGIL). Kapi provider kurulmadan ve LI.FI /quote (bridgeQuote) cagrisindan ONCE durur.
    // Teklif asamasinda fail-closed YOK (P13): eksik / bozuk hedef token alani kapiyi acik birakir;
    // alan eksikligi yalniz BRIDGE ve ATS_BRIDGE_FEE_QUOTE'ta reddedilir (orada para hareketi var).
    if (stockOutputIssuer(toChain, outToken?.address)) {
      const g = await getStockGate().evaluate({ chainId: toChain, outAddress: outToken?.address })
      if (!g.ok) return sendResponse({ success: false, error: stockGateError(g.reason) })
    }

    const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account, provider)
    
    const data = await bridgeQuote(fromChain, toChain, inToken, outToken, amount, filter, slippage, wallet.privateKey)

    // P10 (gizli-mod cok-ag spec 4.6), IKI MODDA DA: teklifin alicisi imzaci degilse teklif arayuze DONMEZ
    // (BRIDGE_RECEIVER_MISMATCH, asagidaki catch yaniti). Gecerli teklif oturum deposuna yazilir; bridge() ve
    // atsBridgeFeeQuote() ayni (zincir, to, data, value) anahtariyla bu kaydi arar.
    await rememberBridgeQuote(chrome.storage.session, { fromChain, quote: data, signer: wallet.address })

    sendResponse({ success: true, data })
  } catch (error) {
    sendResponse({ success: false, error: error.message })
  }
}

async function bridge(message, sender, sendResponse) {
  const { to, from, data, value, chain, amount, amount_raw,
          toChain, toTokenAddress, fromTokenData } = message.message
  // ILK ALIM KAPISI (spec 5.3, K15): BRIDGE mesaji LI.FI'nin hazir calldata'sini (to/data/value) tasir ve
  // hedef tokeni belli etmez; hedef `toChain` + `toTokenAddress` ciftidir (ikisi de teklif nesnesinden gelir,
  // Bridge.vue). Hedef BSC gibi koprude hisse edinilebilen bir zincirse ve toTokenAddress yoksa / dize
  // degilse kapi KAPALI (CHECK_FAILED): eski panel teklifi guncelleme oncesi alip gonderebilir. Kapi
  // 'queued' kaydindan ve her ag cagrisindan ONCE durur (ret hayalet "Kopru" karti birakmaz). Karar hesaba bagli
  // degildir (K39): imza hesabi mesajda yoksa resolveAccount depodaki active_account'tan alinir.
  // Esitzamanli on kontrol (bridgeTargetGated): hisse olmayan hedefte ve hisse edinilemeyen zincirde kapiya girilmez.
  // LCX hedefi de katalog hissesi gibi taninsin diye satirlar once (servis isci yeni kalktiysa depodan) yuklenir; bayrak kapaliyken ek async YOK.
  if (LCX_ENABLED) await ensureLcxStockRows()
  if (bridgeTargetGated(toChain, toTokenAddress)) {
    const g = await getStockGate().evaluateBridgeTarget({ toChain, toTokenAddress })
    if (!g.ok) return sendResponse({ success: false, error: stockGateError(g.reason) })
  }
  const txId = uniqueKey()
  // `to` ALICI DEGIL, router KONTRATIDIR -- bu yuzden meta.recipient YAZILMAZ.
  // Kartin "nereye" sorusunu cevaplayan tek alan HEDEF AG kimligidir.
  //
  // toChain OLDUGU GIBI yazilir: Number()/String() cevrimi TON (-239) ve Solana
  // ('solana-mainnet') kimliklerinde sessizce yanlis deger uretir; karsilastirma
  // zaten isSameChainId ile yapiliyor ve iki sekli de cozuyor.
  //
  // TOKEN SEMBOL/LOGOLARI YAZILMAZ: koprude kartin ekseni AGDIR (TxIdentityLine.vue)
  // ve o alanlar hicbir yerde okunmuyordu. Kayitlar kullanici silene kadar
  // chrome.storage.local'da duruyor; okunmayan her alan bosuna birikir. Yalniz
  // `symbol` yazilir, cunku miktar satirinin BIRIMI odur.
  updateTxStatus(txId, 'queued', {
    chainId: chain, amount: amount, type: 'Bridge',
    ...(toChain !== undefined && toChain !== null ? { toChainId: toChain } : {}),
    ...(fromTokenData?.symbol ? { symbol: fromTokenData.symbol } : {}),
  })

  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      try {
        updateTxStatus(txId, 'processing', { chainId: chain, amount: amount, type: 'Bridge' })
        const found = supported_chains.find(c => c.chainId === chain)
        if (!found) throw new Error("Unsupported chain")
        requireEvmChain(found) // bkz. swap(): ayni gerekce
        assertChainFlow(found, 'bridge') // bkz. getBridgeQuote(): ayni iki katman

        const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
        const account = await resolveAccount(message.message)
        const wallet = await createWalletInstance(account, provider)

        // P10 (gizli-mod cok-ag spec 4.6), IKI MODDA DA: bu (zincir, to, data, value) icin getBridgeQuote'un yazdigi
        // kayit var mi, kaydi yazan imzaci bu cuzdan mi, ATS kolunda onay adresi kayittakiyle ayni mi. Hesap ya da
        // gizli mod degistikten sonra gelen bayat teklif burada, ATS / gazsiz / yerel dallarin HEPSINDEN once, imzadan
        // once durur. `approvalAddress` asagida const olarak da cozuluyor (TDZ); burada mesajdan okunur.
        await assertBridgeQuoteBound(chrome.storage.session, {
          chain, to, data, value, approvalAddress: message.message.approvalAddress, signer: wallet.address,
        })

        // ATS: bridge ucreti ATS ile + OP BASINA KOMISYON (belge "Swap ve Bridge Komisyonu").
        // Kapiyi `atsBridge` bayragi tutar (bkz. swap'taki ayni desen) — dapp'ler GECMEZ.
        //
        // `value > 0` olan rota (native->native kopru) buildBridgeCalls icinde FAIL-CLOSED
        // elenir: paymaster gazi oder, msg.value'yu odemez (§06.3).
        const { atsBridge, atsQuoted, approvalAddress } = message.message
        if (atsBridge && isAtsChain(chain)) {
          const calls = await buildBridgeCalls({
            to, data, value, fromTokenAddress: message.message.fromTokenAddress || from,
            owner: wallet.address, amountRaw: amount_raw, provider, approvalAddress,
          })
          let atsBridgeUserOpHash = null
          const bridgeRelayedGate = makeRelayedGate({
            resolve: ({ txHash: relayedHash }) => resolve({ success: true, hash: relayedHash, pending: true }),
          })
          const { hash, txHash } = await executeAtsTransfer({
            privateKey: wallet.privateKey, chainId: chain, rpcUrl: found.rpc[0].url,
            calls, quoted: atsQuoted,
            opKind: 'bridge',   // SABIT — bkz. swap kolundaki not
            onProgress: ({ step, total, kind }) => updateTxStatus(txId, 'processing', {
              chainId: chain, amount, type: 'Bridge', step, total, stepKind: kind,
            }),
            onUserOp: ({ userOpHash, kind }) => { if (kind === 'bridge') atsBridgeUserOpHash = userOpHash },
            // ats:true isareti: kart yalniz userOp olayiyla 'success' olur.
            onRelayed: (info) => {
              const { txHash: relayedHash, kind } = info
              updateTxStatus(txId, 'processing', {
                txHash: relayedHash, chainId: chain, amount, type: 'Bridge', stepKind: kind,
                ats: true, ...(kind === 'bridge' && atsBridgeUserOpHash ? { userOpHash: atsBridgeUserOpHash } : {}),
              })
              bridgeRelayedGate(info)
            },
          })
          updateTxStatus(txId, 'success', { txHash: txHash || hash, chainId: chain, amount, type: 'Bridge' })
          countAnalytics('bridge', chain)
          resolve({ success: true, hash })
          return
        }

        // GASLESS: bridge approve + Li.Fi call tek UserOp'ta (token ile gas)
        const { gasToken, bundlerBase, fromTokenAddress } = message.message
        if (gasToken && isGaslessChain(chain)) {
          const calls = await buildBridgeCalls({
            to, data, value, fromTokenAddress: fromTokenAddress || from, owner: wallet.address, amountRaw: amount_raw, provider,
          })
          const bundlerToken = await getBundlerToken({ signer: wallet, bundlerBase })
          const { hash, waitPromise } = await executeSponsored({
            privateKey: wallet.privateKey, chainId: chain, rpcUrl: found.rpc[0].url, bundlerBase, calls, gasToken, bundlerToken,
          })
          updateTxStatus(txId, 'processing', { txHash: hash, userOpHash: hash, chainId: chain, amount, type: 'Bridge' })
          countAnalytics('bridge', chain)
          resolve({ success: true, hash })
          waitPromise.then((rcpt) => {
            const ok = rcpt && rcpt.receipt?.status !== 'reverted'
            updateTxStatus(txId, ok ? 'success' : 'error', { txHash: rcpt?.receipt?.transactionHash || hash, chainId: chain, amount, type: 'Bridge' })
          }).catch(() => updateTxStatus(txId, 'error', { ...txErrorMeta('BRIDGE_USEROP_FAILED'), chainId: chain, amount, type: 'Bridge' }))
          return
        }

        const bridgeData = await crossChainSwap(to, from, data, value, chain, wallet.privateKey, amount, amount_raw)

        updateTxStatus(txId, 'processing', { txHash: bridgeData.hash, chainId: chain, amount: amount, type: 'Bridge' })
        countAnalytics('bridge', chain)
        resolve({ success: true, hash: bridgeData.hash })

        // Kuyruğu bloke etmeden Promise'in arka planda tamamlanmasını bekle!
        bridgeData.waitPromise.then((receipt) => {
          if (receipt && receipt.status === 0) {
            updateTxStatus(txId, 'error', { ...txErrorMeta('ONCHAIN_FAILED'), chainId: chain, amount: amount, type: 'Bridge' })
          } else {
            updateTxStatus(txId, 'success', { txHash: bridgeData.hash, chainId: chain, amount: amount, type: 'Bridge' })
          }
        }).catch((e) => {
          // Sonuc BILINMIYOR (RPC kopmasi): kart hash'li 'processing' kalir, kurtarma cozer.
          if (e?.unresolved) return
          updateTxStatus(txId, 'error', { ...txErrorMeta('BRIDGE_EXECUTION_FAILED', e.message), chainId: chain, amount: amount, type: 'Bridge' })
        });

      } catch (error) {
        // Yalniz basari oncesi hata sayilir (assertBridgeQuoteBound reddi dahil); belirsiz ya da zincirde revert olmus
        // ATS sonucu (isUncountedOutcomeFailure) atlanir. Kapi/onkosul retleri (zincir/akis kapisi, kilitli kasa, hesap yok,
        // ATS ucreti bekliyor) sayilmaz.
        if (!isUncountedOutcomeFailure(error) && !isUncountedGateFailure(error)) countAnalyticsFailure('bridge')
        // ATS: sonuc belirsiz ya da islem zincire gitmis (txHash var) ise kart 'error' YAZILMAZ; hash'li 'processing'
        // kalir, kurtarma userOp olayiyla cozer (bkz. sendTxInternal).
        if (message.message?.atsBridge && isAtsChain(chain)) {
          const outcome = atsSendOutcome(error)
          if (outcome.kind === 'unverified') {
            updateTxStatus(txId, 'processing', {
              chainId: chain, amount, type: 'Bridge', ats: true,
              ...(outcome.txHash ? { txHash: outcome.txHash } : {}),
              ...(outcome.userOpHash ? { userOpHash: outcome.userOpHash } : {}),
            })
            reject({ success: false, error: 'unverified', unverified: true, ...(outcome.txHash ? { txHash: outcome.txHash } : {}) })
            return
          }
        }
        updateTxStatus(txId, 'error', { ...txErrorFromException('BRIDGE_FAILED', error), chainId: chain, amount: amount, type: 'Bridge' })
        reject({ success: false, error: error.message })
      }
    });
    processQueue();
  });

  promise.then(sendResponse).catch(sendResponse);
}

async function signInternal(message, sender, sendResponse) {
  try {
    const { sign_message } = message.message
    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account)

    // personal_sign yuku hex ise baytlarini imzala, hex metnini degil. Aksi halde
    // dapp'in ecrecover'i baska adres bulur ve imza dogrulamasi hep basarisiz olur.
    const signature = await wallet.signMessage(normalizePersonalSignMessage(sign_message))

    if(signature) sendResponse({ success: true, signature })
    else sendResponse({ success: false })
  } catch (error) {
    sendResponse({ success: false })
  }
}

async function sendTxInternal(message, sender, sendResponse) {
  // `asset` DEGIL: arayuz boyle bir alan HIC gondermiyor (ConfirmTransaction.vue
  // `assetData` yaziyor), yani eski baglama her zaman undefined'di ve token
  // kimligi arka plana hic ulasmiyordu.
  const { tx, amount, chainId, assetData, toLabel } = message.message
  const txId = uniqueKey()
  // ILK yazim, ATS/gazsiz dallarindan ONCE: o iki dal buildPendingSkeleton'a hic
  // ugramadan donuyor, dolayisiyla token bilgisinin yazildigi TEK yer burasi.
  const recipient = evmRecipient(tx)
  updateTxStatus(txId, 'queued', {
    chainId, amount, type: 'Transaction',
    ...tokenIdentityMeta(assetData),
    ...(recipient ? { recipient } : {}),
    ...(toLabel ? { recipientLabel: toLabel } : {}),
  })
  
  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      try {
        updateTxStatus(txId, 'processing', { chainId, amount, type: 'Transaction' })
        const found = supported_chains.find(c => c.chainId === chainId)
        if (!found) throw new Error("Unsupported chain")
        requireEvmChain(found) // bkz. swap(): ayni gerekce

        const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
        const account = await resolveAccount(message.message)
        // ARKA ARKAYA GONDERIM KAPISI: ayni hesap+zincirde onceki islem hash'e ulasmadiysa (queued / hash'siz
        // processing, 5 dk icinde) yeni gonderim reddedilir; hash'li ise izin. Kendi kartimiz haric (txId).
        // Yalniz OKUMA: yeni yazim/anahtar yok.
        {
          const { current_transactions: gateCards } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
          if (isChainBlocked(gateCards, { txId, accountKey: account?.key ?? null, chainId })) throw new Error('PREVIOUS_TX_PENDING')
        }
        const wallet = await createWalletInstance(account, provider)

        // GASLESS: token ile gas (7702 + paymaster). tx zaten ConfirmTransaction'da
        // buildTransaction ile kuruldu; native/ERC20/dapp icin to/value/data dogru.
        const { gasToken, bundlerBase, atsTransfer, atsQuoted } = message.message

        // ATS: ATS zinciri -> ucret HER ZAMAN ATS (ozel paymaster). Ilk kullanimda
        // once bootstrap (approve) op'u, sonra asil op gonderilir.
        //
        // atsTransfer BAYRAGI KAPIYI TUTAN TEK SEYDIR ve tuttugu sey sudur: EKRAN ATS
        // UCRETINI GOSTERDI VE KULLANICI ONU ONAYLADI. Bayragi set eden ekranin ADI
        // degil, bu SART baglayicidir.
        //
        // 2026-09-13'e kadar bayragi yalniz Send akisi (ConfirmTransaction) gonderiyordu
        // ve yorum "dapp islemleri bu koldan GECMEZ" diyordu. Artik Dapp.vue de
        // gonderiyor — cunku o ekran da ATS ucret kartini, eksik-bakiye kartini ve engel
        // kartini cizip gonderimi onlara baglıyor (Dapp.vue `isAtsTransfer`). Sarti
        // saglamayan bir ekranin bu bayragi set etmesi, kullanicinin GORMEDIGI bir
        // ucreti onun adina onaylamak olur.
        if (atsTransfer && isAtsChain(chainId)) {
          // ATS backend'i (bundler.watswallet.com) auth'suz + DOGRUDAN; bundlerToken/proxy YOK.
          // backendBase atsConfig'ten cozulur. Delege olmayan kullanici executeAtsTransfer
          // icinde 7702 authorization ile ilk kullanimda onboard edilir.
          let atsUserOpHash = null
          // Cuzdan kaynakli gonderimde asil op relay edilince (hash geldi, unconfirmed degil) popup cevabi
          // serbest kalir; kuyruk gorevi makbuza (executeAtsTransfer donusune) kadar acik kalir.
          // Dapp kaynakli cagri makbuzdan sonra {success,hash,txHash} ile doner (asagida).
          const relayedGate = message.message?.origin === 'wallet'
            ? makeRelayedGate({ resolve: ({ txHash: relayedHash }) => resolve({ success: true, hash: relayedHash, pending: true }) })
            : null
          const { hash, txHash } = await executeAtsTransfer({
            privateKey: wallet.privateKey, chainId, rpcUrl: found.rpc[0].url,
            call: { to: tx.to, value: tx.value, data: tx.data },
            quoted: atsQuoted,
            onProgress: ({ step, total, kind }) => updateTxStatus(txId, 'processing', {
              chainId, amount, type: 'Transaction', step, total, stepKind: kind,
            }),
            // Hash relayer'dan doner donmez kaydedilir: makbuz beklemesi zaman asimina
            // ugrasa bile zincire gitmis tx'in hash'i kaybolmaz, kullanici arayabilir ve
            // korlemesine tekrar gonderip degeri IKI KEZ yollamaz.
            // userOp hash'i (asil op) karta yazilir: ATS kurtarmasi TX makbuzuna DEGIL userOp olayina bakar.
            onUserOp: ({ userOpHash, kind }) => { if (kind === 'transfer') atsUserOpHash = userOpHash },
            // ats:true isareti: bu kart yalniz userOp olayiyla 'success' olur (TX status 1 ic revert'u gizler).
            onRelayed: (info) => {
              const { txHash: relayedHash, kind } = info
              updateTxStatus(txId, 'processing', {
                txHash: relayedHash, chainId, amount, type: 'Transaction', stepKind: kind,
                ats: true, ...(kind === 'transfer' && atsUserOpHash ? { userOpHash: atsUserOpHash } : {}),
              })
              if (relayedGate) relayedGate(info)
            },
          })
          updateTxStatus(txId, 'success', { txHash: txHash || hash, chainId, amount, type: 'Transaction' })
          // `hash` USEROP HASH'IDIR, zincirdeki islem hash'i DEGIL. Ikisini ayri
          // dondurmek dapp yolu icin ZORUNLU: dapp'e eth_sendTransaction'in cevabi
          // olarak userOp hash'i verilirse `eth_getTransactionReceipt` onu ASLA
          // bulamaz ve site basarili bir islemi sonsuza dek "bekliyor" gosterir.
          // executeAtsTransfer basariyla donduyse makbuz dogrulanmistir, yani
          // `txHash` doludur (confirmUserOp makbuzsuz FIRLATIR).
          countOwnTransfer(message)
          resolve({ success: true, hash, txHash })
          return
        }

        if (gasToken && isGaslessChain(chainId)) {
          const calls = [{
            to: tx.to,
            value: tx.value ? BigInt(tx.value) : 0n,
            data: (tx.data && tx.data !== '0x') ? tx.data : '0x',
          }]
          const bundlerToken = await getBundlerToken({ signer: wallet, bundlerBase })
          const { hash, waitPromise } = await executeSponsored({
            privateKey: wallet.privateKey, chainId, rpcUrl: found.rpc[0].url, bundlerBase, calls, gasToken, bundlerToken,
          })
          updateTxStatus(txId, 'processing', { txHash: hash, userOpHash: hash, chainId, amount, type: 'Transaction' })
          countOwnTransfer(message)
          resolve({ success: true, hash })
          waitPromise.then((rcpt) => {
            const ok = rcpt && rcpt.receipt?.status !== 'reverted'
            updateTxStatus(txId, ok ? 'success' : 'error', { txHash: rcpt?.receipt?.transactionHash || hash, chainId, amount, type: 'Transaction' })
          }).catch(() => updateTxStatus(txId, 'error', { ...txErrorMeta('USEROP_FAILED'), chainId, amount, type: 'Transaction' }))
          return
        }

        const realTx = deserializeTx(tx)
        const txResponse = await wallet.sendTransaction(realTx)

        const pendingSkeleton = buildPendingSkeleton(txResponse, message.message)
        await saveOrUpdateTxInStorage(pendingSkeleton)

        updateTxStatus(txId, 'processing', { txHash: txResponse.hash, chainId, amount, type: 'Transaction' })
        countOwnTransfer(message)
        resolve({ success: true, hash: txResponse.hash })

        // Kuyruğu bloke etmeden Promise'in arka planda tamamlanmasını bekle!
        watchTransactionResolution(txResponse, pendingSkeleton).then((receipt) => {
          if (receipt && receipt.status === 0) {
            updateTxStatus(txId, 'error', { ...txErrorMeta('ONCHAIN_FAILED'), chainId, amount, type: 'Transaction' })
          } else {
            updateTxStatus(txId, 'success', { txHash: pendingSkeleton.hash, chainId, amount, type: 'Transaction' })
          }
        }).catch((e) => {
          // Sonuc BILINMIYOR (RPC kopmasi): kart hash'li 'processing' kalir, kurtarma cozer.
          if (e?.unresolved) return
          updateTxStatus(txId, 'error', { ...txErrorMeta('TX_DROPPED'), chainId, amount, type: 'Transaction' })
        });

      } catch (error) {
        // HAM hatayi HER ZAMAN yaz: asagidaki esleme kullaniciya gosterilecek metni
        // uretirken ethers'in teshis alanlarini (argument/value/shortMessage/info) yok
        // eder. "Invalid parameter." karti hangi cagrinin hangi argumanindan geldigini
        // SOYLEMEZ; bu satir olmadan kullanicidan gelen tek kanit o uc kelimedir.
        console.error('[tx] gonderim basarisiz:', {
          chainId, atsTransfer: !!message.message?.atsTransfer,
          code: error?.code, shortMessage: error?.shortMessage,
          argument: error?.argument, value: String(error?.value),
          message: error?.message, info: error?.info,
        }, error)

        // `userMessage` KALIYOR ama artik YALNIZCA `reject` icin: o deger BASKA bir
        // yuzeye gidiyor (Dapp.vue `throw new Error(response?.error || ...)` ile onu
        // dogrudan kullaniciya gosteriyor) ve orasi bu degisikligin kapsami disinda --
        // oradaki davranis AYNEN korunsun diye metin oldugu gibi birakildi. KARTA ise
        // artik kod gidiyor ve ceviri ekranda yapiliyor.
        // Basarisiz gonderim sayimi: yalniz cuzdanin kendi Gonder ekrani (countAs). ATS dalinda sonucu
        // belirsiz (txHash, userOpHash, opMayHaveRun) ya da zincirde revert olmus (opSuccess) islem SAYILMAZ.
        // Kapi/onkosul retleri (zincir, kilitli kasa, hesap yok, ATS ucreti bekliyor) da sayilmaz.
        if (!isUncountedOutcomeFailure(error) && !isUncountedGateFailure(error)) countOwnTransferFailure(message)
        let userMessage = error.message
        let errorCode = null
        let errorDetail = null
        if (error.code === 'INSUFFICIENT_FUNDS') {
          userMessage = 'Insufficient native balance (ETH/BNB required for Gas).'
          errorCode = 'INSUFFICIENT_NATIVE'
        } else if (error.message.includes('insufficient funds')) {
          userMessage = 'Insufficient balance.'
          errorCode = 'INSUFFICIENT_BALANCE'
        } else if (error.code === 'INVALID_ARGUMENT') {
          // Ham `shortMessage`'i metne KAT: kart diger dallarda error.message
          // gosteriyor, yani bu dal tek basina bilgi kaybeden daldi. Kod yoluna
          // gecerken de kaybolmasin diye ayri bir alanda (`errorDetail`) tasinir ve
          // cevirinin ICINE interpolasyonla girer.
          errorDetail = `${error.shortMessage || error.message} (${error.argument})`
          userMessage = `Invalid parameter: ${errorDetail}`
          errorCode = 'INVALID_PARAMETER'
        } else if (error.message.includes('transfer amount exceeds balance')) {
          userMessage = 'Insufficient token balance.'
          errorCode = 'INSUFFICIENT_TOKEN_BALANCE'
        } else if (error.code === 'xc-fee-pending') {
          errorCode = 'ATS_FEE_PENDING'
        } else if (error.message === 'PREVIOUS_TX_PENDING') {
          // Gonderilmedi (onceki islem hash'e ulasmadi): kartta "zincire yazilmadi, tekrar denemek guvenli".
          errorCode = 'TX_DROPPED'
        }

        // ATS: sonuc BELIRSIZ (opSuccess null) ya da islem zincire GITMIS (txHash var) ise kart 'error' YAZILMAZ;
        // onRelayed'in yazdigi 'processing'+txHash kalir, kurtarma userOp olayiyla cozer. Kesin ic revert
        // (opSuccess false) ve txHash'siz hata 'error' olur.
        if (message.message?.atsTransfer && isAtsChain(chainId)) {
          const outcome = atsSendOutcome(error)
          if (outcome.kind === 'unverified') {
            updateTxStatus(txId, 'processing', {
              chainId, amount, type: 'Transaction', ats: true,
              ...(outcome.txHash ? { txHash: outcome.txHash } : {}),
              ...(outcome.userOpHash ? { userOpHash: outcome.userOpHash } : {}),
            })
            reject({ success: false, error: 'unverified', unverified: true, ...(outcome.txHash ? { txHash: outcome.txHash } : {}) })
            return
          }
        }
        updateTxStatus(txId, 'error', {
          ...txErrorMeta(errorCode, errorCode ? null : error.message, errorDetail),
          chainId, amount, type: 'Transaction',
        })
        reject({ success: false, error: userMessage })
      }
    });
    processQueue();
  });

  promise.then(sendResponse).catch(sendResponse);
}

// Gonderim (EVM sendTxInternal, TON sendTonInternal/sendJettonInternal), takas (swap) ve kopru (bridge)
// catch'lerinde hata SAYILMAYAN kapi/onkosul retleri (spec 7c ortak kurali: akis HIC baslamadi ya da sonuc
// belirsiz; FAZLA sayim yasak, eksik kabul). Metinler kaynaktaki throw'larla BIREBIR ayni olmali
// (background.analyticsFailures.test.js kilitler):
//  - 'Unsupported chain': zincir kaydi yok (EVM) ya da zincir TON degil (TON kollari).
//  - Kilitli kasa cumlesi: createWalletInstance (EVM) ve createTonKeyPair (TON) 'WALLET_LOCKED' kodunu DEGIL
//    bu cumleyi firlatir; TON_UNCOUNTED_FAILURES/SWAP_UNCOUNTED_FAILURES'taki 'WALLET_LOCKED' onu yakalamiyordu
//    (tonSendErrorCode da cumleyi kendisine esler, TON_SEND_FAILED'e dusurmez).
//  - resolveAccount 'Active account not found': aktif hesap yok (Solana NO_ACTIVE_ACCOUNT ikizi).
//  - requireEvmChain 'CHAIN_NOT_EVM' ve assertChainFlow 'CHAIN_UNSUPPORTED_FOR_FLOW:<akis>:<zincir>' (degisken
//    sonek, onekle eslenir): zincir bu akisi desteklemiyor, 'Unsupported chain' ile ayni sinif.
//  - ATS 'xc-fee-pending' (error.code): onceki capraz-zincir ucretinin durumu cozulmedi; yeni tahsilat yok.
//  - 'PREVIOUS_TX_PENDING' (sendTxInternal arka arkaya gonderim kapisi, txChainGate): ayni hesap+zincirde onceki islem
//    hash'e ulasmadi; yeni islem HIC gonderilmedi.
// assertBridgeQuoteBound reddi BURADA DEGIL: spec onu hata sayar.
const GATE_UNCOUNTED_FAILURES = new Set(['Unsupported chain', 'Wallet locked. Please enter your password.', 'Active account not found', 'CHAIN_NOT_EVM', 'PREVIOUS_TX_PENDING'])
function isUncountedGateFailure(error) {
  const m = error?.message
  return GATE_UNCOUNTED_FAILURES.has(m)
    || (typeof m === 'string' && m.startsWith('CHAIN_UNSUPPORTED_FOR_FLOW:'))
    || error?.code === 'xc-fee-pending'
}

// EVM gonderim (sendTxInternal), takas (swap) ve kopru (bridge) catch'lerinde sonucu BELIRSIZ ya da GONDERIM SONRASI
// olan hata da sayilmaz (spec 7b: hata txHash/userOpHash tasiyorsa; spec 7: zincire gitmis ama revert olan islem hata
// DEGIL; FAZLA sayim yasak, eksik kabul). executeAtsTransfer (utils/atsPaymaster.js) bunu txHash OLMADAN da bildirir:
//  - txHash: relay cevap verdi ama makbuz dogrulanamadi (confirmUserOp); islem zincire gitmis olabilir.
//  - userOpHash (txHash'siz): relay cagrisi hataya dustu; op zincire inmis olabilir (saf ret de tasir: eksik sayim kabul).
//  - opMayHaveRun: nonce ilerledi ya da okunamadi; op calismis olabilir.
//  - opSuccess false: op zincirde revert oldu (gonderim sonrasi); null: op sonucu dogrulanamadi (BILINMIYOR).
// ATS'de basari sayimi bu yollarda zaten yapilmaz: revert/belirsiz ATS islemi ne basari ne hata sayilir (eksik sayim).
function isUncountedOutcomeFailure(error) {
  return Boolean(error?.txHash || error?.userOpHash || error?.opMayHaveRun || error?.opSuccess !== undefined)
}

// TON kollarinin ORTAK hata cozumleyicisi. Ham kod/mesaj kullaniciya HIC gecmez.
//
// ESKIDEN burada ~43 girisli bir TURKCE cumle tablosu vardi. Arka plan servis
// calisani dil BILMEZ: ingilizce arayuzdeki kullanici TON hatalarini Turkce
// okuyordu. Tablo artik utils/ton/tonSendErrors.js'te ve i18n ANAHTARLARI tutuyor;
// burasi yalnizca KOD secer, cumleyi ekran kurar.
//
// BEYAZ LISTE KORUNDU: yalnizca TANINAN kodlar oldugu gibi gecer. Taninmayan her
// sey (ethers/SDK istisna metinleri, yeni ve heniz eslenmemis kodlar) TEK bir
// jenerik koda duser -- depoya rastgele istisna metni yazilmaz ve ekrana ham kod
// SIZAMAZ. Eksik kalan bir kodun sessizce jenerige dusmesini
// tonBackgroundKeyPair.test.js kaynak taramasiyla engelliyor.
// Gonderim denemesi sayilmayan TON hatalari: onceki islem bekliyor / ucret makbuzu
// cozulmedi / kasa kilitli. Kullanici hicbir sey gondermeye calismadi.
const TON_UNCOUNTED_FAILURES = new Set(['TON_TX_ALREADY_PENDING', 'TON_RELAY_PENDING_SETTLEMENT', 'WALLET_LOCKED'])
// Takas catch'i EVM ve TON dallarini paylasir: TON kodlari + desteklenmeyen zincir mesaji sayilmaz.
const SWAP_UNCOUNTED_FAILURES = new Set([...TON_UNCOUNTED_FAILURES, 'Unsupported chain'])
// ATS satis: kapali satis ve belirsiz sonuc basarisiz takas degildir.
const SALE_UNCOUNTED_CODES = new Set(['sale-closed', 'result-unknown'])
function tonSendErrorCode(error) {
  if (error?.name === 'TonQuoteVerifyError') return 'TON_QUOTE_VERIFY_FAILED'
  const raw = error?.message
  return Object.prototype.hasOwnProperty.call(TON_SEND_ERRORS, raw) ? raw : 'TON_SEND_FAILED'
}

// --- TON UCRET RELAY YOLU (gasless gonderim, tasarim belgesi bolum 5) --------
//
// SIRANIN TAMAMI utils/ton/tonFeeRelayer.js'te (dogrulama -> iki imza -> makbuz ->
// relay) ve orada testle kilitli. Burasi o dosyanin KENDI BASINA URETEMEYECEGI dort
// seyi verir - saf/testlenebilir kalabilmesi icin bilerek disarida birakilmislardi:
//
//   1. ZINCIRDEN TAZE seqno. tonFeeRelayer tazeligi DOGRULAMAZ (dogrulayamaz da: saf
//      dosya zincire cikmaz). Bayat bir seqno sunucunun kurdugu govdeyi gecersiz
//      kilar - iki imza uretilir, ucret tahsil edilir ve mesaj zincirde HIC islenmez.
//   2. GONDERENIN KENDI JETTON CUZDANI (jettonAddress.js - zincir okumasi, paymaster
//      DEGIL). "Hangi token gitti" sorusunun tek cevabi budur: ic alici ve ic tutar
//      niyetle BIREBIR ayni olsa bile, ele gecirilmis bir sunucu kullanicinin BASKA
//      bir jetton cuzdanindan gecen bir govde kurarsa YANLIS token gider
//      (tonQuoteVerify V5). Tasinmazsa dogrulama KAPALI tarafa duser: guvenli, ama
//      jetton yolu tumden olu.
//   3. GERCEK IMZALAYANLAR: ed25519 TON anahtari ve BSC'deki EVM kasasi.
//   4. ISLEM KAYDI ile MAKBUZ SILME arasindaki SIRA (bkz. tonRelayExecute).
//
// KAPILAR: relay yolu sendTon/sendJetton'u ATLADIGI icin onlarin kapilari da
// atlanmis olur. Para-kritik olanlar asagida TEKRAR kurulur - gecersiz bir alici ya
// da alici olarak yazilmis bir jetton cuzdani icin ucret odenmesi (ve tokenin
// kaybolmasi) kabul edilebilir degil. Bakiye kapilari BURADA DEGIL: iliskilendirilen
// TON'u sunucu seciyor (quote.attachNanoton) ve arayuz gonderimden once zaten
// bakiyeye bakiyor.

// Islem kaydinin relay bayragi. YETIM TARAMASI YALNIZ bu bayragi tasiyan kayitlari
// gorur (tonFeeRecovery.js:TON_RELAY_TX_FLAG); self-pay gonderimleri de makbuzsuzdur
// ve bayraksiz bir tarama onlara da "islem baslatilamadi, ucret alinmadi" derdi -
// self-pay'de yanlis olan ve cift gonderim riskini geri acan bir cumle.
//
// Bayrak ILK yazmada ('queued') konur, relay dalina girildikten sonra DEGIL: service
// worker her await'te olebilir ve bayraksiz kalan bir kayit kurtarmanin gorus alanina
// HIC girmez.
const tonTxMeta = (base, relayMode) => (relayMode ? { ...base, [TON_RELAY_TX_FLAG]: true } : base)

// Acik anahtarin TEK yazimi. Iki yerde uretiliyor - onizleme teklifi (TON_FEE_IDENTITY,
// arayuze giden) ve gercek gonderim (tonRelayExecute, dogrulamaya giden) - ve ikisi
// AYRISIRSA sunucunun donderdigi feeAuth.tonPublicKey biriyle eslesir otekiyle
// eslesmez: dogrulama V6 (TON_QUOTE_PUBKEY_MISMATCH) duser ve kullanici fiyati GORDUGU
// bir gonderimde "govde dogrulanamadi" alir.
const tonPublicKeyHex = (keyPair) => '0x' + Buffer.from(keyPair.publicKey).toString('hex')

// IKINCI KEZ ODETMEME KAPISININ SELF-PAY YARISI (tasarim bolum 6: "Ikinci kez
// odetmeme kapisi MODDAN BAGIMSIZ: cozulmemis makbuz varken hem relay hem
// self-pay yolu kapanir").
//
// Kapinin relay yarisi tonFeeRelayer.js'in 4. adiminda (executeTonViaRelayer)
// zaten vardi; self-pay yarisi HIC KURULMAMISTI ve boslugun bedeli tam olarak
// tasarimin adini koydugu kayip:
//
//   relay ucreti tahsil eder -> yanit kaybolur (ag hatasi; esem 'keep', makbuz
//   CANLI kalir) -> islem karti 'error' yazilir ve hasPendingTonTx yalniz
//   'queued'/'processing' saydigi icin ARTIK ENGELLEMEZ -> kullanici tekrar
//   dener -> deneme self-pay'e duserse (not ekledi ya da /status kapandi)
//   sendTon/sendJetton/sendTonSwap SEQNO'YU ILERLETIR ve makbuzdaki payloadBoc
//   (belirli bir seqno'ya KILITLI) KALICI OLARAK olur.
//
// Sonuc: ucret alinmis, islem hicbir zaman gonderilmemis, geri donusu YOK -
// ucret iade edilmiyor. Kilidin cikisi TTL degil `deadline`dir (saniyeler-
// dakikalar; bkz. hasUnsettledTonFee) - tam da kullaniciyi kalici kilitlememek
// icin.
//
// KAPSAM: native (sendTonInternal), jetton (sendJettonInternal) VE takas
// (tonSwapExecute) self-pay kollarinin UCU DE.
//
// TON TAKASI (tonSwapExecute) ONCE DISARIDA birakilmisti: kolun ortak hata
// yakalayicisi (`swap`, EVM ile PAYLASILAN) `error.message`i HAM yaziyor, yani
// kullanici islem kartinda "TON_RELAY_PENDING_SETTLEMENT" dizesini gorurdu.
// Inceleme bunun engel OLMADIGINI gosterdi: ayni kart zaten TON_SWAP_* kodlarini
// (tonSwap.js) ham yaziyor - kapi yeni bir kusur sinifi ACMAZ, var olana katilir.
// Kapi tonSwapExecute icinde KENDI govdesinde kurulur ve firlatmadan once
// tonSendErrorCode ile normalize edilir; ortak yakalayici (txErrorFromException)
// onu KOD olarak taniyip karta oyle yazar ve ekran cevirir (bkz. tonSwapExecute
// govdesindeki not).
async function assertNoUnsettledTonFee() {
  const settlements = await loadAllTonSettlements()
  if (hasUnsettledTonFee(settlements)) throw new Error('TON_RELAY_PENDING_SETTLEMENT')
}

/**
 * Relay yolunun ORTAK govdesi - native TON ve jetton kollari AYNI fonksiyonu cagirir;
 * aralarindaki tek fark `actions` ve onu cagiran kurar.
 *
 * @param {object} args
 * @param {object} args.wallet  ZATEN ACILMIS (client.open) W5 sozlesmesi - taze seqno
 *   buradan okunur; self-pay yolunun kullandigi AYNI cagri (`getSeqno`).
 * @param {string} args.tonWallet  gonderenin W5 adresi (friendly)
 * @param {object} args.meta  islem kaydinin meta'si (relay bayragini TASIR)
 * @param {Function} [args.onSubmit]  imzali govde makbuza indiginde (gonderilmis sayilir)
 */
async function tonRelayExecute({ account, keyPair, wallet, tonWallet, actions, approvedAtsFee, txId, meta, onSubmit }) {
  // 1. TAZE seqno - ZINCIRDEN, onbellekten degil.
  const seqno = await wallet.getSeqno()

  const { vaults } = await chrome.storage.local.get('vaults')

  const out = await executeTonViaRelayer({
    account,
    vaults,
    actions,
    intent: {
      tonWallet,
      tonPublicKey: tonPublicKeyHex(keyPair),
      seqno,
      // Dogrulamanin (V11) deadline penceresini olctugu an. saniye - feeAuth.deadline
      // ile AYNI birim.
      now: Math.floor(Date.now() / 1000),
    },
    approvedAtsFee,
    txId,
    onSubmit,
    signers: {
      // IMZA A (ed25519): HAM BAYT alir, HAM BAYT doner - hex'e cevirmek
      // tonFeeRelayer'in isi ve orada TEK yerde yapiliyor.
      tonSign: async (bytes) => sign(Buffer.from(bytes), keyPair.secretKey),
      // IMZA B (secp256k1/BSC): kasa yalnizca imza suresince acilir ve anahtar bu
      // fonksiyonun kapsami disina CIKMAZ. TON'a KILITLI bir hesapta buraya HIC
      // gelinmez - tonFeeRelayer'in 3. kapisi (evmVaultResolvable) ondan once
      // TON_RELAY_NO_EVM_VAULT firlatir.
      evmSignTypedData: async (domain, types, value) => {
        const evmWallet = await createWalletInstance(account, null)
        return await evmWallet.signTypedData(domain, types, value)
      },
    },
  })

  // SIRA PAZARLIK DISI: ONCE ISLEM DURUMU, SONRA MAKBUZUN SILINMESI.
  //
  // Ters sirada service worker tam aradan olurse islem 'processing'te MAKBUZSUZ
  // kalir - bu, yetim taramasinin (tonFeeRecovery.js:scanOrphanTxs) imzasinin ta
  // kendisidir ve ucreti GERCEKTEN alinmis bir islemi "ucret alinmadi" diye
  // etiketler. Bayat bir makbuz kurtarilabilir (kurtarma zincirden dogrulayip
  // siler); yanlis etiketlenmis bir islem YALANDIR ve 'unresolved' terminal oldugu
  // icin DUZELMEZ.
  //
  // 'sent' DISINDA hicbir sey yazilmaz: bos/null bir 2xx govdesi GERCEKTEN
  // belirsizdir (tonFeeRelayer'in asimetrik risk kurali) - kart 'processing'te
  // kalir, makbuz durur ve karari kurtarma verir.
  //
  // YAZILAN DEGER 'processing', 'success' DEGIL (inceleme turu 1 hakemligi).
  // /relay'in DOLU bir govde donmesi "RELAYER KABUL ETTI" demektir - "ZINCIR
  // ISLEDI" demek DEGIL. Self-pay yolu 'success'i ancak waitForSeqno seqno'nun
  // ILERLEDIGINI gordukten sonra yaziyor; relay yolunun DAHA ZAYIF bir sinyalle
  // ayni sonucu yazmasi, zincirde reddedilen bir transferi (orn. bakiye yarista
  // dustu) "gonderildi" diye gosterirdi. Onay asagida AYNI standarttan gecer.
  //
  // MAKBUZ yine de SILINIR: makbuzun isi UCRETI yeniden denemek ve /relay govde
  // donduyse ucret ARTIK KESINLESMISTIR. Onayi beklemek icin saklamak, SW olum
  // penceresini hicbir sey kazanmadan genisletirdi - islem DURUMU ayri bir soru.
  if (out?.status === 'sent') {
    // BAYRAK BURADA DUSURULUR. Yetim taramasinin sordugu soru "makbuz yazilmadan
    // mi olduk" - relay KABUL EDIP makbuzu BILEREK sildikten sonra o cikarim ARTIK
    // YANLIS. Bayrak birakilsaydi, waitForSeqno'nun 45 sn icinde dogrulayamadigi
    // her gonderim 10 dakika sonra "islem baslatilamadi, ucret alinmadi" diye
    // etiketlenirdi: tam da bu gorevin onlemek icin var oldugu yalan, bu kez
    // kurtarmanin kendi agzindan.
    const sentMeta = { ...meta, [TON_RELAY_TX_FLAG]: false }
    await updateTxStatus(txId, 'processing', sentMeta)
    await clearTonSettlement(out.settlementKey)

    // ONAY: self-pay yolunun KULLANDIGI AYNI cagri ve AYNI kural. `false`
    // "BASARISIZ" DEGIL, "sure icinde dogrulanamadi" demektir - 'error' yazmak
    // kullaniciyi tekrar gondermeye iter. BEKLENMEZ: kullanici arayuze hemen
    // doner (self-pay yolundaki ayni desen).
    waitForSeqno({ contract: wallet, previous: seqno })
      .then((confirmed) => updateTxStatus(txId, confirmed ? 'success' : 'processing', sentMeta))
      .catch(() => updateTxStatus(txId, 'processing', sentMeta))
  }
  return out
}

// Ucret KARTININ (Task 8) tutar gosterebilmesi icin /quote'a `tonPublicKey` gerekir
// ve o deger yalnizca KASADAN cikar. Bilesen kasaya erisemez - erisMEMELI de: onizleme
// kilitli cuzdanda da calisabilmeli ve bir arayuz bileseninin sifre cozmesi icin hicbir
// sebep yok. Bu mesaj kasadan YALNIZCA ACIK anahtari cikarir; ozel anahtar bu
// fonksiyonun kapsami disina HIC cikmaz.
//
// Cuzdan kilitliyse createTonKeyPair firlatir ve `success:false` doner - kart o zaman
// tutarsiz kalir (bolge kapisi yine calisir), ki dogru davranis budur.
async function tonFeeIdentity(message, sender, sendResponse) {
  try {
    const data = message.message || {}
    const testnet = Number(data.chainId) === TON_TESTNET_ID
    const account = await resolveAccount(data)
    const { keyPair, friendly } = await createTonKeyPair(account, { testnet })
    // `evmCapable` arayuzun relay SECENEGINI hic gostermemesi icin: TON'a kilitli
    // hesapta ATS'i BSC'de imzalayacak anahtar YOK ve bunu gonderim aninda
    // soylemek kullaniciyi cikmaza sokuyordu (ekranda donebilecegi bir secenek
    // yok - mod bolgeden turuyor). Yuklem tonFeeRelayer'in KENDI kapisiyla AYNI
    // fonksiyon; kopyalansaydi ikisi ayrisir ve secenek yine gosterilirdi.
    const { vaults } = await chrome.storage.local.get('vaults')
    sendResponse({
      success: true,
      tonPublicKey: tonPublicKeyHex(keyPair),
      tonWallet: friendly,
      evmCapable: evmVaultResolvable(vaults, account),
    })
  } catch (error) {
    console.error('[ton] ucret kimligi cozulemedi:', error?.message)
    sendResponse({ success: false, error: tonSendErrorCode(error) })
  }
}

// TonConnect onay ekraninin (Task 9+) TEK kimlik kaynagi.
//
// TON_FEE_IDENTITY YENIDEN KULLANILMAZ: o akisin adi ve govdesi ucret
// onizlemesine ait, yalniz ACIK anahtari (hex) ve friendly (UQ/EQ) adresi
// donuyor. TonConnect'in ton_addr yaniti ise RAW adres (0:<hex>), hex
// publicKey VE henuz zincirlenmemis cuzdanlar icin walletStateInit ister --
// bugun hicbiri disari cikmiyor.
//
// Turetme AYNI YOLDAN gecer (createTonKeyPair -> tonIdentityForAccount, bu
// dosyanin TEK turetme bogazi): ikinci bir anahtar turetme yolu ACILMAZ. TEK
// W5 cuzdan fabrikasi da AYNI (walletFromKeyPair -> tonAccount.js:tonWalletContract)
// -- ayri bir kurulum, kullaniciya gosterilen adresle imzalayan sozlesmenin
// zamanla birbirinden SAPMASINA yol acardi (tonSend.js'teki ayni gerekce).
//
// Bu aksiyon INTERNAL_ACTIONS'ta (messageGate.js), DAPP_METHODS'ta DEGIL:
// kasayi acar, bir web sayfasi bunu asla dogrudan cagirabilmemeli.
async function tonConnectIdentity(message, sender, sendResponse) {
  try {
    const data = message.message || {}
    const testnet = Number(data.chainId) === TON_TESTNET_ID
    const account = await resolveAccount(data)
    const { keyPair } = await createTonKeyPair(account, { testnet })

    const contract = walletFromKeyPair(keyPair, testnet)
    // walletStateInit: henuz zincirlenmemis (seqno=0) bir cuzdan icin dapp'in
    // ilk islemi kurabilmesi icin sarttir -- StateInit'i BOC'a saran TEK bicim
    // (@ton/core storeStateInit), elle hucre kurmak degil.
    const stateInit = beginCell().store(storeStateInit(contract.init)).endCell()

    sendResponse({
      success: true,
      address: contract.address.toRawString(),
      publicKey: Buffer.from(keyPair.publicKey).toString('hex'),
      walletStateInit: stateInit.toBoc().toString('base64'),
    })
  } catch (error) {
    console.error('[ton] tonconnect kimligi cozulemedi:', error?.message)
    sendResponse({ success: false, error: tonSendErrorCode(error) })
  }
}

async function sendTonInternal(message, sender, sendResponse) {
  const { chainId, amount, to, comment, apiBase, payWithTonFee, approvedAtsFee } = message.message
  const txId = uniqueKey()
  // Relay modu ARAYUZDEN gelir (kullanici ucret kartini gordu ve onayladi) ama
  // BAGLAYICI DEGILDIR: bolge, EVM kasasi ve cozulmemis makbuz kapilarinin hepsi
  // executeTonViaRelayer'in icinde, sunucunun TAZE /status yanitiyla yeniden olculur.
  // Buradaki bayrak yalnizca "hangi yol" sorusunu cevaplar, yetki vermez.
  const relayMode = payWithTonFee === true
  // Sembol SABIT 'GRAM': ekranin geri kalani (Home.vue, ConfirmTransaction.vue,
  // supported_chains.json) TON'un yerel parasini boyle yaziyor; kartin 'TON'
  // yazmasi kullaniciya iki ayri varlik varmis gibi gorunurdu.
  const meta = tonTxMeta({
    chainId, amount, type: 'Transaction', symbol: 'GRAM',
    ...(to ? { recipient: to } : {}),
  }, relayMode)
  updateTxStatus(txId, 'queued', meta)

  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      try {
        if (!isTon(chainId)) throw new Error('Unsupported chain')

        // Bekleyen TON islemi varken ikinciye izin YOK: ayni seqno ile gonderilen
        // ikinci islem sessizce duser, kullanici tekrar gonderir ve deger iki kez gider.
        // KENDI KAYDIMIZ HARIC - jetton yolundaki (sendJettonInternal) ayni gerekce:
        // yukaridaki `updateTxStatus(txId, 'queued', ...)` bu islemi listeye yaziyor
        // ve 'queued' bekleyen sayiliyor. Bugun kapiya takilmiyoruz cunku
        // updateTxStatus await edilmiyor ve yazma genelde bu okumadan sonra iniyor -
        // yani dogru davranis bir YARISA bagli. Kimligi suzmek yarisi kaldirir;
        // eledigimiz kayit henuz gonderilmemis olan, tam su an kurdugumuz islem.
        const { current_transactions } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
        if (hasPendingTonTx((current_transactions || []).filter((t) => t?.id !== txId))) {
          throw new Error('TON_TX_ALREADY_PENDING')
        }

        updateTxStatus(txId, 'processing', meta)

        const testnet = Number(chainId) === TON_TESTNET_ID
        const account = await resolveAccount(message.message)
        const { keyPair } = await createTonKeyPair(account, { testnet })

        const client = getTonClient(apiBase)

        if (relayMode) {
          // YORUM KAPISI KALDIRILDI (2026-09-14) ve yerine DOGRULAMA kondu.
          //
          // Kapinin dayandigi varsayim -- "sunucunun eylem sozlesmesinde yorum
          // alani yok" -- olculdu ve YANLIS cikti: `kind:'ton'` ilk gunden beri
          // `comment` tasiyor. Kisit bizim tarafimizdaydi.
          //
          // Alani acmak TEK BASINA yetmezdi: yorumlu bir govde tonQuoteVerify'da
          // parseJettonBody'ye dusuyor ve TON_PAYLOAD_BODY_UNVERIFIED ile
          // kapaniyordu. Ayni commit'te V5'e yorum dali eklendi ve karsilastirma
          // HASH uzerinden yapiliyor -- yani not sessizce DUSURULEMEZ de,
          // DEGISTIRILEMEZ de. Jetton kolu (asagida) kapali KALIR: JETTON_ACTION_KEYS
          // yorum tasimaz, yani orada dogrulanamaz bir alan olurdu.
          //
          // Alici + miktar dogrulamasi self-pay ile AYNI fonksiyondan gecer
          // (buildTonTransfer): relay yolu sendTon'u atladigi icin bu kapi burada
          // TEKRAR kurulmali - gecersiz bir adres ya da nanoton'a yuvarlandiginda
          // sifirlanan bir miktar icin ucret odemek kabul edilemez. Kapiyi
          // KOPYALAMIYORUZ, AYNISINI cagiriyoruz; iki ayri kopya kacinilmaz sekilde
          // ayrisirdi. `comment` artik OLDUGU GIBI gecer -- once bilerek `''`
          // veriliyordu, cunku notun gidecegi bir yer yoktu.
          const transfer = buildTonTransfer({ to, amount, comment, testnet })

          const contract = walletFromKeyPair(keyPair, testnet)
          const address = contract.address.toString({ bounceable: false, testOnly: testnet })

          const relayOut = await tonRelayExecute({
            account, keyPair, wallet: client.open(contract), tonWallet: address,
            approvedAtsFee, txId, meta,
            // `comment` NIYETIN parcasidir: quoteAction onu /quote'a tasir ve
            // tonQuoteVerify sunucunun kurdugu govdeyi bu dizeden yeniden kurulan
            // hucrenin hash'iyle karsilastirir. Bos/bosluk-yorum quoteAction'da
            // ayiklanir, burada ikinci bir normalizasyon YAPILMAZ.
            actions: [{ kind: 'ton', to: transfer.to, amountNano: transfer.value.toString(), comment }],
          })

          // Kart durumunu tonRelayExecute yazdi (ya da BILEREK yazmadi - belirsiz
          // yanitta kurtarma karar verir). Burada seqno DONDURULMEZ: govdeyi biz
          // yayinlamadik, bekleyecek bir seqno degisimimiz de yok.
          if (relayOut?.status === 'sent') countAnalytics('transfer', chainId)
          resolve({ success: true, address })
          return
        }

        // SELF-PAY YOLUNUN MAKBUZ KAPISI - gonderimden ONCE (bkz.
        // assertNoUnsettledTonFee). Buradan sonrasi seqno'yu ilerletir ve
        // cozulmemis bir makbuzun saklanan govdesini kalici olarak oldurur.
        await assertNoUnsettledTonFee()

        const { seqno, address } = await sendTon({ client, keyPair, to, amount, comment, testnet })

        // TON'da islem hash'i gonderim aninda ELDE DEGIL. seqno degisimi, islemin
        // cuzdan sozlesmesince islendiginin kanitidir; kart bunu bekler.
        countAnalytics('transfer', chainId)
        resolve({ success: true, seqno, address })

        // seqno izleme kuyrugu BLOKE ETMEZ: kullanici arayuze hemen doner.
        const wallet = client.open(walletFromKeyPair(keyPair, testnet))
        waitForSeqno({ contract: wallet, previous: seqno })
          .then((confirmed) => {
            // `false` "BASARISIZ" DEGIL, "sure icinde dogrulanamadi" demektir. Islem
            // zincire gitmis olabilir; 'error' yazmak kullaniciyi tekrar gondermeye
            // iter ve deger iki kez gidebilir. Bu yuzden 'processing'de birakilir.
            updateTxStatus(txId, confirmed ? 'success' : 'processing', meta)
          })
          .catch(() => {
            updateTxStatus(txId, 'processing', meta)
          })
      } catch (error) {
        // HAM hatayi HER ZAMAN yaz: kullaniciya gosterilen metin asagida GENELLESTIRILIYOR,
        // teshis icin ham kod/mesaj yalnizca burada kalir.
        console.error('[ton] gonderim basarisiz:', { chainId, message: error?.message }, error)

        // Eslenmemis hicbir kod HAM gecmesin: kullanici "TON_SEED_INVALID" gibi bir
        // teknik kod gormemeli. Bilinmeyen bir hata icin GENEL ama anlasilir bir
        // yedek mesaj kullanilir; ham error.message yalnizca yukaridaki console.error'da kalir.
        const errorCode = tonSendErrorCode(error)
        // Bekleme/kilit kapilari gonderim denemesi degil: sayilmaz. Ham mesaja da bakilir,
        // cunku eslenmeyen kod (WALLET_LOCKED) errorCode'a TON_SEND_FAILED olarak duser.
        // createTonKeyPair'in kilit cumlesi ve 'Unsupported chain' isUncountedGateFailure'da (spec 7c).
        if (!TON_UNCOUNTED_FAILURES.has(error?.message) && !TON_UNCOUNTED_FAILURES.has(errorCode) && !isUncountedGateFailure(error)) countAnalyticsFailure('transfer')

        updateTxStatus(txId, 'error', { ...meta, ...txErrorMeta(errorCode) })
        reject({ success: false, error: errorCode })
      }
    })
    processQueue()
  })

  promise.then(sendResponse).catch(sendResponse)
}

/**
 * TonConnect onay ekranindan gelen imzala-ve-yayinla.
 *
 * AYNI KUYRUK, AYNI KAPI: TON'da bekleyen bir islem varken ikincisi AYNI seqno ile
 * gonderilir ve sessizce duser. Dapp islemini ayri bir yola koymak, kullanicinin
 * bekleyen transferiyle carpistirir ve birini kaybettirirdi. sendTonInternal ile
 * AYNI kalip: kuyruk, updateTxStatus (queued->processing), hasPendingTonTx
 * (KENDI kaydi filtrelenerek), assertNoUnsettledTonFee, waitForSeqno.
 */
async function tonDappSend(message, sender, sendResponse) {
  const { messages, validUntil, apiBase, account: accountFromUi, from: approvedFrom,
          payWithTonFee, approvedAtsFee, dappHost, requestId, appRequestId } = message.message

  // B1: pencere hala BEKLEYEN bir dapp istegine bagli olmali. Ilk is ve senkron:
  // pencere degistiyse, SW yeniden basladiysa ya da dapp yanitlandiysa hicbir sey
  // turetilmez/imzalanmaz. Bagdan sonra pencere kapanisi dapp'e 4001 vermez;
  // yaniti bu fonksiyon verir (asagidaki then).
  const bagli = requestId !== undefined && requestId !== null
  if (bagli && !commitPendingRequest(requestId)) {
    // Bu deneme hicbir sey imzalamaz. Ama istek isleniyor ya da yanitlandiysa
    // BASKA bir deneme imzalamis/yayinlamis olabilir: GONE'dan ayri bir kod.
    const hata = pendingRequestState(requestId) === 'gone' ? 'TON_DAPP_REQUEST_GONE' : 'TON_DAPP_REQUEST_BUSY'
    sendResponse({ success: false, error: hata, terminal: true, code: null })
    return
  }

  const txId = uniqueKey()

  // sendTonInternal/sendJettonInternal ile AYNI desen ve AYNI varsayilan: bayrak
  // gelmezse SELF-PAY. Eski cagiranlar (ve bu alani hic gondermeyen testler)
  // davranis degistirmez.
  const relayMode = payWithTonFee === true

  // meta (chainId DAHIL) ve 'queued' yazmasi KUYRUGA GIRMEDEN ONCE kurulur -
  // sendTonInternal'daki AYNI sira. Aksi halde islem kuyrukta bekleyen BASKA bir
  // gorevin arkasinda kalirsa gecmis karti o bitene kadar hic gorunmez.
  //
  // BU BLOK KENDI try/catch'INE SAHIP (inceleme turu 2): `messages` bozuksa
  // (dizi degil, ya da amountNano BigInt'e cevrilemeyen bir deger tasiyorsa)
  // asagidaki reduce/BigInt cagirisi FIRLAR. Dispatcher tonDappSend'i .catch
  // OLMADAN cagiriyor (case "TON_DAPP_SEND": tonDappSend(...); return true), ve
  // buradaki firlatma KUYRUGA GIRMEDEN once oldugu icin asagidaki kuyruklu isin
  // catch'i buraya ERISMEZ - yakalanmazsa sendResponse HIC CAGRILMAZ ve dapp'in
  // istegi SESSIZCE, SONSUZA KADAR asilir kalir (Gorev 8'de zaman asimi
  // olmayan manifest indirmesiyle KAPATILAN acigin AYNISI).
  let meta
  let testnet
  try {
    const { currentNetwork } = await chrome.storage.local.get('currentNetwork')
    testnet = Number(currentNetwork?.chainId) === TON_TESTNET_ID
    // hasPendingTonTx meta.chainId'ye GERCEK bir TON kimligi (-239/-3) bekler
    // (bkz. tonPending.js:isTon) -- baska bir deger yazilirsa bu kayit kapinin
    // KENDISI icin GORUNMEZ olur ve bekleyen-islem korumasi sessizce delinir.
    const chainId = testnet ? TON_TESTNET_ID : TON_MAINNET_ID
    const amountNanoTotal = messages.reduce((sum, m) => sum + BigInt(m.amountNano), 0n)
    // ALICI IDDIASI YALNIZ KANITLANABILDIGI YERDE.
    //
    // `messages[0].address` cogu dapp isleminde ALICI DEGILDIR: jetton
    // transferinde kullanicinin KENDI jetton cuzdanidir (bir sozlesme), gercek
    // alici payload BOC'unun icinde durur ve burada cozulmuyor. stateInit de ayni
    // sey: dagitilacak bir sozlesmenin adresi. EVM tarafinda taninmayan cagrilar
    // icin ayni kapi zaten kapatildi (evmRecipient) -- iki yol ayni soruya ayni
    // cevabi vermeli. TOPLU gonderimde de tek adresi one cikarmak, geri kalan
    // mesajlari saklayip birini "alici" ilan etmek olurdu.
    //
    // Kart alicisiz de anlamli kalir: `dappHost` + `msgCount` "kim istedi, kac
    // islem" sorularini cevapliyor (TxIdentityLine.vue).
    const tekSade = messages.length === 1 && !messages[0]?.payload && !messages[0]?.stateInit
    // `msgCount` TEK mesajda da yazilir, yoksa gorunum tarafi "1 mi, 5 mi"
    // ayrimini hic kuramaz.
    //
    // `dappHost` arka planda BILINMIYOR: istek onay penceresinden geliyor, gonderen
    // sekmeden degil -- arayuz tasimazsa kart "hangi dapp" sorusunu cevaplayamaz.
    meta = tonTxMeta({
      chainId, amount: fromNano(amountNanoTotal), type: 'TonConnect', symbol: 'GRAM',
      ...(tekSade && messages[0]?.address ? { recipient: messages[0].address } : {}),
      msgCount: messages.length,
      ...(dappHost ? { dappHost } : {}),
    }, relayMode)
    updateTxStatus(txId, 'queued', meta)
  } catch (error) {
    console.error('[ton] dapp gonderimi kuyruga alinamadi:', error?.message, error)
    // Hicbir sey imzalanmadi: bag cozulur, Reddet/kapat eskisi gibi yanitlar.
    if (bagli) releasePendingRequest(requestId)
    sendResponse({ success: false, error: tonSendErrorCode(error), terminal: false, code: null })
    return
  }

  // GONDERIM SINIRI: imzali govde aga (self-pay) ya da makbuza (relay) cikti mi.
  // Ciktiktan sonraki her hata dapp'e kod 0 olur; once ise yeniden denenebilir.
  let gonderildi = false

  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      try {
        // Bekleyen TON islemi varken ikinciye izin YOK (sendTonInternal'daki AYNI
        // gerekce). KENDI KAYDIMIZ HARIC: yukaridaki updateTxStatus(txId, 'queued', ...)
        // bu islemi ZATEN listeye yaziyor ve 'queued' bekleyen sayiliyor.
        const { current_transactions } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
        if (hasPendingTonTx((current_transactions || []).filter((t) => t?.id !== txId))) {
          throw new Error('TON_TX_ALREADY_PENDING')
        }

        updateTxStatus(txId, 'processing', meta)

        const account = await resolveAccount({ account: accountFromUi })
        const { keyPair } = await createTonKeyPair(account, { testnet })

        // `walletFromKeyPair` ZATEN import edili ve sendTonInternal de onu kullaniyor.
        // Ikinci bir sozlesme kurma yolu acmak, iki yolun zamanla ayrisip FARKLI
        // adres uretmesi demekti (bkz. tonSend.js'teki ayni not).
        const contract = walletFromKeyPair(keyPair, testnet)

        // ONAYLANAN HESABA KILIT: onay ekraninda kullaniciya gosterilen `from`
        // (current_request.from, session.address) ile burada COZULEN anahtarin
        // adresi AYNI olmali. accountFromUi yanlis/eski bir hesaba (or.
        // resolveAccount'un active_account'a sessiz dusmesiyle) isaret ederse,
        // imzalayan cuzdan kullaniciya gosterilenden BASKA biri olurdu -
        // plumbing (current_request.accountKey) yalnizca kolaylik, GERCEK kilit
        // budur ve GURULTULU basarisiz olur.
        //
        // Address.parse(...).equals(...) KULLANILIR, duz dize karsilastirmasi
        // DEGIL (inceleme turu 2): Gorev 12 (onay ekrani) henuz yazilmadi ve
        // `from`u FRIENDLY (EQ.../UQ...) bicimde geri gonderebilir - o zaman
        // `toRawString()` ile dize karsilastirmasi HER MESRU gonderimi
        // reddederdi. Ayristirilamayan bir deger de (bos, bozuk) parse
        // FIRLATSA BILE GURULTULU sekilde reddedilir (asagidaki try/catch) -
        // sessizce gecmez, ACIK bir eslesmeye DUSER.
        let approvedAddress = null
        if (approvedFrom) {
          try {
            approvedAddress = Address.parse(String(approvedFrom).trim())
          } catch (e) {
            approvedAddress = null
          }
        }
        if (!approvedAddress || !approvedAddress.equals(contract.address)) {
          throw new Error('TON_DAPP_FROM_MISMATCH')
        }

        const client = getTonClient(apiBase)

        // SELF-PAY YOLUNUN MAKBUZ KAPISI - gonderimden ONCE (bkz.
        // assertNoUnsettledTonFee; sendTonInternal/sendJettonInternal/tonSwapExecute
        // ile AYNI kapi, AYNI fonksiyon). Buradan sonrasi seqno'yu ilerletir ve
        // cozulmemis bir makbuzun saklanan govdesini kalici olarak oldurur.
        await assertNoUnsettledTonFee()

        const wallet = client.open(contract)
        const seqno = await wallet.getSeqno()

        // TIMEOUT ONAY EKRANINDA GECEN SUREYI HESABA KATMAZ: Task 4'teki
        // validateSendTransactionRequest bunu istek ANINDA dogruladi, ama o an ile
        // burasi (IMZALAMA ani) arasinda kullanici dakikalarca bekletmis olabilir.
        if (validUntil !== undefined && validUntil !== null) {
          // signingMessage.storeUint(timeout, 32) UINT32'YE SIGMAYAN bir deger icin
          // dusuk seviyeli, kullaniciya anlamsiz bir hatayla patlar. Bir dapp
          // valid_until'i MILISANIYE olarak yollarsa (yaygin bir hata) deger 2^32'yi
          // asar; burada ONCEDEN reddedilir, storeUint'e HIC birakilmaz.
          if (!Number.isInteger(validUntil) || validUntil < 0 || validUntil > 0xFFFFFFFF) {
            throw new Error('TON_DAPP_VALID_UNTIL_INVALID')
          }
          if (validUntil <= Math.floor(Date.now() / 1000)) throw new Error('TON_DAPP_REQUEST_EXPIRED')
        }

        // --- RELAY KOLU (dapp islemi ATS ile odenir) ---------------------------
        //
        // Dapp mesajlari `kind:'raw'` ile ifade edilir; `ton`/`jetton` anlamsal
        // turleri opak bir yuku tasiyamaz. Eslemeyi belirleyen soru "bu TON KIMIN":
        //
        //   yuk VAR  -> `amount` hedef kontratin GAZIDIR, relayer fonlar ve bize ATS
        //               olarak fiyatlanir  =>  gasTonNano
        //   yuk YOK  -> `amount` kullanicinin KENDI parasidir  =>  amountNano
        //
        // Zincirde giden deger iki durumda da `amountNano + gasTonNano`, yani
        // dapp'in istedigi tutarin AYNISI. Yanlis alana yazmak, ya aliciya sifir
        // gondermek ya da rolecinin kullanicinin transferini odemesi demekti.
        //
        // `bounce` ise yukten DEGIL, dapp'in verdigi adresin bayragindan turer
        // (rpc.md: EQ -> true, UQ -> false). Bayraksiz (raw) adres
        // TON_ADDRESS_INVALID ile durur. Self-pay kolundaki (asagida) AYNI kural.
        if (relayMode) {
          // SON SAVUNMA. Asil eleme arayuzde (TonSendTx.vue) yapiliyor; burasi
          // arayuzun bayat/uydurulmus bir bayrak gondermesine karsi. `stateInit`
          // sunucuda zaten reddedilir - ama reddi ucretten ONCE, BURADA almak daha
          // ucuz ve hata mesaji da anlamli olur.
          if (messages.some((m) => m.stateInit)) throw new Error('TON_RELAY_UNSUPPORTED_ACTION')

          const actions = messages.map((m) => (m.payload
            ? { kind: 'raw', to: m.address, amountNano: '0', gasTonNano: String(m.amountNano), payloadBoc: m.payload, bounce: tonConnectBounce(m.address) }
            : { kind: 'raw', to: m.address, amountNano: String(m.amountNano), bounce: tonConnectBounce(m.address) }))

          const out = await tonRelayExecute({
            account, keyPair, wallet, tonWallet: contract.address.toString({ bounceable: false, testOnly: testnet }),
            actions, approvedAtsFee, txId, meta,
            onSubmit: () => { gonderildi = true },
          })

          // TonConnect'in yaniti IMZALI EXTERNAL MESAJIN BOC'u olmak ZORUNDA; dapp
          // onu hash'leyip islemi zincirde ariyor. Relay yolunda o mesaji ROLECI
          // yayinlar, yani BOC yalnizca sunucudan gelebilir. Gelmezse UYDURMAYIZ:
          // uydurma bir BOC dapp'i sonsuza kadar "bekliyor"da birakir (EVM tarafinda
          // userOpHash ile yasanan ve 9b5ac33'te kapatilan AYNI tuzak). Bunun yerine
          // gurultulu basarisizlik - ve mesaj islemin GONDERILDIGINI soyler, cunku
          // soyluyor.
          if (!out?.externalBoc) throw new Error('TON_DAPP_RELAY_NO_BOC')

          resolve({ success: true, boc: out.externalBoc })
          return
        }

        const internals = messages.map((m) => internal({
          to: Address.parse(m.address),
          value: BigInt(m.amountNano),
          // Bounce adresin bayragindan (EQ true, UQ false; rpc.md), yukten degil -
          // relay koluyla AYNI kural. Raw adres TON_ADDRESS_INVALID ile durur.
          bounce: tonConnectBounce(m.address),
          // payload/stateInit dapp'ten HAM BOC olarak geliyor ve BU KATMAN ONU
          // COZMEZ; oldugu gibi aktarilir (tasarim belgesi §5.2).
          body: m.payload ? Cell.fromBase64(m.payload) : undefined,
          init: m.stateInit ? loadStateInit(Cell.fromBase64(m.stateInit).beginParse()) : undefined,
        }))

        const body = contract.createTransfer({
          seqno,
          secretKey: keyPair.secretKey,
          // tonSend.js:SEND_MODE ile AYNI deger: ucret gonderilen tutardan AYRI
          // odenir ve tekil mesaj hatasi butun transferi geri almaz.
          sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
          messages: internals,
          timeout: validUntil ?? undefined,
        })

        // DONEN BOC ile YAYINLANAN mesaj AYNI `init` kararini kullanmali. TonClient'in
        // provider.external'i init'i seqno===0'a degil, ZINCIRDEN OKUNAN
        // isContractDeployed'a bakarak ekler (bkz. @ton/ton TonClient.js
        // createProvider().external). seqno===0 ile karar verilseydi, seqno'su
        // hala 0 olan ama BASKA bir yoldan coktan dagitilmis bir cuzdanda BOC'a
        // init eklenir, gercek yayina EKLENMEZ - iki mesajin hash'i FARKLILASIR
        // ve dapp elindeki BOC ile kendi islemini takip edemez.
        const deployed = await client.isContractDeployed(contract.address)
        const ext = external({ to: contract.address, init: deployed ? undefined : contract.init, body })
        const bocBytes = beginCell().store(storeMessage(ext)).endCell().toBoc()
        const boc = bocBytes.toString('base64')

        // seqno izleme kuyrugu BLOKE ETMEZ (sendTonInternal'daki AYNI desen): kart
        // durumunu arka planda kendi gunceller. Basari ve belirsiz yayin AYNI izleme.
        const seqnoyuIzle = () => waitForSeqno({ contract: wallet, previous: seqno })
          .then((confirmed) => updateTxStatus(txId, confirmed ? 'success' : 'processing', meta))
          .catch(() => updateTxStatus(txId, 'processing', meta))

        // YAYIN dapp'e donen BOC'un AYNI baytlaridir ve TEK ag cagrisidir
        // (sendFile -> sendBoc). wallet.send KULLANILMAZ: provider.external
        // yayindan ONCE zincirden okur (isContractDeployed) ve init'e ikinci kez
        // karar verir; o okumanin hatasi asagidaki belirsiz dala duserdi.
        //
        // Bayrak cagridan ONCE: hata kabulden sonra da gelebilir (zaman asimi),
        // ihtiyatli taraf "gitmis olabilir"dir.
        gonderildi = true
        try {
          await client.sendFile(bocBytes)
        } catch (error) {
          // 4xx: proxy istegi reddetti, toncenter'a iletilmedi. Yayin yok: dis
          // catch karti 'error' yazar, yanit yeniden denenebilir.
          if (tonBroadcastRefused(error)) {
            gonderildi = false
            throw error
          }
          // BELIRSIZ YAYIN: kart 'error' YAZILMAZ. 'error' bekleyen-islem kapisini
          // (hasPendingTonTx) acar; tekrar denenen istek seqno+1 imzalar ve ilk mesaj
          // sonradan inerse IKI transfer de isler. Kart 'processing' kalir, seqno
          // izlenir; dapp/ekran yine kod 0 ("islenmis olabilir") alir.
          console.error('[ton] dapp yayini belirsiz:', error?.message, error)
          updateTxStatus(txId, 'processing', meta)
          seqnoyuIzle()
          reject({ success: false, error: tonSendErrorCode(error) })
          return
        }

        // Dapp BOC bekliyor, islem hash'i DEGIL: hash dondurmek dapp'in yaniti
        // ayristirmasini bozar (tasarim belgesi §3.1).
        resolve({ success: true, boc })
        seqnoyuIzle()
      } catch (error) {
        console.error('[ton] dapp gonderimi basarisiz:', error?.message, error)
        const errorCode = tonSendErrorCode(error)
        updateTxStatus(txId, 'error', { ...meta, ...txErrorMeta(errorCode) })
        reject({ success: false, error: errorCode })
      }
    })
    processQueue()
  })

  // DAPP'IN YANITI BURADA (B1). Pencere kapanmis ya da baska bir istekle
  // degismis olsa bile BOC/hata dapp'e ulasir. Hata TonConnect govdesi olarak
  // SONUC kanalindan gider: tasima hatasi (4001 disi) tonInjected'de 0'a
  // duserdi ve kod 1 kaybolurdu. Ekranin yaniti her yolda TAM BIR KEZ gider.
  const ekranaYanit = (yanit) => {
    try { sendResponse(yanit) } catch (e) { console.error('[ton] dapp gonderim yaniti iletilemedi:', e?.message) }
  }
  promise.then(
    async (res) => {
      try {
        if (bagli) await answerPendingRequest(requestId, { result: res.boc, id: appRequestId })
      } catch (e) {
        console.error('[ton] dapp e BOC iletilemedi:', e?.message)
      }
      ekranaYanit(res)
    },
    async (res) => {
      const sinif = tonDappSendFailure(res?.error, { sent: gonderildi })
      try {
        if (bagli) {
          // Terminal: dapp yanitlanir, pencere hatayi gostermek icin acik kalir.
          // Degilse hicbir imza cikmadi: bag cozulur, kullanici tekrar dener ya da reddeder.
          if (sinif.terminal) {
            await answerPendingRequest(requestId, sendError(sinif.code, sinif.message, appRequestId), {
              keepWindow: true, outcome: { error: res?.error, code: sinif.code },
            })
          } else {
            releasePendingRequest(requestId)
          }
        }
      } catch (e) {
        console.error('[ton] dapp e hata iletilemedi:', e?.message)
      }
      ekranaYanit({ ...res, terminal: sinif.terminal, code: sinif.code })
    },
  )
}

/**
 * TonConnect imzalari: `ton_proof` (baglanti kaniti) ve `signData`.
 *
 * IKI MOD TEK ISLEYICIDE, AMA ORTAK GOVDE YOK: her mod, imzalanacak digest'i
 * KENDI saf katmanindan (tonProofMessage / tonSignDataSchemes) baslayarak KENDI
 * BASINA kurar. Govdeyi birlestirmek, bir modda alinan imzanin otekinde tekrar
 * kullanilabilmesi demekti.
 */
async function tonDappSign(message, sender, sendResponse) {
  // B1.5: catch'in dapp'e yanit verebilmesi icin try DISINDA okunur.
  const { requestId, appRequestId, mode } = message?.message || {}
  const bagli = requestId !== undefined && requestId !== null
  try {
    // Pencere hala bekleyen bir dapp istegine bagli olmali; degilse (degisti, SW
    // yeniden basladi, dapp yanitlandi) hicbir sey turetilmez/imzalanmaz.
    if (bagli && !isPendingRequestOpen(requestId)) throw new Error('TON_DAPP_REQUEST_GONE')

    const { domain, payload, proofPayload, account: accountFromUi, from: approvedFrom } = message.message

    const { currentNetwork } = await chrome.storage.local.get('currentNetwork')
    const testnet = Number(currentNetwork?.chainId) === TON_TESTNET_ID

    const account = await resolveAccount({ account: accountFromUi })
    const { keyPair, address } = await createTonKeyPair(account, { testnet })

    // ONAYLANAN HESABA KILIT (kapsam genislemesi, gorev 13 kontrolor karari):
    // tonDappSend'deki AYNI assertion (yukarida, ayni Address.parse(...).equals(...)
    // teknigi) burada YOKTU -- COZULEN adres imzaya (addressHash/workChain)
    // DOGRUDAN gomuluyor ve dapp'e "address" olarak GERI bildiriliyordu, ama
    // hicbir yer bunu onay ekraninda gosterilen `from` ile KARSILASTIRMIYORDU.
    // Sonuc: hesap cozumu yanlis bir hesaba duserse (orn. resolveAccount'un
    // active_account'a sessiz dusmesiyle) imza BASKA bir adrese baglanir, ekran
    // ise dapp'e BASKA bir adres bildirmis olurdu -- dogrulama sessizce basarisiz
    // olur, hicbir yerde iz kalmaz.
    //
    // `from` VERILMISSE (kosullu -- proof/signData'nin ESKI cagirani `from`
    // gondermeyebilir) GURULTULU sekilde reddedilir; VERILMEZSE eski davranis
    // KORUNUR, boylece bu degisiklik hicbir mevcut cagiriciyi BOZMAZ.
    if (approvedFrom) {
      let approvedAddress = null
      try {
        approvedAddress = Address.parse(String(approvedFrom).trim())
      } catch (e) {
        approvedAddress = null
      }
      if (!approvedAddress || !approvedAddress.equals(address)) {
        throw new Error('TON_DAPP_FROM_MISMATCH')
      }
    }

    const timestamp = Math.floor(Date.now() / 1000)
    const addressHash = new Uint8Array(address.hash)

    let finalDigest
    if (mode === 'proof') {
      // ton_proof CIFT sha256 ister (protokolun tanimi): once mesaj govdesi
      // hash'lenir, tonProofSignInput o hash'i saran ikinci bir govde kurar,
      // O govde de AYRICA hash'lenip imzalanan budur.
      const msg = buildTonProofMessage({
        workchain: address.workChain,
        addressHash,
        domain,
        timestamp,
        payload: proofPayload ?? '',
      })
      const msgHash = new Uint8Array(await crypto.subtle.digest('SHA-256', msg))
      const signInput = tonProofSignInput(msgHash)
      finalDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', signInput))
    } else {
      // signData: saf katman `prehashed` ile HANGISI oldugunu SOYLUYOR (bkz.
      // tonSignDataSchemes.js basligindaki dogrulama notu) -- text/binary icin
      // `bytes` bir ON-GORUNTU (biz sha256'lariz), cell icin ZATEN NIHAI TVM
      // hash'i (dokunmadan imzalariz). KOSULSUZ hash burada YANLIS: cell icin
      // ikinci bir sha256 uygulamak, hicbir dapp backend'inin dogrulayamayacagi
      // bir imza uretir -- ne cuzdanda ne dapp'te goze CARPAR, kullanici sadece
      // ilerleyemez.
      const built = buildSignDataInput(payload, { workchain: address.workChain, addressHash, domain, timestamp })
      // Kurucunun her hatasi BAD_REQUEST: dapp'e kod 1 donmesi icin isaretlenir.
      if (!built.ok) throw Object.assign(new Error(built.message), { tonConnectCode: built.code })
      finalDigest = built.prehashed
        ? built.bytes
        : new Uint8Array(await crypto.subtle.digest('SHA-256', built.bytes))
    }

    const signature = sign(Buffer.from(finalDigest), Buffer.from(keyPair.secretKey))

    // TIMESTAMP YANITA GIRER: dapp imzayi dogrularken AYNI damgayla mesaji
    // yeniden kurar. Donmezse dogrulama HEP basarisiz olur ve sebebi hicbir
    // yerde gorunmez.
    sendResponse({ success: true, signature: Buffer.from(signature).toString('base64'), timestamp })
  } catch (e) {
    // sendResponse HER YOLDA (basari/hata) TAM OLARAK BIR KEZ cagrilir -- burada
    // atlanirsa dapp'in promise'i sessizce sonsuza kadar askida kalir.
    //
    // FIX ROUND 1 (kontrolor incelemesi): burasi ONCEDEN yalniz TON_DAPP_FROM_MISMATCH'i
    // cevirip GERI KALAN HER SEYI (createTonKeyPair/resolveAccount zincirinin
    // firlattigi HAM token'lar -- ACCOUNT_VAULT_NOT_FOUND, TON_VAULT_NOT_FOUND,
    // TON_SECRET_KIND_INVALID, TON_SECRET_KIND_MISMATCH, TON_SECRET_MISSING vb.)
    // OLDUGU GIBI geciriyordu. Iki ekran de (TonSignData.vue, TonConnectApprove.vue)
    // res.error'i OLDUGU GIBI ekrana basiyor -- yani kullanici TON kasasi eksikse
    // literal "TON_VAULT_NOT_FOUND" METNINI goruyordu. Bu token'larin HEPSI icin
    // TON_SEND_ERRORS'ta ZATEN kullanilmayan bir karsilik vardi.
    //
    // CEVIRI ARTIK EKRANDA: ham kod oldugu gibi gonderilir, ekran onu
    // utils/ton/tonSendErrors.js ile cevirir. `tonSendErrorCode` KASITLI
    // KULLANILMADI: onun yedegi ('TON_SEND_FAILED' -> "Islem gonderilemedi...") bir
    // GONDERIM metni, bu ise bir IMZA yolu -- yanlis okurdu. Ham kodun GECMESI de
    // KORUNUR: tabloda karsiligi olmayan (yeni/beklenmeyen) bir kod GIZLENMEZ,
    // ekran onu ham haliyle basar (sessizce kaybolmaktan iyidir).
    //
    // B1.5: imza YEREL, yeniden denemenin kazandiracagi bir sey yok. Dapp HEMEN
    // yanitlanir (signData: {error,id}; ton_proof: connect_error) ve pencere
    // hatayi gostermek icin acik kalir. Bagi kopmus istege yanit verilmez.
    if (e?.message === 'TON_DAPP_REQUEST_GONE') {
      sendResponse({ success: false, error: e.message, terminal: true, code: null })
      return
    }
    const sinif = tonDappSignFailure(e)
    if (bagli) {
      try {
        const govde = mode === 'proof'
          ? connectError(sinif.code, sinif.message)
          : sendError(sinif.code, sinif.message, appRequestId)
        await answerPendingRequest(requestId, govde, { keepWindow: true, outcome: { error: e?.message, code: sinif.code } })
      } catch (err) {
        console.error('[ton] dapp e imza hatasi iletilemedi:', err?.message)
      }
    }
    sendResponse({ success: false, error: e?.message, terminal: true, code: sinif.code })
  }
}

// Jetton gonderimi. sendTonInternal ile AYNI kalip: kuyruk, updateTxStatus,
// waitForSeqno. Ayrildigi yerler ve NEDEN:
//
//   - `type: 'Jetton'` yaziliyor: gecmis kartinda satirin native TON gonderimi
//     gibi gorunmesi kullaniciya YANLIS varligi gosterirdi.
//   - `amount` jetton miktaridir, harcanan TON DEGIL. Ikisi ayri varliktir;
//     tek satirda birlestirmek kullaniciya ne odedigini yanlis gosterir.
//   - Dort kapi burada DEGIL sendJetton icinde: para-kritik kararlar saf ve
//     test edilebilir katmanda kalsin diye. Buradaki tek gorev, o katmana
//     ihtiyaci olan taze girdiyi (bekleyen islem listesi, sahip adresi,
//     depo) vermek.
async function sendJettonInternal(message, sender, sendResponse) {
  const { chainId, amount, to, comment, apiBase, master, decimals, symbol, assetData,
          payWithTonFee, approvedAtsFee } = message.message
  const txId = uniqueKey()
  // Native yolla AYNI kural: bayrak yalnizca "hangi yol", yetki DEGIL - gercek
  // kapilar executeTonViaRelayer'in icinde ve taze /status ile olculuyor.
  const relayMode = payWithTonFee === true
  // `symbol` SPREAD'DEN SONRA gelir: gonderilen miktarin ondaligiyla ayni kaynaktan
  // (crypto.sendAsset) okunan sembol, kartta da o kaynagin dedigi sey olmali.
  const meta = tonTxMeta({
    chainId, amount, type: 'Jetton',
    ...tokenIdentityMeta(assetData),
    ...(symbol ? { symbol } : {}),
    ...(to ? { recipient: to } : {}),
  }, relayMode)
  updateTxStatus(txId, 'queued', meta)

  const promise = new Promise((resolve, reject) => {
    transactionQueue.push(async () => {
      try {
        if (!isTon(chainId)) throw new Error('Unsupported chain')

        // Bekleyen islem kapisi (KAPI 4) sendJetton icinde calisir; listeyi
        // okumak storage erisimi gerektirdigi icin burada okunup ORAYA verilir.
        // Native TON yolundaki kontrolle AYNI kaynak ve AYNI kural.
        // KENDI KAYDIMIZ HARIC. Yukaridaki `updateTxStatus(txId, 'queued', ...)`
        // bu islemi ZATEN listeye yaziyor ve hasPendingTonTx 'queued' durumunu
        // bekleyen sayiyor - yani kapi kendi kendini engelleyebilir. Bugun bu
        // olmuyor ama YALNIZCA BIR YARISI kazandigi icin: updateTxStatus
        // await EDILMIYOR ve depo yazmasi genelde bu okumadan SONRA iniyor.
        // Yarisin diger tarafi kazandiginda gonderim, sebebi hic anlasilmayan
        // bir "Bekleyen bir TON islemi var" ile duserdi. Kimligi suzmek bu
        // yarisi tumden ortadan kaldirir ve cift harcama korumasini ZAYIFLATMAZ:
        // eledigimiz kayit henuz GONDERILMEMIS olan, tam su an kurdugumuz islem.
        const { current_transactions } = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
        const otherPending = (current_transactions || []).filter((t) => t?.id !== txId)

        updateTxStatus(txId, 'processing', meta)

        const testnet = Number(chainId) === TON_TESTNET_ID
        const account = await resolveAccount(message.message)
        const { keyPair } = await createTonKeyPair(account, { testnet })

        const client = getTonClient(apiBase)
        const contract = walletFromKeyPair(keyPair, testnet)
        const owner = contract.address.toString({ bounceable: false, testOnly: testnet })
        const wallet = client.open(contract)

        if (relayMode) {
          // Ondalik kapisi jettonSend.js'teki ile AYNI ve AYNI sebeple en basta:
          // yanlis/eksik ondalik gonderilen miktari 1000 kat yanlis yapar.
          if (!Number.isInteger(decimals)) throw new Error('JETTON_DECIMALS_MISSING')

          // KAPI 1 (jettonSend.js): alici gecerli VE bir jetton cuzdani DEGIL.
          // Relay yolu sendJetton'u atladigi icin bu kapi burada tekrar kurulur -
          // jetton cuzdanina gonderilen token pratikte KAYBOLUR ve ustune ucret
          // odenmis olur. Kontrolun kendisi KOPYALANMIYOR, AYNI fonksiyon cagriliyor.
          const recipient = normalizeTonRecipient(to, { testnet })
          if (await isJettonWallet({ client, address: recipient })) {
            throw new Error('JETTON_RECIPIENT_IS_JETTON_WALLET')
          }
          // KAPI 4 (jettonSend.js): bekleyen TON islemi varken seqno yarisir ve
          // ikinci govde sessizce duser - relay yolunda ustelik ucreti alinmis olarak.
          if (hasPendingTonTx(otherPending)) throw new Error('TON_TX_ALREADY_PENDING')

          // GONDERENIN kendi jetton cuzdani - ZINCIRDEN (kalici onbellekli).
          // Dogrulamanin "hangi token" sorusunu cevaplayan TEK alan budur ve
          // sunucudan GELMEZ; tasinmazsa tonQuoteVerify kapali tarafa duser.
          const myJettonWallet = await getJettonWalletAddress({
            client, owner, master, chainId, storage: chrome.storage.local,
          })

          // KAPI 2 (jettonSend.js): jetton bakiyesi YETERLI mi - ZINCIRDEN, imzadan
          // ONCE. Bu kapiyi atlamanin bedeli relay yolunda self-pay'dekinden STRIKT
          // OLARAK YUKSEK: self-pay'de bakiyesi yetmeyen bir transfer zincirde duser
          // ve kullanici HICBIR SEY kaybetmez; burada ayni dusus dogrulama + iki imza
          // + makbuz + ~18 ATS TAHSILATINDAN SONRA olur - ucret yanar, jetton hic
          // gitmez. Arayuzun kendi okumasi bunun YERINE GECMEZ (jettonSend.js dosya
          // basi: "BU DOSYA IMZALAMADAN ONCEKI SON KAPIDIR"): iki ekran arasinda
          // bakiye degismis olabilir.
          //
          // KAPI 3 (TON bakiyesi) BURADA YOK ve bu bilincli: iliskilendirilen TON'u
          // sunucu seciyor (quote.attachNanoton) ve relay modunda ag ucretini
          // kullanici odemiyor - ikinci bir esik iki farkli karar uretirdi.
          const jettonBalance = await getJettonBalance({
            client, walletAddress: myJettonWallet, decimals,
          })
          const istenen = Number(amount)
          if (!Number.isFinite(istenen) || istenen <= 0 || !(istenen <= Number(jettonBalance))) {
            throw new Error('JETTON_INSUFFICIENT_BALANCE')
          }

          const jettonRelayOut = await tonRelayExecute({
            account, keyPair, wallet, tonWallet: owner, approvedAtsFee, txId, meta,
            actions: [{
              kind: 'jetton',
              to: recipient,
              // Ham birim - ondalik kapisi (decimalToRawUnits) self-pay yolundaki
              // buildJettonTransferBody ile AYNI fonksiyon.
              amount: decimalToRawUnits(amount, decimals).toString(),
              jettonMaster: master,
              jettonWallet: myJettonWallet,
              // NOT ARTIK RELAYDE DE GIDIYOR (2026-09-15). Buraya konmazsa
              // sunucu notsuz bir govde kurar ve V5 onu "niyetle birebir" diye
              // DOGRULAR: not sessizce dusmus olur ve memosuz giden bir borsa
              // yatirimi KAYIP sayilir. Onizleme (ConfirmTransaction.tonFeeActions)
              // AYNI alani AYNI adla tasiyor - ayrisirlarsa kullanici fiyatini
              // GORDUGU bir gonderimde dogrulama hatasi alir.
              comment,
            }],
          })

          if (jettonRelayOut?.status === 'sent') countAnalytics('transfer', chainId)
          resolve({ success: true, address: owner, jettonWallet: myJettonWallet })
          return
        }

        // SELF-PAY YOLUNUN MAKBUZ KAPISI - gonderimden ONCE (bkz.
        // assertNoUnsettledTonFee). Native yolla AYNI kapi, AYNI fonksiyon:
        // jetton gonderimi de ayni cuzdanin seqno'sunu ilerletir.
        await assertNoUnsettledTonFee()

        const { seqno, jettonWallet } = await sendJetton({
          client, wallet, keyPair, to, amount, master, decimals, comment,
          owner, chainId, storage: chrome.storage.local,
          pendingTransactions: otherPending, testnet,
        })

        // TON'da islem hash'i gonderim aninda ELDE DEGIL (native yolla ayni):
        // seqno degisimi, islemin cuzdan sozlesmesince islendiginin kanitidir.
        countAnalytics('transfer', chainId)
        resolve({ success: true, seqno, address: owner, jettonWallet })

        waitForSeqno({ contract: wallet, previous: seqno })
          .then((confirmed) => {
            // `false` "BASARISIZ" DEGIL, "sure icinde dogrulanamadi" demektir.
            // 'error' yazmak kullaniciyi tekrar gondermeye iter ve deger iki kez
            // gidebilir; bu yuzden 'processing'de birakilir.
            updateTxStatus(txId, confirmed ? 'success' : 'processing', meta)
          })
          .catch(() => {
            updateTxStatus(txId, 'processing', meta)
          })
      } catch (error) {
        // HAM hatayi HER ZAMAN yaz; kullaniciya gosterilen metin genellestiriliyor.
        console.error('[ton] jetton gonderimi basarisiz:', { chainId, master, message: error?.message }, error)

        // Eslenmemis hicbir kod HAM gecmesin (native yolla AYNI esleyici ve AYNI yedek).
        const errorCode = tonSendErrorCode(error)
        // Bekleme/kilit kapilari gonderim denemesi degil: sayilmaz. Ham mesaja da bakilir,
        // cunku eslenmeyen kod (WALLET_LOCKED) errorCode'a TON_SEND_FAILED olarak duser.
        // createTonKeyPair'in kilit cumlesi ve 'Unsupported chain' isUncountedGateFailure'da (spec 7c).
        if (!TON_UNCOUNTED_FAILURES.has(error?.message) && !TON_UNCOUNTED_FAILURES.has(errorCode) && !isUncountedGateFailure(error)) countAnalyticsFailure('transfer')

        updateTxStatus(txId, 'error', { ...meta, ...txErrorMeta(errorCode) })
        reject({ success: false, error: errorCode })
      }
    })
    processQueue()
  })

  promise.then(sendResponse).catch(sendResponse)
}

async function checkTransactionStatus(message, sender, sendResponse) {
  try {
    const { chainId, hash } = message.message
    
    const found = supported_chains.find(chain => chain.chainId === chainId)
    if(!found) throw new Error('Unsupported chain')
    requireEvmChain(found) // bkz. swap(): ayni gerekce
    // 'dapp' akisi = EIP-1193 yolu: TON'un hex chainId karsiligi yok (hexChainIdFor).
    // Kimlik kapisindan SONRA: ayni cevabi verirler, hatanin adini ilki koyar.
    assertChainFlow(found, 'dapp')

    const provider = new ethers.JsonRpcProvider(found.rpc[0].url)

    const receipt = await provider.getTransactionReceipt(hash)
    if(!receipt) return sendResponse({ success: true, status: 'processing' })

    return sendResponse({ success: true, status: receipt.status === 0 ? 'error' : 'success' })

  } catch (error) {
    sendResponse({ success: false, error: error.message })
  }
}

async function gaslessTokenOptions(message, sender, sendResponse) {
  try {
    const { chainId, address, bundlerBase, sendAsset } = message.message

    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    if (!found) throw new Error('Unsupported chain')
    // `Number('solana-mainnet')` NaN oldugu icin bu satir bugun zaten Solana'yi
    // bulamiyor (found undefined kalir, yukaridaki throw devreye girer) -- ama bu
    // KAZARA bir koruma (NaN !== NaN). requireEvmChain KASITLI kapi: yarin bu
    // karsilastirma isSameChainId'ye tasinirsa (dogru yontem, ama Solana'nin METIN
    // kimligini de eslerdi) sessizce found.rpc[0] okumaya donmemesi icin burada durur.
    requireEvmChain(found)

    // Aday tokenlar: kullanicinin bu zincirde TUTTUKLARI (imported_tokens) + GONDERILEN token.
    // getGasTokenOptions bunlari Pimlico'ya (getTokenQuotes) dogrulatip bakiyeyle filtreler.
    const { imported_tokens, active_account } = await chrome.storage.local.get(['imported_tokens', 'active_account'])
    const held = imported_tokens?.[active_account?.key]?.[String(chainId)] || []
    const byAddr = new Map()
    const add = (t) => {
      if (!t || !t.address) return
      byAddr.set(String(t.address).toLowerCase(), {
        address: t.address,
        symbol: t.symbol,
        decimals: t.decimals,
        logoURI: tokenLogo(t, null),
      })
    }
    held.forEach(add)
    add(sendAsset)

    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account)
    const bundlerToken = await getBundlerToken({ signer: wallet, bundlerBase })

    const options = await getGasTokenOptions({
      chainId, rpcUrl: found.rpc[0].url, bundlerBase, address,
      candidates: [...byAddr.values()], bundlerToken,
    })
    sendResponse({ success: true, options })
  } catch (e) {
    sendResponse({ success: false, error: e.message })
  }
}

// BSC ATS bakiyesinin okuma yardimcilari: yapilandirma (bscAtsReadConfig) ve balanceOf cagrisi (readBscAtsBalance). Saglayiciyi cagiran
// verir. Tek kullanici pill'dir (atsFuelBalance); ATS-once kapisi 2026-10-28 kullanici karariyla kaldirildi.
function bscAtsReadConfig() {
  const cfg = getAtsSourceConfig()
  if (!cfg) throw new Error('ATS kaynak zinciri yapilandirilmamis')

  const src = supported_chains.find((c) => Number(c.chainId) === ATS_SRC_CHAIN_ID)
  if (!src) throw new Error('Kaynak zincir (BSC) desteklenen aglarda yok')
  return { cfg, rpcUrl: src.rpc[0].url }
}
function readBscAtsBalance(provider, address, cfg) {
  const token = new ethers.Contract(
    cfg.token.address,
    ['function balanceOf(address) view returns (uint256)'],
    provider,
  )
  return token.balanceOf(address)
}

// Header yakit pill'i. Zincir SABIT 56'dir; kullanicinin bulundugu ag onemsiz.
//
// Backend (/status, /quote) CAGRILMAZ: ikisi de bir `call` istiyor ve ucret hesapliyor.
// Pill'in tek ihtiyaci bakiye; header'a gereksiz ag yuku ve gereksiz bir hata yuzeyi
// eklemenin anlami yok.
//
// DIKKAT: burayi "kullanicinin bulundugu agdan oku" diye duzeltmek, kullaniciya sahip
// OLMADIGI bir bakiyeyi gosterir -- hedef zincirlerdeki ATSOFT bakiyeleri gelistirme
// kalintisidir ve kullaniciya hic acilmaz.
async function atsFuelBalance(message, sender, sendResponse) {
  try {
    const { address } = message.message
    if (!address) throw new Error('address gerekli')

    const { cfg, rpcUrl } = bscAtsReadConfig()
    const provider = new ethers.JsonRpcProvider(rpcUrl)
    const raw = await readBscAtsBalance(provider, address, cfg)

    // formatUnits STRING doner; BigInt mesaj sinirindan gecemez. toMessageSafe yine de
    // duruyor -- yanit alanlari degistiginde bu kilit yerinde kalsin.
    sendResponse(toMessageSafe({
      success: true,
      balance: ethers.formatUnits(raw, cfg.token.decimals),
      symbol: cfg.token.symbol,
    }))
  } catch (e) {
    // Ham hatayi yaz: esleme katmanlari teshis alanlarini yutmasin (2026-08-09 dersi).
    console.error('[ats] yakit bakiyesi okunamadi:', e)
    sendResponse({ success: false, error: e.message })
  }
}

async function atsFeeQuote(message, sender, sendResponse) {
  try {
    // `calls` (cogul): swap/bridge gibi COK CAGRILI op'lar. Ucret ve KOMISYON ayni yerden
    // okunur (belge "Swap ve Bridge Komisyonu"): teklif yaniti commissionAts,
    // commissionTreasury, commissionRegion ve maxAtsSellRaw tasir.
    const { chainId, address, call, calls } = message.message
    if (!isAtsChain(chainId)) {
      return sendResponse({ success: false, error: 'ATS not enabled for chain' })
    }

    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    if (!found) throw new Error('Unsupported chain')

    // ATS backend'i auth'suz + DOGRUDAN; bundlerToken/proxy YOK. Teklif yalniz OKUMA
    // (bakiye/allowance/quote) — imza gerekmez, cuzdan ornegine gerek yok, adres yeter.
    //
    // `call` gaz tahmini icin ZORUNLU: sabit limitler kalkti, ucret gercek cagri maliyetinden
    // turuyor. Cagri yoksa tahmin yedek sabite duser (bkz. estimateCallGas).
    const quote = await quoteAtsTransfer({ chainId, rpcUrl: found.rpc[0].url, address, call, calls })
    // toMessageSafe SART: `quote` icinde `gas` (alti BigInt alan) ve `maxPriorityFeePerGas`
    // var; Chrome uzanti mesajlari BigInt tasiyamaz ve yanit serilestirilemeyince hata
    // GONDERENIN promise'ine "Could not serialize message." olarak duser — yani popup'ta
    // sebepsiz "Ucret hesaplanamadi" gorunur (2026-08-09, Ethereum mainnet).
    sendResponse({ success: true, ...toMessageSafe(quote) })
  } catch (e) {
    // Kod METINDEN once gelir: UI Turkce mesaja degil koda bakar (atsBlocker).
    // httpStatus SART: kodsuz hatalarda karar ONA gore verilir ve 5xx ile 4xx ayri kartlar.
    sendResponse({ success: false, error: e.message, code: e.code, httpStatus: e.status })
  }
}

// Gizli mod TESLIM EKRANI (gizli-mod cok-ag spec 4.2 kural 6): ekran = teslimin NEREYE dustugu. Mesajdan DEGIL kaynak HESAPTAN ve kasadaki
// kayitli Gizli Hesap adresinden turetilir. 'send' (Gonder) yalniz kaynak Gizli Hesap VE cikti kasadaki Gizli adresten FARKLI iken
// (teslim baska birinin adresine gider). Teslim Gizli Hesap'a dusuyorsa ekran 'fund' olur: genel hesaptan Para yukle ve Gizli Hesap'tan
// kendi adresine Takas/Kopru. Ag listesi (Para yukle listesi), teslim degismezi (privateFundDeliverable) ve teslim tokeni yazicisi
// hep bu ekrana baglidir, yani kendine teslim de Gonder'in serbest teslimine (yerel coin, ATS, CAKE...) ulasamaz; bayraktan bagimsizdir.
// Kimlik kurali kapinin IMZACI kuralidir (signerIsThePrivateAccount, PF-C1): kasada Gizli Hesap kayitliysa YALNIZ o kayitla eslesen
// hesap Gizli Hesap sayilir, `private` bayragi almis baska bir genel hesap sayilmaz; kayit yoksa bayrak gecerlidir (fail-closed kimlik).
// Mesaj 'send' (Gonder) ekranini ancak teslim Gizli Hesap'a dusmuyorsa (cikti kayitli Gizli adresten farkli) secebilir; mesajin ekran alani hic okunmaz.
function deliveryScreenOf(account, vaults, outputAddress) {
  const ctx = privateContextFrom(vaults)
  return signerIsThePrivateAccount(account, ctx) && !sameAddress(outputAddress, ctx.privateAddress) ? 'send' : 'fund'
}

// SILENTSWAP DURUM OZETI (gizli transfer sade ekran, sT7): providerGuard.info() onbellekli okur; yanitta yalniz sayilar ve musaitlik
// bayragi vardir (adres, anahtar, ticket yok). Okunamayan durum info'da null sayilarla doner (hata degil).
async function privateProviderInfo(sendResponse) {
  try {
    sendResponse({ success: true, info: await providerGuard.info() })
  } catch (e) {
    sendResponse({ success: false, error: 'PRIVATE_PROVIDER_ERROR' })
  }
}

// GIZLI SIPARIS TEKLIFI (spec 4.2 akis 2-3). Kapi (checkPrivacy) kaynagi kasadan anahtarla,
// ciktiyi mesajdan cozup kararini verdi; burada ayni kaynak YENIDEN cozulur ama ikinci bir
// karar verilmez. Teklif arka planda oturum deposunda tutulur: arayuz yalniz ozet alir,
// yatirma verisi (deposit) mesaj sinirini asla gecmez.
async function privateQuote(message, sendResponse) {
  try {
    const data = message.message || {}
    const { vaults } = await chrome.storage.local.get('vaults')
    const source = accountByKey(vaults, data.sourceAccountKey)
    if (!source) throw new Error('PRIVATE_UNSUPPORTED')
    // Eski ton hesabinin EVM anahtari yok: kapi cikti Gizli Hesap ise gecirir, burada kesilir.
    if (!accountHasEvm(source)) throw new Error('PRIVATE_EVM_ONLY')
    // Teslim tokeni (gizli-mod cok-ag spec 4.3): mesaj outputToken tasir ve chainId ZORUNLUDUR (K4). Alan yoksa, eski `outputAsset`
    // dizgesi gelirse ya da token bozuksa PRIVATE_UNSUPPORTED: sessiz bir BSC USDC varsayilani YOKTUR.
    const outputToken = deliveryTokenFromMessage(data)
    // Tokenlastirilmis hisse teslimi gizli modda YASAK (sahip karari 2026-10-23): saglayiciya, durum okumasina hic gidilmez; katalog okunamazsa da reddedilir.
    if (isStockDeliveryToken(outputToken.chainId, outputToken.address)) throw new Error('PRIVATE_UNSUPPORTED')
    // Ekran MESAJDAN degil kaynak hesaptan ve cikti adresinden turetilir (deliveryScreenOf: teslim Gizli Hesap'a dusuyorsa 'fund'). Teslim agi o ekranin derleme listesinde degilse (ya da liste bossa) saglayiciya
    // hic gidilmez: ag secicide zaten gizlidir, bu onun SINIRIDIR (kapali ag fail-closed).
    const screen = deliveryScreenOf(source, vaults, data.outputAddress)
    if (!isDeliveryChainOpen(screen, outputToken.chainId)) throw new Error('PRIVATE_CHAIN_CLOSED')
    // Teslim degismezi (1.10, sahip karari 2026-10-30): Gizli Hesap'a teslim edilen (screen === 'fund': Para yukle, kendine Takas/Kopru) varlik yalniz Gonder ile cikabilecek olandir (Gonder kaynagi varliklari; yerel coin gaz istisnasi yok, ag ucreti ATS).
    if (screen === 'fund' && !privateFundDeliverable(outputToken)) throw new Error('PRIVATE_UNSUPPORTED')
    // Yerel coin teslimi bayrak kapaliyken istenirse sessizce USDC teklifine donusmez: acikca desteklenmiyor denir (fail-closed, K4).
    if (isNativeDeliveryToken(outputToken) && !PRIVATE_DEST_NATIVE) throw new Error('PRIVATE_UNSUPPORTED')
    // Arayuz kurallari erken uyaridir, sinir burasidir (spec 6.1.2): SilentSwap'in kaynak
    // listesinde olmayan zincir ya da kurasyonlu olmayan varlik SDK cagrilmadan reddedilir.
    if (!privateSourceSupported(data.sourceChainId, data.sourceAsset)) throw new Error('PRIVATE_UNSUPPORTED')
    // Saglayici durumu ve tutar siniri (P2, P14): bakimda PRIVATE_PROVIDER_DOWN, sinirin disinda PRIVATE_MIN_AMOUNT / PRIVATE_MAX_AMOUNT
    // (hata `limitUsdc` tasir). Durum okunamazsa engel konmaz; teklif istegi hakem olur.
    await providerGuard.assertAllowed({ payoutUsdc: data.payoutUsdc })
    const request = buildPrivateQuoteRequest({
      sourceChainId: data.sourceChainId,
      sourceAsset: data.sourceAsset,
      inputAddress: source.address,
      outputAddress: data.outputAddress,
      payoutUsdc: data.payoutUsdc,
      // Her teslim dest blogu tasir (canli: dest'siz istek 400 direct_evm_payout_disabled).
      outputToken,
    })
    // Sunucu POST /orders icin 20 istek / 60 sn verir: yerel pencere 16. teklifi SDK'ya gitmeden PRIVATE_RATE_LIMITED yapar (P14).
    providerGuard.takeQuoteSlot()
    // Saglayici takilirsa dugme sonsuza dek mesgul kalmasin: 28 sn sonra zaman asimi (Chrome'un 30 sn sinirinin altinda). YALNIZ teklif
    // zaman asiminda bir kez yeni istek atilir (olculen yavas ilk teklif; tekrar 1-3 sn). Tekrar da yerel hiz penceresinden bir yuva
    // harcar; pencere doluysa ikinci istek atilmaz ve ilk zaman asimi doner. Siparis, yatirma ve iade yollari ASLA otomatik yeniden denenmez.
    const requestQuote = () => withPrivateTimeout(privacyClient().quote(request), PRIVATE_QUOTE_TIMEOUT_MS)
    let quote
    try {
      quote = await requestQuote()
    } catch (firstError) {
      if (!isPrivateTimeout(firstError)) throw firstError
      try { providerGuard.takeQuoteSlot() } catch { throw firstError }
      // MV3 servis calisani bosta sayaci (30 sn): zaman asimi ~28 sn surdu, tekrar ayni calisanda bitmeli. Ucuz bir eklenti API cagrisi
      // sayaci sifirlar; hata yutulur, tekrari asla engellemez.
      try { await chrome.storage.session.get('private_quotes') } catch { /* sayac sigortasi, tekrari engellemez */ }
      quote = await requestQuote()
    }
    // Imzadan ONCE: imzalanacak islem istek beklentilerine sabitlenir (alici, tutar, rota,
    // yatirma hedefi/verisi/degeri). Ayni beklentiler kayda yazilir: yatirma yurutucusu imzadan
    // hemen once ayni kontrolu saklanan teklif uzerinde yeniden calistirir.
    const expected = {
      sourceChainId: Number(data.sourceChainId),
      sourceAsset: data.sourceAsset,
      payoutUsdc: String(data.payoutUsdc),
      outputToken,
      outputAddress: data.outputAddress,
      inputAddress: source.address,
    }
    assertQuoteMatches(quote, expected)
    // M2-m8: paranin gidecegi yer siparis kaydinin destAddress'idir (teklif yankisi degil). Kayit yatirmadan
    // ONCE okunur ve denetlenir; okunamazsa ya da tutmazsa teklif kullaniciya hic gosterilmez (fail-closed).
    const orderState = await privateGetOrder({ id: quote.ticket, privacy: true, accessToken: quote.accessToken || undefined })
    assertOrderStateMatches(orderState, expected, quote)
    await saveQuoteRecord(chrome.storage.session, {
      quote,
      sourceAccountKey: source.key,
      sourceChainId: expected.sourceChainId,
      sourceAsset: expected.sourceAsset,
      payoutUsdc: expected.payoutUsdc,
      outputToken: expected.outputToken,
      outputAddress: data.outputAddress,
      // Surumsuz teklif kaydi okunmaz (E4): runPrivateOrder bunu ister, yoksa PRIVATE_QUOTE_NOT_FOUND.
      deliveryVersion: DELIVERY_VERSION,
      // ATS ucret teklifi (atsPrivateFeeQuote) okudugu artik izni buraya dondurur (ondalik tam sayi dizgesi); o zamana dek yok.
      atsAllowanceRaw: null,
    })
    sendResponse({ success: true, quote: toMessageSafe(quoteSummary(quote, outputToken)) })
  } catch (e) {
    // Ham hata teshis icin loglanir; arayuze yalniz kod gider (privacyErrorCode). Teklif
    // dogrulamasinin pin nedeni (e.reason, ornek 'direct.to') YALNIZ buraya yazilir.
    console.error('[private] teklif basarisiz:', e, ...(e?.reason ? [e.reason] : []))
    // Tutar siniri hatalari sinirin kendisini de tasir; ekran metni onu kullanir (yerel guard ya da SDK'nin ham tutari).
    const limitUsdc = limitUsdcOf(e)
    sendResponse({ success: false, error: privacyErrorCode(e), ...(limitUsdc ? { limitUsdc } : {}) })
  }
}

// SWAP/BRIDGE UCRET + KOMISYON TEKLIFI — belge "Swap ve Bridge Komisyonu".
//
// NEDEN AYRI UCLAR: teklif, GONDERILECEK op ile AYNI cagri listesi uzerinden fiyatlanmali.
// Gaz tahmini cagrilarin kendisinden turer ve komisyonlu op'ta /quote callData ILE cagrilir
// (§03/§04) — yani cagri listesi ekranda da, gonderimde de ayni sekilde kurulmali. Listeyi
// UI'da bir, background'da bir daha kurmak iki ayri callData (dolayisiyla iki ayri kilit)
// uretme riskidir; tek yer burasi.
//
// Yanit `commissionAts`, `commissionTreasury`, `commissionRegion` ve `maxAtsSellRaw` tasir.
// `maxAtsSellRaw` §06.1'dir: ATS SATAN bir swap'a en fazla bu kadar girebilir. BACKEND BUNU
// DENETLEMEZ — asilirsa op zincirde AA33 ile duser ve gaz yanar.
async function atsSwapFeeQuote(message, sender, sendResponse) {
  try {
    const { chainId, inTokenAddress, outTokenAddress, amount, slippage } = message.message
    if (!isAtsChain(chainId)) {
      return sendResponse({ success: false, error: 'ATS not enabled for chain' })
    }
    // LCX HISSESI (Bolum 2, Gorev 6): bkz. swap() -- ayni karar, ayni sira. Gonderimle AYNI kayit + kapi + istek (prepareLcxSwap'a
    // `rwa` olarak gider); ret { success:false, ... } bicimiyle, kapi reddi ise asagidaki catch'in kodlu bicimiyle (code STOCK_GATE).
    let rwa = null
    if (LCX_ENABLED) await ensureLcxStockRows()
    if (LCX_ENABLED || message.message.lcxKind === 'rwa') {
      // Ucret teklifi imza uretmez: referanssiz kayitta onay istenmez (`signing: false`), kayit esitligi ve tavan yine gecerli.
      const route = await lcxStockExecRoute(message.message, (issuer) => getStockGate().evaluateIssuer({ issuer }), { signing: false })
      if (route?.body) return sendResponse({ success: false, ...route.body })
      if (route?.gateReason) throw stockGateRefusal({ reason: route.gateReason })
      rwa = route?.rwa ?? null
    }
    // ILK ALIM KAPISI (spec 5.2): bkz. swap(). Ret mevcut catch'e KODLU hata olarak duser
    // ({ success:false, error:'STOCK_GATE:<NEDEN>', code:'STOCK_GATE' }); ATS backend'ine /quote gitmez.
    if (stockOutputIssuer(chainId, outTokenAddress)) {
      const g = await getStockGate().evaluate({ chainId, outAddress: outTokenAddress })
      if (!g.ok) throw stockGateRefusal(g)
    }
    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    if (!found) throw new Error('Unsupported chain')

    const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account, provider)
    const swapManager = new MultiChainSwapManager(wallet.privateKey, chainId)
    // Native girdili swap ENGELLENMEZ — gerekce gonderim kolunda yazili (§06.3'un hedefi
    // native->native KOPRU rotalaridir, swap degil).
    // LCX dali: gonderimin (swap()) kuracagi cagri listesinin yer tutuculu karsiligi (prepareLcxSwap, preview: true): /lcx/build'e HIC
    // gidilmez (build yalniz SWAP'ta ve tek kez); takas cagrisi `lcxGas.standIn` tasir. Ret kodlari asagidaki catch'te.
    const isLcx = hasLcxQuote(message.message)
    const { calls } = isLcx
      ? await prepareLcxSwap({ message: message.message, account, wallet, provider, swapManager, now: Date.now(), rwa, preview: true })
      : await swapManager.buildSwapCalls(inTokenAddress, outTokenAddress, amount, slippage)

    // Ekran, gonderimin kuracagi callData ile AYNI soruyu sormali; ayrisirsa gosterilen
    // komisyon ve maxAtsSellRaw tavani gercek op'tan kopar.
    const quote = await quoteAtsTransfer({
      chainId, rpcUrl: found.rpc[0].url, address: wallet.address, calls, opKind: 'swap',
    })
    // `estimated: true` YALNIZ LCX onizlemesinde ve yayilimdan SONRA yazilir (teklif alani ezemez): fiyat yer tutuculu takastan, gercek
    // calldata'dan degil. quoteAtsTransfer'in donusu / imzasi degismez; useAtsOpFee.apply bilinmeyen anahtari yok sayar.
    sendResponse({ success: true, ...toMessageSafe(quote), ...(isLcx ? { estimated: true } : {}) })
  } catch (e) {
    if (e instanceof LcxExecError) return sendResponse({ success: false, ...lcxErrorBody(e) })
    sendResponse({ success: false, error: e.message, code: e.code, httpStatus: e.status })
  }
}

async function atsBridgeFeeQuote(message, sender, sendResponse) {
  try {
    const { chainId, to, data, value, fromTokenAddress, amount_raw, approvalAddress,
            toChain, toTokenAddress } = message.message
    if (!isAtsChain(chainId)) {
      return sendResponse({ success: false, error: 'ATS not enabled for chain' })
    }
    // ILK ALIM KAPISI (spec 5.3): bkz. bridge(). Ucret teklifi de kapidan gecer (ATS backend'ine /quote
    // gitmeden once); ret mevcut catch'e KODLU hata olarak duser ({ success:false, error, code:'STOCK_GATE' }).
    // LCX satirlari bellekte degilse (servis isci yeni) once depodan yuklenir (bkz. bridge()); bayrak kapaliyken ek async YOK.
    if (LCX_ENABLED) await ensureLcxStockRows()
    if (bridgeTargetGated(toChain, toTokenAddress)) {
      const g = await getStockGate().evaluateBridgeTarget({ toChain, toTokenAddress })
      if (!g.ok) throw stockGateRefusal(g)
    }
    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    if (!found) throw new Error('Unsupported chain')

    const provider = new ethers.JsonRpcProvider(found.rpc[0].url)
    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account, provider)

    // P10 (gizli-mod cok-ag spec 4.6), IKI MODDA DA: bayat teklifin iki adresi (alici, imzaci) bundler'a birlikte
    // gitmesin. Ucret teklifi, bridge() ile AYNI (zincir, to, data, value) kaydina ve onay adresine baglidir.
    await assertBridgeQuoteBound(chrome.storage.session, {
      chain: chainId, to, data, value, approvalAddress, signer: wallet.address,
    })

    // buildBridgeCalls native degeri TASIR (kullanicinin kendi bakiyesinden cikar; paymaster
    // yalnizca gazi oder) ve yalnizca bakiye YETMEZSE durdurur — kod:
    // `insufficient-native-for-value`. Kontrol orada, TEK KAPIDA: teklif ve gonderim ayni
    // fonksiyondan geciyor.
    const calls = await buildBridgeCalls({
      to, data, value, fromTokenAddress, owner: wallet.address,
      amountRaw: amount_raw, provider, approvalAddress,
    })
    const quote = await quoteAtsTransfer({
      chainId, rpcUrl: found.rpc[0].url, address: wallet.address, calls, opKind: 'bridge',
    })
    sendResponse({ success: true, ...toMessageSafe(quote) })
  } catch (e) {
    sendResponse({ success: false, error: e.message, code: e.code, httpStatus: e.status })
  }
}

// Gizli siparisin yatirma op'u icin ATS teklifi. Cagrilar ARKA PLANDA saklanan tekliften kurulur (arayuz yalniz ticket verir).
// opKind 'private' komisyon BENIMSEMEZ: 'private', atsPaymaster COMMISSION_ALLOWED_KINDS'te degildir (utils/atsPaymaster.js,
// yalniz swap/bridge).
// Anahtar ACILMAZ, imza atilmaz: kaynak hesabin yalniz ADRESI kasadan okunur (privacyGate: ALWAYS_ALLOWED).
// Cevap bicimi diger ATS teklifleriyle ayni: arayuz karari code/httpStatus'tan verir; `error` yalniz bu
// isleyicinin kendi PRIVATE_* kodunu ya da arka ucun mesajini tasir (SilentSwap hatasi DEGIL, bundler'imiz konusuyor).
async function atsPrivateFeeQuote(message, sendResponse) {
  try {
    // ATS kapaliyken (S2 gecmedi) bundler'a HIC gidilmez; sinir burasidir, arayuz erken uyaridir (A:M-4).
    if (!PRIVATE_ORDER_ATS) return sendResponse({ success: false, error: 'PRIVATE_UNSUPPORTED' })
    // Siniflandirma ALWAYS_ALLOWED kalir (privacyGate), ama bu aksiyon Gizli Hesap adresini bundler'a
    // gonderir: normal modda teklif kaydi yuklenmeden reddedilir (G:G-1). Depo okunamazsa catch'e
    // duser ve hicbir sey gonderilmez (fail-closed).
    const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
    if (!isPrivateIdentity(active_account, privateContextFrom(vaults))) {
      return sendResponse({ success: false, error: PRIVATE_GATE_CODES.MODE_OFF })
    }
    const { ticket } = message.message || {}
    const rec = await loadQuoteRecord(chrome.storage.session, ticket)
    if (!rec) throw new Error('PRIVATE_QUOTE_NOT_FOUND')
    const plan = depositPlanFromQuote(rec.quote)
    if (!isAtsChain(plan.chainId)) return sendResponse({ success: false, error: 'ATS not enabled for chain' })
    const chain = supported_chains.find((c) => Number(c.chainId) === Number(plan.chainId))
    if (!chain) throw new Error('PRIVATE_UNSUPPORTED')
    const source = accountByKey(vaults, rec.sourceAccountKey)
    if (!source) throw new Error('PRIVATE_UNSUPPORTED')
    // Artik izin (7.6 madde 1): token kaynakta harcayicinin MEVCUT izni bir kez okunur (yalniz chain.rpc[0], hiz yarisi yok;
    // istek basina zaman asimli saglayici, isi bitince destroy). Okuma basarisizsa teklif hata doner (fail-closed, PD8): izin
    // bilinmeden op'un cagri listesi (ve dolayisiyla ucreti) belli olmaz. Native kaynakta (approval yok) okuma YOKTUR.
    let allowanceRaw = null
    if (plan.approval) {
      const provider = createPrivateProvider(chain.rpc[0].url)
      try {
        allowanceRaw = await readApprovalAllowance({ provider, owner: source.address, approval: plan.approval })
      } finally {
        destroyPrivateProvider(provider)
      }
    }
    const quote = await quoteAtsTransfer({
      chainId: plan.chainId, rpcUrl: chain.rpc[0].url, address: source.address, calls: atsCallsFromPlan(plan, allowanceRaw), opKind: 'private',
    })
    // Agir rota siniri (R5, PD5): teklif callGasLimit bildirir ve SDK'nin desteklenen yatirma sinirini asarsa rota desteklenmez;
    // kayit YAMALANMAZ. Alan yoksa ya da bozuksa sinir atlanir (yurutucu imzadan once kendi tahminini yine denetler).
    if (depositGasExceedsCap(quote.callGasLimit)) return sendResponse({ success: false, error: 'PRIVATE_UNSUPPORTED' })
    // Ucret teklifi ve yurutme AYNI cagri listesini kullanir: okunan izin basarili tekliften sonra kayda DONDURULUR
    // (runPrivateOrder yurutucuye aynen verir, yurutme aninda yeniden okunmaz). Kayit bu arada yok olduysa teklif gecersizdir.
    if (!(await patchQuoteRecord(chrome.storage.session, ticket, { atsAllowanceRaw: allowanceRaw === null ? null : String(allowanceRaw) }))) {
      throw new Error('PRIVATE_QUOTE_NOT_FOUND')
    }
    sendResponse({ success: true, ...toMessageSafe(quote) })
  } catch (e) {
    const msg = typeof e?.message === 'string' ? e.message : ''
    sendResponse({ success: false, error: msg || 'ATS quote failed', code: e?.code, httpStatus: e?.status })
  }
}

// Onboarding op'lari KAYNAK ZINCIRDE (BSC 56) kosar; kullanicinin bulundugu ag onemsiz.
// Bu yuzden RPC'yi supported_chains'ten 56 icin cozuyoruz, mevcut agdan degil.
async function atsRunOnboarding(message, sender, sendResponse) {
  try {
    const { chainId, address } = message.message
    if (!isAtsChain(chainId)) {
      return sendResponse({ success: false, error: 'ATS not enabled for chain' })
    }
    const src = supported_chains.find((c) => Number(c.chainId) === ATS_SRC_CHAIN_ID)
    if (!src) throw new Error('Kaynak zincir (BSC) desteklenen aglarda yok')

    // Adimlari BACKEND soyler; istemci turetmez. Taze /status SART (force: true — 30 sn'lik
    // onbellek ATLANIR): kullanici arada onboarding'in bir kismini baska bir cihazda
    // tamamlamis olabilir ve bayat bir nextSteps zaten yapilmis bir adimi tekrar gonderir.
    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    const quote = await quoteAtsTransfer({
      chainId, rpcUrl: found.rpc[0].url, address, call: null, force: true,
    })

    const account = await resolveAccount(message.message)
    const wallet = await createWalletInstance(account)
    const { steps } = await runAtsOnboarding({
      privateKey: wallet.privateKey, address, nextSteps: quote.nextSteps,
      srcRpcUrl: src.rpc[0].url,
    })
    sendResponse({ success: true, steps: toMessageSafe(steps) })
  } catch (e) {
    sendResponse({ success: false, error: e.message, code: e.code, httpStatus: e.status })
  }
}

// GIZLI SIPARIS YATIRMASI (spec 4.2 akis 4, 9.2). Kapi (checkPrivacy) kaynagi, ciktiyi ve
// zinciri SAKLANAN tekliften okuyup kararini verdi; burada ayni kayit yeniden okunur.
// Mesajdan yalniz { ticket, gas, atsQuoted } okunur: yatirma verisi, alici ve tutar
// arayuzden ALINMAZ (yoksa bir arayuz hatasi baska bir adrese yatirma yaptirabilirdi).
//
// Ayni ticket icin es zamanli ikinci cagri (cift tiklama) burada durur; kalici koruma
// siparis kaydidir (herhangi bir kayit: ayni ticket ikinci kez gonderilmez). Native yatirmada
// kayit YAYINDAN ONCE yazilir (imzala, kaydet, sonra yayinla); yazilamazsa hicbir sey
// yayinlanmaz ve ticket kullanilabilir kalir.
const privateOrdersInFlight = new Set()
// TUKETILMIS ticket'lar: bu ticket icin yatirma BIR DAHA gonderilmez (bellekte, hic silinmez).
// Anlami "kaydi yazildi" DEGIL "tekrar yatirilmaz"dir; uc ekleme yeri vardir, her birinin
// kayitla iliskisi farklidir:
//  - native: kayit YAZILDIKTAN sonra (imzali islem yayindan ONCE kaydedilir, yani henuz
//    yayinlanmamis olabilir); yazim basarisizsa eklenmez ve ticket kullanilabilir kalir.
//  - ATS, op relay edilince: kayit yazimindan ONCE eklenir ve yazim (persistPrivateOrder) iki kez de
//    basarisiz olsa da kalir; yatirma zaten gitti.
//  - ATS, hash'siz PRIVATE_DEPOSIT_UNCONFIRMED: HIC kayit yazilmaz (izlenemez), ticket yalniz
//    burada tuketilmis sayilir.
// Kalici kayit asil korumadir (hash'siz ATS durumu disinda); bu hizli yoldur ve kayit okumadan reddeder.
const privateOrdersConsumed = new Set()

// Iadesi zincire GIDEN siparisler (bellekte): ticket -> gonderilen iadenin hash'i. Kayit yazimi iki
// kez de basarisiz olursa refundTxHash depoda yoktur; bu isaret ayni siparisin ikinci kez iade
// edilmesini engeller. Iade makbuzu basarisiz cikinca (iade kaydi temizlenince) isaret de kalkar, AMA
// yalniz basarisiz olan HASH'in kendi isaretiyse: gec gelen eski bir iadenin (H1) sonucu, yeniden
// gonderilmis iadenin (H2) isaretini silemez. Rozet ve liste de bunu okur (yalniz .has); bu yuzden
// bu tablonun tanimi onlardan ONCE gelir (modul acilisinda TDZ olmasin).
const privateRefundsSent = new Map()
// ATS iadesi op'tan once isaretlendiginde bellek isaretinin degeri (hash henuz yok).
const ATS_REFUND_PENDING = 'ats-pending'

// Saklanan durum iadeye uygunsa ve iade ne kaydedilmis ne de gonderilmis ise iade edilebilir.
// Gosterim icindir; YETKI iade aninda taze getOrder ile verilir. Yatirmasi basarisiz olan siparis
// ASLA iade edilemez: gateway'e hicbir sey ulasmadi, iade gaz tahmininde patlardi (T24 M1-m6).
function isPrivateOrderRefundable(o, vaults, nowSec) {
  return !o.refundTxHash && !o.refundAtsPendingAt && o.depositFailed !== true && !privateRefundsSent.has(o.ticket)
    && refundEligibility(o.state, accountByKey(vaults, o.sourceAccountKey)?.address, nowSec).ok
}

// Siparisin iadesi su an KAPALI ama ILERIDEKI bir son tarihte (expirationUnix, saniye) acilacaksa o
// tarihi doner, degilse null. Rozetin KENDI kurali (isPrivateOrderRefundable) suresinin hemen sonrasindaki
// an icin degerlendirilir: rozet alarmi ve liste ipucu AYNI karari kullanir (uygunluk elle turetilmez).
function upcomingRefundExpiry(o, vaults, nowMs) {
  if (!o || typeof o !== 'object') return null
  const exp = Number(o.state?.expirationUnix)
  // Suresi zaten dolmus siparis simdiki kuralla zaten sayilir: ileride acilacak bir sey yok.
  if (!Number.isFinite(exp) || exp <= 0 || exp * 1000 <= nowMs) return null
  return isPrivateOrderRefundable(o, vaults, exp + 1) ? exp : null
}

// Alarm tekrar kurulmaz: ayni adla create() mevcut alarmi iptal edip takvimi bastan
// baslatir. SW ayaga kalkisinda yeniden kurma rearmPrivateOrdersAlarm'in isidir ve bu
// fonksiyona dayanir.
async function ensurePrivateOrdersAlarm() {
  if (!PRIVACY_ENABLED) return
  const existing = await chrome.alarms?.get?.(PRIVATE_ORDERS_ALARM)
  if (!existing) chrome.alarms?.create?.(PRIVATE_ORDERS_ALARM, { periodInMinutes: 1 })
}

// Rozet: dikkat isteyen gizli siparis sayisi (acik olanlar + iade edilebilir olanlar), YALNIZ
// gizli modda (aktif hesap Gizli Hesap) VE cuzdan kilitli degilken. Normal modda ve kilitliyken
// bos: arac cubugundaki bir sayi da gizli etkinligin varligini gosterirdi.
// Mod ya da kilit okunamazsa rozet bos kalir (fail-closed). notifications izni BILEREK yok (manifest notu).
//
// Guncellemeler SERI yurur: her biri modu KENDI sirasinda yeniden okur, boylece son yazim
// her zaman en son okunan moda uyar (iki ust uste yenileme normal modda bayat sayi birakamaz).
let badgeQueue = Promise.resolve()
function updatePrivateOrdersBadge(orders) {
  if (!PRIVACY_ENABLED) return Promise.resolve()
  const run = badgeQueue.then(() => applyPrivateOrdersBadge(orders))
  badgeQueue = run.catch(() => {})
  return run
}

async function applyPrivateOrdersBadge(orders) {
  let n = 0
  try {
    const { isPrivate } = await readPrivacyView()
    if (isPrivate && await isUnlocked()) {
      const list = orders || await listOrders()
      const { vaults } = await chrome.storage.local.get('vaults')
      const nowSec = Math.floor(Date.now() / 1000)
      n = list.filter((o) => isOpenOrder(o) || isPrivateOrderRefundable(o, vaults, nowSec)).length
    }
  } catch (e) {
    console.error('[private] rozet modu okunamadi:', e)
  }
  chrome.action?.setBadgeText?.({ text: n ? String(n) : '' })
  // Notr grafit (gizli mod grafit karari, kullanici 2026-10-26): rozet yalniz gizli modda gorunur ve mor degil.
  if (n) chrome.action?.setBadgeBackgroundColor?.({ color: '#52525b' })
}

// Alarmlari ve rozeti VERILEN listeden kurar: yoklama alarmi YALNIZ acik siparis varsa, yoksa tek seferlik
// iade rozeti alarmi (T21 M3).
async function armPrivateOrderAlarms(orders) {
  if (orders.some((o) => isOpenOrder(o))) {
    await ensurePrivateOrdersAlarm()
  } else {
    await scheduleRefundBadgeAlarm(orders)
  }
  await updatePrivateOrdersBadge(orders)
}

// Acilis uzlastirmasinin TOPLAM suresi: takili bir RPC SW'nin bosta kalma penceresini ve sonraki
// alarmlari tutmasin. Sure dolunca beklenmez (sonraki yoklama ayni isi surdurur).
const PRIVATE_STARTUP_RECONCILE_DEADLINE_MS = 25000
// Acilis/uyanma uzlastirmasi bu yastan GENC kayitlara dokunmaz: onlari SW'nin canli akisi (yayin dongusu,
// bellek ici makbuz beklemesi) hala yurutuyor olabilir; uyanma her dakika olur. Iade (acilis yolu) VE yatirma
// uzlastirmasi AYNI sabiti kullanir (T24 M6).
const PRIVATE_RECONCILE_MIN_AGE_MS = 30 * 1000

// SW acilisi ve runtime.onStartup: tarayici yeniden baslayinca ya da uzanti guncellenince
// alarmlar silinmis olabilir. Siparis deposu ONCE okunur ve alarmlar/rozet SAKLANAN listeden HEMEN
// kurulur; uzlastirma (bekleyen iade makbuzlari ve yatirmalar) bunun ARKASINDA calisir, toplam sureyle
// sinirlidir ve sonucu yansitmak icin alarmlar bir kez daha degerlendirilir (T24 M1-m2). TEK UCUS:
// SW acilisi ile onStartup ust uste binerse ayni is paylasilir (iki es zamanli uzlastirma olmaz).
// Siparis YOKLAMASI (getOrder) YAPMAZ, HICBIR ZAMAN firlatmaz.
let rearmInFlight = null
function rearmPrivateOrdersAlarm() {
  if (rearmInFlight) return rearmInFlight
  const run = runRearmPrivateOrders()
  rearmInFlight = run
  const release = () => { if (rearmInFlight === run) rearmInFlight = null }
  run.then(release, release)
  return run
}
async function runRearmPrivateOrders() {
  try {
    if (!PRIVACY_ENABLED) return
    if (typeof chrome.storage?.local?.get !== 'function') return
    const stored = await listOrders()
    await armPrivateOrderAlarms(stored)
    let timer
    const until = Date.now() + PRIVATE_STARTUP_RECONCILE_DEADLINE_MS
    const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(null), PRIVATE_STARTUP_RECONCILE_DEADLINE_MS) })
    const fresh = await Promise.race([
      reconcilePendingOrders(stored, { minAgeMs: PRIVATE_RECONCILE_MIN_AGE_MS, until }),
      deadline,
    ]).finally(() => clearTimeout(timer))
    // Uzlastirma bir sey degistirdiyse (liste yeniden okundu) alarmlar yeni listeyle yeniden degerlendirilir.
    if (fresh && fresh !== stored) await armPrivateOrderAlarms(fresh)
  } catch (e) {
    console.error('[private] siparis alarmi yeniden kurulamadi:', e)
  }
}
rearmPrivateOrdersAlarm()

// Iade uygunlugu ZAMANA baglidir (now > expirationUnix) ama rozet yalniz yoklama, kilit, mod ve iade
// olaylarinda yenilenir. Yoklama alarmi kapanirken sona ermemis bir OPEN/FAILED siparis kaldiysa, o siparis
// suresi dolunca (+60 sn) rozeti yenileyen TEK SEFERLIK, kendi adli bir alarm kurulur (T16 M5). Birden
// cok siparis varsa en yakin sure secilir; alarm tetiklenince bir sonrakine yeniden kurulur. Ayni adla
// create() onceki alarmi degistirir: her degerlendirmede yalniz en guncel zaman kalir. Bayrak kapaliyken
// hicbir sey kurulmaz (depo bile okunmaz). Hicbir zaman firlatmaz. Kapsam: refundEligibility'nin
// kabul ettigi OPEN/FAILED durumundaki, suresi ILERIDE dolacak siparis (depositFailed siparis artik
// iade edilemez sayilir ve alarm almaz).
//
// Uygunluk elle turetilmez: rozetin KENDI kurali (isPrivateOrderRefundable: refundEligibility + iade
// kaydi/isareti yok) siparisin suresinin hemen sonrasindaki ani icin degerlendirilir. Boylece rozet
// o ani sayacaksa alarm kurulur, sayamayacaksa (imzaci baska hesap, alicilar yolda, vb.) kurulmaz (T21 M4).
const PRIVATE_BADGE_ALARM_MARGIN_MS = 60 * 1000
async function scheduleRefundBadgeAlarm(orders) {
  try {
    if (!PRIVACY_ENABLED) return
    const { vaults } = await chrome.storage.local.get('vaults')
    const now = Date.now()
    let earliest = null
    for (const o of orders || []) {
      // Suresi zaten dolmus siparis rozette sayiliyor (uygunluk now > expirationUnix): alarm gerekmez.
      const exp = upcomingRefundExpiry(o, vaults, now)
      if (exp === null) continue
      const when = exp * 1000 + PRIVATE_BADGE_ALARM_MARGIN_MS
      if (earliest === null || when < earliest) earliest = when
    }
    if (earliest !== null) chrome.alarms?.create?.(PRIVATE_BADGE_ALARM, { when: earliest })
  } catch (e) {
    console.error('[private] rozet alarmi kurulamadi:', e)
  }
}

// Tek ucus: alarm tiki ile arayuzun PRIVATE_ORDERS istegi ayni anda gelirse ayni eski
// goruntuyle iki yoklama calismaz. Acik siparis surerken alarm yeniden kurulur (idempotent).
let pollInFlight = null

// SDK duz fetch kullanir, zaman asimi YOK: takili bir getOrder pollInFlight'i (ve iade
// kuyrugunu) sonsuza dek tutardi. Zaman asimi istegi iptal edemez ama beklemeyi birakir.
const PRIVATE_FETCH_TIMEOUT_MS = 20000
// Teklif yoklamadan agirdir (SilentSwap rota arar): kendi siniri. Canli olcum (2026-10-29): ilk teklif bazen 27-30 sn surer,
// tekrar denemede 1-3 sn. Chrome MV3 servis calisani 30 sn'den gec yanitlanan fetch'te sonlanabilir, bu yuzden sinir 30 sn'nin
// ALTINDA (providerFetch TIMEOUT_QUOTE_MS ile ayni, 28 sn); zaman asiminda YALNIZ teklif bir kez yeniden istenir (privateQuote).
// Takilirsa kullanici 'port kapandi' degil kodlu PRIVATE_PROVIDER_DOWN mesajini gorsun.
const PRIVATE_QUOTE_TIMEOUT_MS = 28000
function withPrivateTimeout(promise, ms = PRIVATE_FETCH_TIMEOUT_MS) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('PRIVATE_PROVIDER_DOWN'), { privateTimeout: true })), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}
// Zaman asimi: withPrivateTimeout'un kendi reddi ya da providerFetch'in AbortSignal.timeout'u (fetch AbortError / TimeoutError ile
// reddedilir). HTTP 5xx/429, ag hatasi ve SDK sinir hatalari zaman asimi DEGILDIR (yeniden denenmez).
const isPrivateTimeout = (e) => e?.privateTimeout === true || e?.name === 'AbortError' || e?.name === 'TimeoutError'
const privateGetOrder = async (params) => withPrivateTimeout(privacyClient().getOrder(params))

// Gizli akislarin (siparis, iade, uzlastirma) TEK saglayici kurucusu: her RPC istegi
// PRIVATE_RPC_TIMEOUT_MS ile sinirlidir (ethers FetchRequest zaman asimi; varsayilani 300 sn, ama Chrome
// 30 sn'den gec yanitli fetch'te SW'yi sonlandirir). Akis bitince destroyPrivateProvider cagrilir
// (ethers ilk istekte bir ag acilis dongusu baslatir; destroy edilmeyen saglayici her saniye yeniden dener).
function createPrivateProvider(rpcUrl) {
  const request = new ethers.FetchRequest(rpcUrl)
  request.timeout = PRIVATE_RPC_TIMEOUT_MS
  return new ethers.JsonRpcProvider(request)
}
function destroyPrivateProvider(provider) {
  try { provider?.destroy() } catch { /* en iyi caba */ }
}

// Bayrak kapaliyken bu fonksiyona ulasilmaz: alarm dinleyicisi ve PRIVATE_ORDERS kapisi once durur.
function pollPrivateOrders() {
  if (pollInFlight) return pollInFlight
  const run = (async () => {
    try {
      const polled = await refreshOpenOrders({ client: { getOrder: privateGetOrder } })
      // SW yeniden basladiysa bekleyen iade makbuzlari ve yatirmalar burada uzlastirilir.
      const orders = await reconcilePendingOrders(polled)
      await updatePrivateOrdersBadge(orders)
      if (orders.some((o) => isOpenOrder(o))) {
        await ensurePrivateOrdersAlarm()
      } else {
        chrome.alarms?.clear?.(PRIVATE_ORDERS_ALARM)
        await scheduleRefundBadgeAlarm(orders)
      }
      return orders
    } catch (e) {
      console.error('[private] yoklama basarisiz:', e)
      return listOrders()
    }
  })()
  pollInFlight = run
  const release = () => { if (pollInFlight === run) pollInFlight = null }
  run.then(release, release)
  return run
}

// Satirin teslim alanlari (ag, varlik, beklenen tutar, tahmin bayragi) siparis KAYDINDAN utils/privacy/orderDelivery.js'te
// (privateOrderDelivery) turetilir: surum 2 kesin, surumsuz kayit acik eski-kayit yolu, bilinmeyen surum hicbir alan uydurmaz.

// Liste, yoklamayi en fazla bu kadar bekler; bitmezse saklanan goruntuyle cevap verir. Yoklama
// arkada surer (tek ucus) ve depoyu guncellemeye devam eder: takili bir saglayici Siparisler
// ekranini kilitlemesin.
const PRIVATE_LIST_DEADLINE_MS = 3000

async function privateOrdersList(sendResponse) {
  try {
    let timer
    const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(null), PRIVATE_LIST_DEADLINE_MS) })
    const polled = await Promise.race([pollPrivateOrders(), deadline]).finally(() => clearTimeout(timer))
    const orders = polled || await listOrders()
    const { vaults } = await chrome.storage.local.get('vaults')
    const nowSec = Math.floor(Date.now() / 1000)
    sendResponse({
      success: true,
      orders: orders.map((o) => ({
        ticket: o.ticket,
        createdAt: o.createdAt,
        phase: orderPhase(o),
        payoutUsdc: o.summary?.payoutUsdc || null,
        ...privateOrderDelivery(o),
        // Islem turu ve yonu (kind: 'send' | 'fund' | 'swap' | 'bridge' | null), kaynak varlik ve karsi tarafin KULLANICININ KENDI hesabi olan adi/adresi: orderKind.js (kasadan, ag yok).
        ...privateOrderKind(o, vaults),
        outputAddress: o.outputAddress,
        sourceChainId: o.sourceChainId,
        // Yatirma zincirde dustu (hesaptan para cikmadi): ekran 'gonderilmedi' ipucunu bundan yazar.
        depositFailed: o.depositFailed === true,
        // Gosterim icin saklanan durum; YETKI iade aninda taze getOrder ile verilir.
        // Iadesi yazilmis siparis (refundTxHash kayit duzeyinde) bayat on-iade durumuyla tekrar uygun gorunmez.
        // Gonderilmis ama kaydi yazilamamis iade (privateRefundsSent) de gizler: tiklama zaten reddedilirdi.
        refundable: isPrivateOrderRefundable(o, vaults, nowSec),
        // Iade simdi kapali ama siparisin suresi dolunca acilacak: ekran "iade sure dolunca acilir"
        // ipucunu YALNIZ bunda yazar (baska hicbir nedenle bu vaat verilmez).
        refundOpensLater: upcomingRefundExpiry(o, vaults, nowSec * 1000) !== null,
        // Iade GONDERILDI ama makbuzu yok (belirsiz yayin dahil): ekran "onay bekleniyor" der, 'Iade edildi'
        // etiketine tek basina guvenilmez (hash kayit edilir edilmez faz 'refunded' olur).
        refundPending: isRefundPending(o) || isAtsRefundUnknown(o),
        // Iade gonderildi, makbuzu yok VE 24 saatlik sorgu ufku asildi: durum artik arkada izlenmiyor, ekran
        // "durumu bilinmiyor, destege yaz" der (sonsuza dek "onay bekleniyor" demez, T25 M5).
        refundStatusUnknown: (isRefundPending(o) || isAtsRefundUnknown(o)) && isRefundPastHorizon(o, nowSec * 1000),
        // Son iade zincirde basarisiz oldu (kayit temizlendi, Iade dugmesi geri geldi): ekran nedenini soyler.
        refundFailed: o.refundFailed === true && !o.refundTxHash,
      })),
    })
  } catch (e) {
    console.error('[private] liste basarisiz:', e)
    sendResponse({ success: false, error: privacyErrorCode(e) })
  }
}

// Iade para yollar: global islem kuyruguna girer (ayni hesabin baska bir gonderimiyle ayni
// nonce'u secmesin; es zamanli iki iade de sirayla yurur ve ikincisi kayitli hash'i gorur).
function privateRefund(message, sendResponse) {
  transactionQueue.push(() => runPrivateRefund(message, sendResponse))
  processQueue()
}

// Para gittikten sonraki kayit yazimi: bir kez yeniden denenir, yine olmazsa loglanir ve
// false doner. Hicbir durumda firlatmaz (cevabi basarisiz yapmamali).
async function persistPrivateOrder(order, what) {
  try {
    await upsertOrder(order)
    return true
  } catch {
    try {
      await upsertOrder(order)
      return true
    } catch (e) {
      console.error('[private] ' + what + ' kaydi yazilamadi:', e)
      return false
    }
  }
}

// Iade yatirmayla AYNI protokolu izler (T25 M2-I3): imzala -> kaydet -> yayinla. sendRefund imzali bayti
// ve hash'ini `recordRefund` ile verir; kayit (refundTxHash + ham bayt + bellek isareti) YAYINDAN ONCE
// yazilir. Yazilamazsa hicbir sey yayinlanmaz (cevap PRIVATE_FAILED, siparis yeniden iade edilebilir).
// Yayin sonucu belirsiz kalirsa (PRIVATE_REFUND_UNCONFIRMED) hash kayitlidir: siparis iade edilebilir
// gorunmez, uzlastirma ayni bayti yeniden yayinlar ve makbuzu bekler. Kesin ret (dugum islemi kabul
// etmedi) status-0 makbuzuyla ayni sekilde temizlenir.
async function runPrivateRefund(message, sendResponse) {
  let provider
  // Saglayici, makbuz beklemesi (settlePrivateRefund) baslayinca ona devredilir: beklemenin bitisinde destroy.
  let providerHandedOff = false
  // Kayit YAZILDIKTAN sonra atanir: hata yolu bunun varligina gore "para gitmis olabilir" der.
  let recordedHash = null
  let responded = false
  // ATS kolu: "iade suruyor" isareti yazildi mi (hata yolu: gonderilmedigi KESIN ise geri alinir) ve ucreti kim oduyor
  // (Gizli Hesap mi: ekran ATS Al dugmesini yalniz o zaman sunar).
  let atsMarked = false
  let atsPayerPrivate = false
  const { ticket } = message.message || {}
  try {
    // Kayit KUYRUK ICINDE okunur: onceki iade yazdiysa refundTxHash burada gorunur.
    const order = (await listOrders()).find((o) => o.ticket === ticket)
    if (!order) throw new Error('PRIVATE_UNSUPPORTED')
    const { vaults } = await chrome.storage.local.get('vaults')
    const source = accountByKey(vaults, order.sourceAccountKey)
    if (!source) throw new Error('PRIVATE_UNSUPPORTED')
    if (order.refundTxHash || order.refundAtsPendingAt || privateRefundsSent.has(ticket)) throw new Error('PRIVATE_REFUND_NOT_ALLOWED')

    // Yetki TAZE durumdan: saklanan goruntu ya da mesaj alanlari kullanilmaz.
    const state = pickOrderState(await privateGetOrder({ id: ticket, privacy: true, accessToken: order.accessToken || undefined }))
    if (!refundEligibility(state, source.address, Math.floor(Date.now() / 1000)).ok) throw new Error('PRIVATE_REFUND_NOT_ALLOWED')

    const chain = supported_chains.find((c) => Number(c.chainId) === Number(PAYOUT_CHAIN_ID))
    requireEvmChain(chain)
    provider = createPrivateProvider(chain.rpc[0].url)
    const wallet = await createWalletInstance(source, provider)

    if (PRIVATE_ORDER_ATS) {
      // ATS KOLU (sahip karari 2026-10-30): iadenin ag ucreti de ATS ile odenir, native coin (BNB) HICBIR kosulda kullanilmaz ve
      // yetersiz ATS'te native'e dusulmez. Op, yatirmanin kullandigi AYNI yoldan (executeAtsTransfer) KAYNAK hesaptan gider.
      atsPayerPrivate = source.key === findPrivateAccount(vaults)?.account?.key
      const { hash } = await sendRefundAts({
        wallet,
        gateway: state.gateway,
        ticket,
        atsQuote: ({ chainId, calls }) => quoteAtsTransfer({ chainId, rpcUrl: chain.rpc[0].url, address: source.address, calls, opKind: 'private' }),
        atsExecute: ({ chainId, calls, quoted, onRelayed }) => executeAtsTransfer({
          privateKey: wallet.privateKey, chainId, rpcUrl: chain.rpc[0].url, calls, quoted, opKind: 'private', onRelayed,
        }),
        // Op'tan HEMEN once kalici isaret: relay sonucu belirsiz kalirsa siparis iade edilebilir gorunmez ve ayni ticket
        // otomatik tekrar gonderilmez. Yazilamazsa FIRLATIR (hicbir sey gonderilmez).
        onBeforeSend: async () => {
          const now = Date.now()
          const ok = await persistPrivateOrder({
            ticket, refundAtsPendingAt: now, refundSender: source.address, refundVia: 'ats', refundFailed: false, state, updatedAt: now,
          }, 'iade')
          if (!ok) throw new Error('PRIVATE_FAILED')
          atsMarked = true
          privateRefundsSent.set(ticket, ATS_REFUND_PENDING)
        },
        // Op relay edilince (sonuc dogrulamasindan ONCE) zincir hash'i kaydedilir; isaret kalkar. Yazim basarisizsa isaret
        // depoda kalir (siparis yine iade edilemez, sunucu durumundan cozulur); bellek isareti hash'e gecer. Firlatmaz.
        onRecord: async (hash) => {
          privateRefundsSent.set(ticket, hash)
          recordedHash = hash
          const now = Date.now()
          await persistPrivateOrder({
            ticket, refundTxHash: hash, rawRefundTx: null, refundVia: 'ats', refundSender: source.address, refundAtsPendingAt: null,
            refundSentAt: now, refundConfirmed: false, refundFailed: false, state, updatedAt: now,
          }, 'iade')
        },
      })
      // UserOperationEvent success=true dogrulandi: iade zincirde, makbuz beklemesi gerekmez.
      await markPrivateRefundConfirmed(ticket)
      try {
        await updatePrivateOrdersBadge()
      } catch (e) {
        console.error('[private] iade rozeti yazilamadi:', e)
      }
      responded = true
      sendResponse({ success: true, hash })
      return
    }

    // NATIVE KOL (yalniz PRIVATE_ORDER_ATS kapaliyken; bugunku derlemelerde ulasilmaz).
    // Yayindan ONCE kayit: iade hash'i ve HAM imzali bayt (servis calisani yayin sirasinda olurse uzlastirma
    // ayni bayti yayinlar) tek yazimda kalicilasir. Kayit yazilamazsa FIRLATIR (hicbir sey yayinlanmaz).
    // Bellek isareti kayit basarili olunca konur: yazim basarisizken isaret olsaydi, hic yayinlanmamis iade
    // yuzunden siparis kalici olarak iade edilemez kalirdi.
    const recordRefund = async (hash, raw) => {
      const now = Date.now()
      const ok = await persistPrivateOrder({
        ticket, refundTxHash: hash, rawRefundTx: typeof raw === 'string' ? raw : null, refundSentAt: now,
        refundConfirmed: false, refundFailed: false, state, updatedAt: now,
      }, 'iade')
      if (!ok) throw new Error('PRIVATE_FAILED')
      privateRefundsSent.set(ticket, hash)
      recordedHash = hash
    }
    const { hash, wait } = await sendRefund({ wallet, gateway: state.gateway, ticket, onSubmitted: recordRefund })

    // Iade zincirde: bundan sonraki rozet hatasi cevabi basarisiz yapmaz.
    try {
      await updatePrivateOrdersBadge()
    } catch (e) {
      console.error('[private] iade rozeti yazilamadi:', e)
    }
    responded = true
    sendResponse({ success: true, hash })
    // Makbuz arkada beklenir (islem kuyrugunu TUTMAZ).
    if (typeof wait === 'function') {
      providerHandedOff = true
      settlePrivateRefund({ ticket, hash, wait, provider })
        .catch((e) => console.error('[private] iade sonucu islenemedi:', e))
    }
  } catch (e) {
    console.error('[private] iade basarisiz:', e, e?.cause)
    if (responded) return
    responded = true
    if (!recordedHash && atsMarked && e?.untracked === true) {
      // ATS: op'un calismis OLABILECEGI ama zincir hash'i olmayan red. Isaret depoda KALIR (siparis iade edilebilir gorunmez,
      // ayni ticket tekrar gonderilmez); uzlastirma sunucu durumundan cozer.
      try {
        await updatePrivateOrdersBadge()
      } catch (err) {
        console.error('[private] iade rozeti yazilamadi:', err)
      }
      sendResponse({ success: false, error: 'PRIVATE_REFUND_UNCONFIRMED' })
    } else if (!recordedHash) {
      // Hicbir sey yayinlanmadi (kayit yazilamadi, imza/ATS oncesi ret ya da ATS op'u hic kabul edilmedi): siparis yeniden iade
      // edilebilir. ATS isareti yazilmissa GERI ALINIR (yoksa siparis sonsuza dek "suruyor" kalirdi).
      if (atsMarked) await clearAtsRefundMarker(ticket)
      const code = privacyErrorCode(e)
      sendResponse(code === 'PRIVATE_INSUFFICIENT_ATS'
        ? { success: false, error: code, atsNeeded: e.atsNeeded ?? null, atsBalance: e.atsBalance ?? null, payerPrivate: atsPayerPrivate }
        : { success: false, error: code })
    } else if (e?.definitive === true) {
      // Dugum islemi KABUL ETMEDI: status-0 makbuzuyla ayni isleme (kayit temizlenir, Iade dugmesi geri gelir).
      await markPrivateRefundFailed(ticket, recordedHash)
      sendResponse({ success: false, error: privacyErrorCode(e) })
    } else {
      // BELIRSIZ: iade gitmis olabilir. Kayit hash'i tasir (siparis artik iade edilebilir gorunmez),
      // uzlastirma ayni bayti yeniden yayinlar ve makbuzu bekler.
      try {
        await updatePrivateOrdersBadge()
      } catch (err) {
        console.error('[private] iade rozeti yazilamadi:', err)
      }
      sendResponse({ success: false, error: 'PRIVATE_REFUND_UNCONFIRMED', txHash: recordedHash })
    }
  } finally {
    if (!providerHandedOff) destroyPrivateProvider(provider)
  }
}

// TRANSACTION_REPLACED / status-0 karar agaci ve yeni hash dogrulamasi: settlePrivateDeposit ve
// settlePrivateRefund AYNI karari kullanir, yan etkileri kendilerine aittir. Karar NEDENE gore
// verilir, e.receipt'e gore DEGIL (ethers o alana DEGISTIREN islemin makbuzunu koyar).
// Donus:
//  - { kind: 'failed' }: zincirde revert (makbuz tasiyan ret, status 0) ya da islem 'cancelled' /
//    'replaced' (nonce baska islemle doldu: bu islem OLMADI).
//  - { kind: 'repriced', newHash, receipt }: ayni islem yeni hash'le gitti; receipt yeni islemin
//    makbuzudur (olmayabilir).
//  - { kind: 'none' }: karar verilemez (makbuzsuz ag/zaman asimi reddi, bilinmeyen neden, gecersiz
//    yeni hash): kayit oldugu gibi kalir, yoklama/kurtarma cozer.
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/
// Makbuzu beklenen iade: gecerli bicimli refundTxHash'i var, ne onayli ne basarisiz isaretli.
// Bicimi bozuk (sunucudan gelen ya da bozuk) hash RPC'ye hic gitmez; kayit oldugu gibi kalir.
function isRefundPending(o) {
  return !!o?.refundTxHash && TX_HASH_RE.test(o.refundTxHash) && !o.refundConfirmed && !o.refundFailed
}
// ATS iadesi: "iade suruyor" isareti (refundAtsPendingAt) op'tan HEMEN once yazilir ve hash kaydedilince ya da gonderilmedigi KESIN
// olunca silinir. Isaret var, hash yoksa iade gitmis OLABILIR ama izlenemiyor: siparis iade edilebilir gorunmez ve ayni ticket
// bir daha gonderilmez; uzlastirma sunucu durumundan (state.refundTxHash) cozer (reconcileAtsRefundMarkers).
function isAtsRefundUnknown(o) {
  return !!o?.refundAtsPendingAt && !o.refundTxHash && !o.refundFailed
}
function decideWaitFailure(e) {
  if (e?.code !== 'TRANSACTION_REPLACED') return e?.receipt?.status === 0 ? { kind: 'failed' } : { kind: 'none' }
  if (e.reason === 'cancelled' || e.reason === 'replaced') return { kind: 'failed' }
  if (e.reason !== 'repriced') return { kind: 'none' }
  // Yeni hash degistiren islemin hash'idir; gecerli gorunmuyorsa kayda yazilmaz.
  const newHash = e.replacement?.hash || e.hash
  if (typeof newHash !== 'string' || !TX_HASH_RE.test(newHash)) return { kind: 'none' }
  return { kind: 'repriced', newHash, receipt: e.receipt }
}

// Iade makbuzu status 0 (ya da iade OLMADI): iade kaydi temizlenir (clearRefund: yapiskanligi asar,
// geri alinan hash lastFailedRefundTxHash'te kalir), refundFailed true yazilir, bellek isareti kalkar ve
// Iade dugmesi geri gelir. `hash` makbuzu sorgulanan iadenin hash'idir ve TEMIZLE-VE-KARSILASTIR icin
// kullanilir: kayit su an baska bir hash tasiyorsa (bu iade zaten temizlenmis, yenisi gonderilmis) kayit
// ve isaret DOKUNULMAZ. Isaret de yalniz kendi hash'iyle eslesirse kalkar. Temizleme gecici depo
// hatasina karsi BIR KEZ daha denenir (persistPrivateOrder gibi). Isaret yalniz temizleme BASARILI
// olunca kalkar: depo yazilamadiysa kayit hala refundTxHash tasir ve ikinci iade zaten reddedilir.
// Hicbir durumda firlatmaz.
async function markPrivateRefundFailed(ticket, hash) {
  try {
    let cleared
    try {
      cleared = await clearRefund(ticket, hash)
    } catch {
      cleared = await clearRefund(ticket, hash)
    }
    if (cleared && privateRefundsSent.get(ticket) === hash) privateRefundsSent.delete(ticket)
    await updatePrivateOrdersBadge()
  } catch (e) {
    console.error('[private] iade basarisizligi kaydedilemedi:', e)
  }
}

// ATS iadesi KESIN gonderilmedi (kabul/ucret/ag hatasi, op hic relay edilmedi): "iade suruyor" isareti geri alinir, siparis tekrar
// iade edilebilir. Isaret silinemezse (depo hatasi) bellek isareti KALIR: fail-closed (siparis iade edilebilir gorunmez).
async function clearAtsRefundMarker(ticket) {
  const ok = await persistPrivateOrder({ ticket, refundAtsPendingAt: null, updatedAt: Date.now() }, 'iade')
  if (ok && privateRefundsSent.get(ticket) === ATS_REFUND_PENDING) privateRefundsSent.delete(ticket)
  try {
    await updatePrivateOrdersBadge()
  } catch (e) {
    console.error('[private] iade rozeti yazilamadi:', e)
  }
  return ok
}

async function markPrivateRefundConfirmed(ticket) {
  try {
    await updateOrder(ticket, { refundConfirmed: true, rawRefundTx: null, updatedAt: Date.now() })
  } catch (e) {
    console.error('[private] iade onayi kaydedilemedi:', e)
  }
}

// Iade zincirde ve cevap gitti: makbuzu bekler, kaydi sonuca baglar. Hicbir durumda firlatmaz.
//  - status 1: refundConfirmed true.
//  - status 0 (ya da makbuz tasiyan ret): markPrivateRefundFailed.
//  - TRANSACTION_REPLACED (decideWaitFailure): 'cancelled'/'replaced' iade OLMADI demektir (temizlenir);
//    'repriced' ayni iade yeni hash'le gitti: kayit yeni hash'e tasinir, sonuc o makbuza gore.
//  - makbuzsuz diger ret (ag, zaman asimi) ve hic mine olmayan iade: kayit oldugu gibi kalir; SW
//    yeniden basladiktan sonra bu bellek ici bekleme kaybolur, reconcilePrivateRefunds her yoklamada
//    refundTxHash'li bu kayitlarin makbuzunu bir kez sorgular.
async function settlePrivateRefund({ ticket, hash, wait, provider }) {
  try {
    let receipt
    try {
      receipt = await wait()
    } catch (e) {
      const d = decideWaitFailure(e)
      if (d.kind === 'failed') {
        await markPrivateRefundFailed(ticket, hash)
        return
      }
      if (d.kind === 'none') return
      try {
        // Yeni hash: eski ham bayt artik gecersiz (nonce degistiren islemle doldu), yeniden yayinlanmaz.
        await updateOrder(ticket, { refundTxHash: d.newHash, rawRefundTx: null, updatedAt: Date.now() })
        // Kayit ve bellek isareti yeni hash'e tasinir: temizleme "kayittaki hash" ile eslesmeli. Yazim
        // basarisizsa kayit ESKI hash'te kalir ve temizleme de eskisiyle yapilir.
        if (privateRefundsSent.get(ticket) === hash) privateRefundsSent.set(ticket, d.newHash)
        hash = d.newHash
      } catch (err) {
        console.error('[private] yeni iade hash i kaydedilemedi:', err)
      }
      receipt = d.receipt
    }
    if (receipt?.status === 0) await markPrivateRefundFailed(ticket, hash)
    else if (receipt?.status === 1) await markPrivateRefundConfirmed(ticket)
  } finally {
    destroyPrivateProvider(provider)
  }
}

// SW yeniden basladiysa settlePrivateRefund'un bellek ici beklemesi yoktur: refundTxHash'li ama ne
// refundConfirmed ne refundFailed olan kayitlarin makbuzu yoklama basina BIR kez sorgulanir. Iade
// her zaman gateway zincirinde (PAYOUT_CHAIN_ID) gider; sorgu orada yapilir. status 1 -> refundConfirmed;
// status 0 -> canli status-0 makbuzuyla ayni isleme (sorgulanan hash'le temizle-ve-karsilastir: bu sirada
// kullanici yeni bir iade gonderdiyse o kayda dokunulmaz); makbuz yok / sorgu hatasi -> kayit degismez.
// Anahtar gerekmez (kilitli cuzdanda da calisir). Hicbir durumda firlatmaz.
//
// Tek zincir oldugu icin yoklama basina TEK saglayici kurulur ve yoklama bitince destroy() edilir
// (createPrivateProvider: istek basina 15 sn sinir). Her sorgu ayrica PRIVATE_RPC_TIMEOUT_MS ile sarilir;
// gecen sure `until`i asarsa kalan kayitlar atlanir (yigilmis kayitli takili dugum SW'yi tutmasin).
// `minAgeMs`: bu yastan genc iade kaydina dokunulmaz (acilis uzlastirmasi, canli akisla yarismasin).
// 24 saatlik ufuk: ufku asmis makbuzsuz iade DAKIKADA BIR sonsuza dek sorgulanmaz (hic madenlenmeyen iade RPC
// sorgusu uretmesin, spec 10.10 artigi). Ufuk duvar saati yasidir (updatedAt), servis calisaninin uyanik kalma suresi
// DEGIL: iade gonderilip tarayici 24 saatten uzun kapali kalirsa sorgu hic yapilmazdi ve revert eden iade 'iade edildi'
// kalir, Iade dugmesi geri gelmezdi (T24 M5). Bu yuzden ufku asmis kayit, TARAYICI OTURUMU basina BIR KEZ sorgulanir
// (chrome.storage.session: servis calisani yeniden basladiginda silinmez, tarayici kapaninca silinir); sorgulandiktan
// sonra bir daha sorgulanmaz. Oturum deposu okunamazsa ek sorgu YAPILMAZ (dakikalik sorgu firtinasindan kacinmak
// fail-safe yondur). Makbuzu olmayan iadenin ham imzali bayti gonderimden sonra 1 saate kadar yeniden yayinlanir
// (rebroadcastRawRefund); suresi dolan bayt hic yoklanmamis kayitlarda da silinir (sweepStaleRawRefunds).
const PRIVATE_REFUND_QUERY_HORIZON_MS = 24 * 60 * 60 * 1000
const PRIVATE_REFUND_QUERIED_KEY = 'private_refund_queried'
// Iade kaydinin yasi: iade yazimi updatedAt'i basar (yoklama acik olmayan siparisi guncellemez).
const privateRecordAge = (o, field, now) => {
  const t = o?.[field]
  return typeof t === 'number' && Number.isFinite(t) ? now - t : null
}
const refundRecordAge = (o, now) => privateRecordAge(o, 'updatedAt', now) ?? privateRecordAge(o, 'createdAt', now)
// Makbuzsuz iade sorgu ufkunu astiysa (yasi bilinmiyorsa asmadi sayilir): ekran "durumu bilinmiyor" der.
const isRefundPastHorizon = (o, now) => {
  const age = refundRecordAge(o, now)
  return age !== null && age > PRIVATE_REFUND_QUERY_HORIZON_MS
}
// Bu tarayici oturumunda sorgulanmis iade ticket'lari; okunamazsa null (ek sorgu yok).
async function loadQueriedRefunds() {
  try {
    if (typeof chrome.storage?.session?.get !== 'function') return null
    const got = await chrome.storage.session.get(PRIVATE_REFUND_QUERIED_KEY)
    const list = got?.[PRIVATE_REFUND_QUERIED_KEY]
    return new Set(Array.isArray(list) ? list : [])
  } catch (e) {
    // Sessiz DEGIL (T26 M2): oturum deposu bozuksa T24 M5 duzeltmesi (ufku asmis iade oturum basina bir kez
    // sorgulanir) devre disi kalir; markRefundQueried'in yazma hatasi gibi iz birakir.
    console.error('[private] iade sorgu isaretleri okunamadi, ufku asmis iade ek sorgulanmayacak:', e)
    return null
  }
}
async function markRefundQueried(queried, ticket) {
  if (!(queried instanceof Set)) return
  queried.add(ticket)
  try {
    await chrome.storage.session.set({ [PRIVATE_REFUND_QUERIED_KEY]: [...queried] })
  } catch (e) {
    console.error('[private] iade sorgu isareti yazilamadi:', e)
  }
}
function isRefundQueryable(o, now, minAgeMs = 0, queried = null) {
  if (!isRefundPending(o)) return false
  const age = refundRecordAge(o, now)
  if (age === null) return true
  if (age < minAgeMs) return false
  if (age <= PRIVATE_REFUND_QUERY_HORIZON_MS) return true
  // Ufku asti: yalniz bu tarayici oturumunda hic sorgulanmadiysa (T24 M5).
  return queried instanceof Set && !queried.has(o.ticket)
}

async function reconcilePrivateRefunds(orders, { minAgeMs = 0, until = Infinity, queried = null } = {}) {
  let provider
  try {
    const now = Date.now()
    const pending = (orders || []).filter((o) => isRefundQueryable(o, now, minAgeMs, queried))
    if (!pending.length) return
    const chain = supported_chains.find((c) => Number(c.chainId) === Number(PAYOUT_CHAIN_ID))
    requireEvmChain(chain)
    provider = createPrivateProvider(chain.rpc[0].url)
    for (const o of pending) {
      if (Date.now() >= until) break
      let receipt
      try {
        receipt = await withPrivateTimeout(provider.getTransactionReceipt(o.refundTxHash), PRIVATE_RPC_TIMEOUT_MS)
      } catch {
        continue
      }
      if (isRefundPastHorizon(o, now)) await markRefundQueried(queried, o.ticket)
      if (o.refundVia === 'ats') await settleAtsRefundReceipt(o, receipt)
      else if (receipt?.status === 1) await markPrivateRefundConfirmed(o.ticket)
      else if (receipt?.status === 0) await markPrivateRefundFailed(o.ticket, o.refundTxHash)
      else await rebroadcastRawRefund(provider, o)
    }
  } catch (e) {
    console.error('[private] iade makbuzlari uzlastirilamadi:', e)
  } finally {
    destroyPrivateProvider(provider)
  }
}

// ATS iadesinin makbuzu: paket islemi (tx) status 1 olsa bile op revert etmis olabilir; kesin sonuc EntryPoint'in UserOperationEvent
// success alanidir (kaynak hesabin olayi, ayni paketteki baska kullanicilarin op'lari sayilmaz). Olay okunamazsa BELIRSIZ kalir.
// Makbuz yoksa yeniden yayin YOKTUR (ATS iadesinin ham baytlari olmaz; bundler op'u zaten yayinladi). Firlatmaz.
async function settleAtsRefundReceipt(o, receipt) {
  if (receipt?.status === 0) return markPrivateRefundFailed(o.ticket, o.refundTxHash)
  if (receipt?.status !== 1) return undefined
  const cfg = getAtsConfig(PAYOUT_CHAIN_ID)
  let success = null
  try {
    success = cfg ? extractUserOpSuccess(receipt, cfg.entryPoint, null, o.refundSender) : null
  } catch (e) {
    console.error('[private] ATS iade olayi okunamadi:', e)
  }
  if (success === true) return markPrivateRefundConfirmed(o.ticket)
  if (success === false) return markPrivateRefundFailed(o.ticket, o.refundTxHash)
  return undefined
}

// "Iade suruyor" isaretli (hash'siz) ATS iadelerini sunucu durumundan cozer: siparisin taze durumu iade hash'i tasiyorsa kayit o
// hash'e gecer (sonrasinda makbuz uzlastirmasi sonucu belirler). Sunucu hala iade gormuyorsa isaret KALIR (24 saat sonra ekran
// "durumu bilinmiyor" der); otomatik yeniden gonderim YOKTUR. Hicbir durumda firlatmaz.
async function reconcileAtsRefundMarkers(orders, { until = Infinity } = {}) {
  for (const o of (orders || []).filter(isAtsRefundUnknown)) {
    if (Date.now() >= until) break
    try {
      const state = pickOrderState(await privateGetOrder({ id: o.ticket, privacy: true, accessToken: o.accessToken || undefined }))
      if (typeof state.refundTxHash !== 'string' || !TX_HASH_RE.test(state.refundTxHash)) continue
      const now = Date.now()
      const ok = await persistPrivateOrder({
        ticket: o.ticket, refundTxHash: state.refundTxHash, rawRefundTx: null, refundVia: 'ats', refundAtsPendingAt: null,
        refundConfirmed: false, refundFailed: false, state, updatedAt: now,
      }, 'iade')
      if (ok) privateRefundsSent.set(o.ticket, state.refundTxHash)
    } catch (e) {
      console.error('[private] ATS iade isareti cozulemedi:', e)
    }
  }
}

// Ham imzali bayt, kayitli hash'in imzali baytidir (keccak256(raw) === hash)? Hash ve bayt hep ayni yazimda
// yazilir; biri baska bir yolla degisirse (depo bozulmasi, gelecekteki bir kod yolu) "AYNI bayt" varsayimi cokmustur
// ve o bayt yayinlanmaz (T24 M2).
function rawMatchesHash(raw, hash) {
  try {
    return typeof raw === 'string' && typeof hash === 'string' && ethers.keccak256(raw).toLowerCase() === hash.toLowerCase()
  } catch {
    return false
  }
}

// Ham imzali bayti yeniden yayinlar (tum yeniden yayinlar bunu kullanir). Donus: 'sent' (kabul), 'known' ("already
// known": ayni islem havuzda, zararsiz), 'nonce-too-low' (bu nonce BASKA islemle kullanildi: bu bayt asla madenlenemez)
// ya da 'failed' (ag, zaman asimi, yetersiz bakiye, dusuk ucret...). "already known" disindaki her HATA loglanir
// (UI'ya gitmez): belirsiz bir hatayla kesin bir retin ayirt edilememesi sessiz kayiptir (T24 M1).
async function rebroadcastRawTx(provider, raw, what, ticket) {
  try {
    await withPrivateTimeout(provider.broadcastTransaction(raw), PRIVATE_RPC_TIMEOUT_MS)
    return 'sent'
  } catch (e) {
    if (isAlreadyKnown(e)) return 'known'
    console.error('[private] ' + what + ' ham baytlari yeniden yayinlanamadi (' + ticket + '):', e)
    return isNonceTooLow(e) ? 'nonce-too-low' : 'failed'
  }
}

// Makbuzu OLMAYAN iadenin ham imzali bayti (rawRefundTx) gonderimden sonra en fazla PRIVATE_REFUND_REBROADCAST_MS
// boyunca her turda bir kez yeniden yayinlanir: hash ayni oldugu icin "already known" ve ag hatalari zararsizdir
// (yayin yaniti kaybolduysa iade havuza hic girmemis olabilir). Sure dolunca bayt silinir ve yayin birakilir
// (spec 10.10 artigi): gonderim zamani bilinmiyorsa da silinir (fail-closed). Hash'e uymayan bayt ve "nonce too low"
// (bayt asla madenlenemez) de silinir. Hicbir durumda firlatmaz.
const PRIVATE_REFUND_REBROADCAST_MS = 60 * 60 * 1000
const isRefundWindowOver = (o, now) => {
  const sentAt = o?.refundSentAt
  return typeof sentAt !== 'number' || !Number.isFinite(sentAt) || now - sentAt >= PRIVATE_REFUND_REBROADCAST_MS
}
async function rebroadcastRawRefund(provider, o) {
  if (!o.rawRefundTx) return
  try {
    if (isRefundWindowOver(o, Date.now())) {
      await updateOrder(o.ticket, { rawRefundTx: null })
      return
    }
    if (!rawMatchesHash(o.rawRefundTx, o.refundTxHash)) {
      console.error('[private] ham iade baytlari kayitli hash ile uyusmuyor, silindi (' + o.ticket + ')')
      await updateOrder(o.ticket, { rawRefundTx: null })
      return
    }
    const outcome = await rebroadcastRawTx(provider, o.rawRefundTx, 'iade', o.ticket)
    if (outcome === 'nonce-too-low') await updateOrder(o.ticket, { rawRefundTx: null })
  } catch (e) {
    console.error('[private] ham iade baytlari islenemedi:', e)
  }
}

// Ham iade baytinin SUPURULMESI (T25 M4): iadesi onaylanmis/basarisiz/temizlenmis ya da yeniden yayin penceresi
// bitmis kaydin rawRefundTx'i, kimse yoklamamis olsa da (24 saatlik sorgu ufku ya da kapali iade siparisi alarmi
// yuzunden) depoda kalmaz. Yatirmadaki hasStaleRawDeposit ile ayni kural.
const hasStaleRawRefund = (o, now) => !!o?.rawRefundTx
  && (o.refundConfirmed === true || o.refundFailed === true || !o.refundTxHash || isRefundWindowOver(o, now))
async function sweepStaleRawRefunds(orders, now) {
  for (const o of (orders || []).filter((x) => hasStaleRawRefund(x, now))) {
    try {
      await updateOrder(o.ticket, { rawRefundTx: null })
    } catch (e) {
      console.error('[private] ham iade baytlari silinemedi:', e)
    }
  }
}

// YATIRMA uzlastirmasi (T24 M2-I1, M1-m3). Native yatirmanin ham imzali bayti siparis kaydinda
// (rawDepositTx) hash ile ayni yazimda saklanir; SW yayin sirasinda olurse bayti yalniz kayit tasir.
// Makbuzu henuz kaydedilmemis, gecerli yatirma hash'li ACIK her siparis icin (zincir basina TEK saglayici):
//  - status 1: yatirma madenlendi -> depositConfirmed, rawDepositTx silinir (SilentSwap yoklamasi surer).
//  - status 0: yatirma zincirde basarisiz -> markPrivateDepositFailed (kart varsa ONCHAIN_FAILED).
//  - makbuz yok, rawDepositTx var, teklif suresi dolmadi: AYNI bayt yeniden yayinlanir (gecen tur basina
//    BIR kez; "already known" zararsiz, hash ayni). Sure doldu (ya da bilinmiyor): rawDepositTx silinir
//    (gec yatirma 72 saatlik ufukla kapanir).
// Terminal/onayli/basarisiz siparisin kalan rawDepositTx'i de temizlenir. Hicbir durumda firlatmaz.
// Sunucuya bildirim (T24 M3): status-1 dalinda ve basarili yeniden yayindan sonra yatirma hash'i SilentSwap'e
// bildirilir (reportPrivateDeposit: en iyi caba, hata yutulur, sunucuda ayni hash tekrar zararsiz). Canli akis
// (afterPrivateDeposit) bildirmeden calisan oldurulduyse siparisin hash'ini sunucu hic duymazdi.
// Sorgu ufku (T24 M4): teklif suresinden PRIVATE_DEPOSIT_QUERY_GRACE_MS sonra hala makbuz gorulmediyse sorgu durur
// (72 saatlik siparis ufku siparisi sonra kapatir); aksi halde hic madenlenmeyen yatirma dakikada birkac kez
// sorgulanirdi. Yeniden yayin penceresi zaten teklif suresinde kapanir.
const PRIVATE_DEPOSIT_QUERY_GRACE_MS = 60 * 60 * 1000
function isDepositQueryable(o, now) {
  if (!o || typeof o.depositTxHash !== 'string' || !TX_HASH_RE.test(o.depositTxHash)) return false
  if (o.depositConfirmed === true || o.depositFailed === true || !isOpenOrder(o, now)) return false
  const expiresAt = o.summary?.expiresAtMs
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt) && now > expiresAt + PRIVATE_DEPOSIT_QUERY_GRACE_MS) return false
  const age = privateRecordAge(o, 'createdAt', now)
  return age === null || age >= PRIVATE_RECONCILE_MIN_AGE_MS
}
// Ham yatirma baytinin yeniden yayin penceresi teklif suresinde kapanir (suresi bilinmiyorsa kapali sayilir, fail-closed).
const isRawDepositWindowOver = (o, now) => {
  const expiresAt = o?.summary?.expiresAtMs
  return typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || now >= expiresAt
}
// Bayat bayt RPC olmadan silinir: onayli/basarisiz/kapanmis siparis YA DA yayin penceresi bitmis kayit (sorgu ufku
// yuzunden artik yoklanmayan, tarayici kapaliyken suresi dolan kayit dahil).
const hasStaleRawDeposit = (o, now) => !!o?.rawDepositTx
  && (o.depositConfirmed === true || o.depositFailed === true || !isOpenOrder(o, now) || isRawDepositWindowOver(o, now))

async function reconcilePrivateDeposits(orders, { until = Infinity } = {}) {
  try {
    const now = Date.now()
    for (const o of (orders || []).filter((x) => hasStaleRawDeposit(x, now))) {
      try {
        await updateOrder(o.ticket, { rawDepositTx: null })
      } catch (e) {
        console.error('[private] ham yatirma baytlari silinemedi:', e)
      }
    }
    const byChain = new Map()
    for (const o of (orders || []).filter((x) => isDepositQueryable(x, now))) {
      const id = Number(o.sourceChainId)
      byChain.set(id, [...(byChain.get(id) || []), o])
    }
    for (const [chainId, list] of byChain) {
      if (Date.now() >= until) break
      await reconcileDepositsOnChain(chainId, list, until)
    }
  } catch (e) {
    console.error('[private] yatirmalar uzlastirilamadi:', e)
  }
}

async function reconcileDepositsOnChain(chainId, list, until) {
  let provider
  try {
    const chain = supported_chains.find((c) => Number(c.chainId) === chainId)
    requireEvmChain(chain)
    provider = createPrivateProvider(chain.rpc[0].url)
    for (const o of list) {
      if (Date.now() >= until) break
      let receipt
      try {
        receipt = await withPrivateTimeout(provider.getTransactionReceipt(o.depositTxHash), PRIVATE_RPC_TIMEOUT_MS)
      } catch {
        continue
      }
      try {
        if (receipt?.status === 1) {
          // Once bildir (hata yutulur), sonra kaydet: yazim basarisiz olsa da sunucu duymus olur, sonraki tur tekrarlar.
          reportPrivateDeposit(o.ticket, o.depositTxHash, o.accessToken || undefined)
          await updateOrder(o.ticket, { depositConfirmed: true, rawDepositTx: null, updatedAt: Date.now() })
        } else if (receipt?.status === 0) {
          await markPrivateDepositFailedFromRecord(o, chainId)
        } else if (o.rawDepositTx) {
          await rebroadcastRawDeposit(provider, o)
        }
      } catch (e) {
        console.error('[private] yatirma uzlastirma yazimi basarisiz:', e)
      }
    }
  } catch (e) {
    console.error('[private] yatirma makbuzlari uzlastirilamadi:', e)
  } finally {
    destroyPrivateProvider(provider)
  }
}

// Makbuzsuz yatirmanin ham baytini yeniden yayinlar (tur basina BIR kez). Teklif suresi dolduysa (ya da bilinmiyorsa)
// bayt silinir: gec yatirma 72 saatlik ufukla kapanir. Hash'e uymayan bayt silinir ve yayinlanmaz. "nonce too low" ve
// makbuz hala yok: o nonce baska islemle kullanildi, bu bayt asla madenlenemez -> silinir. Basarili yayin ya da
// "already known" sonrasi yatirma hash'i sunucuya bildirilir.
async function rebroadcastRawDeposit(provider, o) {
  if (isRawDepositWindowOver(o, Date.now())) {
    await updateOrder(o.ticket, { rawDepositTx: null })
    return
  }
  if (!rawMatchesHash(o.rawDepositTx, o.depositTxHash)) {
    console.error('[private] ham yatirma baytlari kayitli hash ile uyusmuyor, silindi (' + o.ticket + ')')
    await updateOrder(o.ticket, { rawDepositTx: null })
    return
  }
  const outcome = await rebroadcastRawTx(provider, o.rawDepositTx, 'yatirma', o.ticket)
  if (outcome === 'sent' || outcome === 'known') reportPrivateDeposit(o.ticket, o.depositTxHash, o.accessToken || undefined)
  else if (outcome === 'nonce-too-low') await updateOrder(o.ticket, { rawDepositTx: null })
}

// Kayittaki yatirma zincirde basarisiz: kart VARSA (kayitli cardTxId ile) ONCHAIN_FAILED olur, yoksa
// yeni kart yaratilmaz (temizlenmis gecmis); kayit markPrivateDepositFailed ile terminal olur.
async function markPrivateDepositFailedFromRecord(o, chainId) {
  let txId
  if (o.cardTxId) {
    try {
      const stored = await chrome.storage.local.get(CURRENT_TRANSACTIONS)
      const cards = stored?.[CURRENT_TRANSACTIONS]
      if (Array.isArray(cards) && cards.some((t) => t?.id === o.cardTxId)) txId = o.cardTxId
    } catch { /* kart okunamadi: yalniz kayit isaretlenir */ }
  }
  await markPrivateDepositFailed({
    ticket: o.ticket, txId, cardSide: o.cardSide,
    meta: { ...txErrorMeta('ONCHAIN_FAILED'), txHash: o.depositTxHash, chainId, type: 'Transaction' },
  })
}

// Bekleyen iade makbuzu / yatirma varsa uzlastirir ve sonucun listeye yansimasi icin kayitlari yeniden okur;
// yoksa listeyi AYNI nesne olarak doner. Yoklama ve SW acilisi AYNI yolu kullanir (T21 M3).
async function reconcilePendingOrders(orders, { minAgeMs = 0, until = Date.now() + PRIVATE_STARTUP_RECONCILE_DEADLINE_MS } = {}) {
  const now = Date.now()
  const queried = await loadQueriedRefunds()
  const refundWork = orders.some((o) => isRefundQueryable(o, now, minAgeMs, queried))
  const staleRefundBytes = orders.some((o) => hasStaleRawRefund(o, now))
  const depositWork = orders.some((o) => isDepositQueryable(o, now) || hasStaleRawDeposit(o, now))
  // ATS iade isareti: yalniz 24 saatlik ufuk icinde sorgulanir (iade makbuzu sorgusuyla ayni).
  const atsMarkerWork = orders.some((o) => isAtsRefundUnknown(o) && !isRefundPastHorizon(o, now))
  if (!refundWork && !staleRefundBytes && !depositWork && !atsMarkerWork) return orders
  if (staleRefundBytes) await sweepStaleRawRefunds(orders, now)
  if (atsMarkerWork) await reconcileAtsRefundMarkers(orders.filter((o) => !isRefundPastHorizon(o, now)), { until })
  if (refundWork) await reconcilePrivateRefunds(orders, { minAgeMs, until, queried })
  if (depositWork) await reconcilePrivateDeposits(orders, { until })
  return listOrders()
}

// Yatirma hatalari kart metnine: bilinen iki bakiye kodu mevcut kartlara baglanir,
// gerisi jenerik hata karti olarak kalir.
const PRIVATE_TX_ERROR_CODES = {
  PRIVATE_INSUFFICIENT_BALANCE: 'INSUFFICIENT_TOKEN_BALANCE',
  PRIVATE_INSUFFICIENT_GAS: 'INSUFFICIENT_NATIVE',
}

// Es zamanli iki gizli siparis (ya da ayni hesabin bir swap/bridge'i) ayni nonce'u
// secmesin diye global islem kuyruguna girer, tum gonderenler gibi (swap, bridge, sendTxInternal).
function privateOrder(message, sendResponse) {
  const { ticket } = message.message || {}
  if (privateOrdersInFlight.has(ticket) || privateOrdersConsumed.has(ticket)) {
    sendResponse({ success: false, error: 'PRIVATE_ORDER_IN_PROGRESS' })
    return
  }
  privateOrdersInFlight.add(ticket)
  transactionQueue.push(() => runPrivateOrder(message, sendResponse))
  processQueue()
}

// Yatirma ZINCIRE gittikten (ya da gitmis olabilecegi bilindikten) sonraki adimlar; hicbir
// durumda firlatmaz. Sunucuya yatirma hash'i bildirilir (en iyi caba: SDK ve burasi hatayi
// yutar, tekrar denenmez), yoklama alarmi kurulur ve rozet yenilenir. Native ve ATS kollari
// ayni yardimciyi kullanir.
function reportPrivateDeposit(ticket, hash, accessToken) {
  try {
    Promise.resolve(privacyClient().reportDepositTransaction({ id: ticket, privacy: true, accessToken }, hash)).catch(() => {})
  } catch { /* en iyi caba */ }
}

async function afterPrivateDeposit(ticket, hash, accessToken) {
  reportPrivateDeposit(ticket, hash, accessToken)
  try {
    await ensurePrivateOrdersAlarm()
    await updatePrivateOrdersBadge()
  } catch (e) {
    console.error('[private] alarm/rozet kurulamadi:', e)
  }
}

async function runPrivateOrder(message, sendResponse) {
  const { ticket, gas = 'native', atsQuoted } = message.message || {}
  const txId = uniqueKey()
  let queued = false
  let responded = false
  let chainIdForCard
  let sentHash = null
  let accessToken
  // Kart, siparisin KABUL EDILDIGI tarafa (Gizli Hesap) yazilir; yazim anindaki aktif hesaba
  // degil: kuyrukta beklerken kullanici normal moda gecmis olabilir.
  let cardSide
  let provider
  // Saglayici, makbuz beklemesi (settlePrivateDeposit) baslayinca ona devredilir: beklemenin bitisinde destroy.
  let providerHandedOff = false
  try {
    const rec = await loadQuoteRecord(chrome.storage.session, ticket)
    if (!rec) throw new Error('PRIVATE_QUOTE_NOT_FOUND')
    // Surumsuz teklif kaydi okunmaz (E4): eklenti guncellenmeden once alinmis bir teklif yeni teklifle yenilenir. Eski-kayit yolu
    // yoktur; para yolunda olu kod olmasin.
    if (rec.deliveryVersion !== DELIVERY_VERSION) throw new Error('PRIVATE_QUOTE_NOT_FOUND')
    accessToken = rec.quote?.accessToken
    // Kayit icin gereken her sey yayindan ONCE hesaplanir: yayindan sonra bir hesap hatasi
    // gonderilmis yatirmayi basarisiz gostermemeli.
    // Teslim tokeni kayittan (chainId dahil, K4): ozetin agi/sembolu/ondaligi ve imza oncesi beklenti buradan.
    // Bozuk kayit yayindan ONCE PRIVATE_UNSUPPORTED.
    const outputToken = deliveryTokenFromRecord(rec)
    // Hisse teslimi siparis aninda da reddedilir (eski/elle yazilmis kayit); yurutucuye, cuzdana ve imzaya varmadan.
    if (isStockDeliveryToken(outputToken.chainId, outputToken.address)) throw new Error('PRIVATE_UNSUPPORTED')
    const { vaults } = await chrome.storage.local.get('vaults')
    const source = accountByKey(vaults, rec.sourceAccountKey)
    if (!source) throw new Error('PRIVATE_UNSUPPORTED')
    // Kapali ag siparis aninda da reddedilir (derleme listesi teklifle siparis arasinda degismis olabilir); saglayiciya, cuzdana ve
    // yurutucuye varmadan. Ekran, kayittaki KAYNAK hesaptan ve kayittaki cikti adresinden turetilir (kaynak Gizli Hesap VE cikti baska bir adres ise 'send'; kendine teslimde 'fund').
    const screen = deliveryScreenOf(source, vaults, rec.outputAddress)
    if (!isDeliveryChainOpen(screen, outputToken.chainId)) throw new Error('PRIVATE_CHAIN_CLOSED')
    // Teslim degismezi (1.10, sahip karari 2026-10-30): Gizli Hesap'a teslim edilen (screen === 'fund': Para yukle, kendine Takas/Kopru) varlik yalniz Gonder ile cikabilecek olandir (Gonder kaynagi varliklari; yerel coin gaz istisnasi yok, ag ucreti ATS).
    if (screen === 'fund' && !privateFundDeliverable(outputToken)) throw new Error('PRIVATE_UNSUPPORTED')
    // K4 siparis aninda da: bayrak kapaliyken saklanan yerel coin (BNB, ETH...) kaydi hicbir saglayici/cuzdan/yurutucu cagrisina varmaz.
    if (isNativeDeliveryToken(outputToken) && !PRIVATE_DEST_NATIVE) throw new Error('PRIVATE_UNSUPPORTED')
    const summary = quoteSummary(rec.quote, outputToken)
    if ((await listOrders()).some((o) => o.ticket === ticket)) throw new Error('PRIVATE_ORDER_IN_PROGRESS')
    if (gas !== 'native' && gas !== 'ats') throw new Error('PRIVATE_UNSUPPORTED')
    if (gas === 'ats' && (!PRIVATE_ORDER_ATS || !isAtsChain(rec.sourceChainId))) throw new Error('PRIVATE_UNSUPPORTED')

    if (!accountHasEvm(source)) throw new Error('PRIVATE_EVM_ONLY')
    cardSide = findPrivateAccount(vaults)?.account?.key
    if (!cardSide) throw new Error('PRIVATE_UNSUPPORTED')
    const chain = supported_chains.find((c) => Number(c.chainId) === Number(rec.sourceChainId))
    requireEvmChain(chain)
    chainIdForCard = chain.chainId
    provider = createPrivateProvider(chain.rpc[0].url)
    const wallet = await createWalletInstance(source, provider)

    updateTxStatus(txId, 'queued', { chainId: chain.chainId, type: 'Transaction' }, cardSide).catch(() => {})
    queued = true

    // Kayit (siparis satiri) iki yerden yazilir; FARK evredir:
    //  - native: yurutucu hash'i IMZADAN sonra, YAYINDAN ONCE verir. Yazim (bir yeniden denemeyle)
    //    iki kez de basarisiz olursa FIRLATIR: hicbir sey yayinlanmaz, para gitmedi, ticket
    //    kullanilabilir kalir (cevap PRIVATE_FAILED). Basarili yazimdan sonra ticket tuketilmistir.
    //  - ats: yurutucu hash'i op relay EDILDIKTEN sonra verir (yatirma zaten gitti; relay
    //    success:false dese de islem hash'i vardir ve belirsiz sayilir). Burada firlatilmaz: iki
    //    yazim da basarisiz olsa da ticket bellekte "tuketildi" isaretlenir. Iki evre bilerek ayri.
    // `raw`: native yatirmanin HAM imzali bayti (yurutucu ikinci arguman olarak verir). Hash ile AYNI yazimda
    // kalicilasir: yayin sirasinda SW olurse uzlastirma ayni bayti yeniden yayinlayabilir (T24 M2-I1).
    // `cardTxId`/`cardSide`: yatirma sonradan zincirde basarisiz cikarsa karti bulmak icin (T24 M1-m3).
    const recordDeposit = async (h, raw) => {
      const now = Date.now()
      const order = {
        ticket,
        accessToken: rec.quote.accessToken || null,
        sourceAccountKey: source.key,
        sourceChainId: Number(chain.chainId),
        outputAddress: rec.outputAddress,
        summary,
        // Kayit surumu (D5): sunucu yankisi degil secimden yazilan summary.dest.chainId bu surumle okunur; sourceChainId yatirma
        // (kaynak) zinciri olarak 56 kalir ve teslim agiyla birlesmez.
        deliveryVersion: DELIVERY_VERSION,
        gas,
        depositTxHash: h,
        rawDepositTx: gas === 'native' && typeof raw === 'string' ? raw : null,
        cardTxId: txId,
        cardSide,
        status: 'AWAITING_DEPOSIT',
        state: null,
        refundTxHash: null,
        createdAt: now,
        updatedAt: now,
      }
      if (gas === 'ats') {
        sentHash = h
        privateOrdersConsumed.add(ticket)
        await persistPrivateOrder(order, 'siparis')
      } else {
        if (!(await persistPrivateOrder(order, 'siparis'))) throw new Error('PRIVATE_FAILED')
        sentHash = h
        privateOrdersConsumed.add(ticket)
      }
      // Teslim edilen token'in satiri Gizli Hesap'in o agdaki kovasina yazilir (E13: tek yazici arka plan; popup kapansa da yazilir).
      // Teslim Gizli Hesap'a dusen her yolda (screen === 'fund': Para yukle, kendine Takas/Kopru); Gonder'de teslim baska birinin adresine gider ve yazilmaz. Siparis kaydi YAZILDIKTAN sonra ve
      // EN IYI CABA: yazici hata verse ya da firlatsa da siparis ve yatirma etkilenmez. Bedel: native gazda bu nokta yayindan ONCE
      // gelir; yayin kesin reddedilirse (e.definitive, markPrivateDepositFailed yolu) satir kovada kalir: zararsiz (bakiye 0) ve
      // kullanici mevcut "token kaldir" akisiyla siler (eski popup yazicisi yalniz basaridan sonra yazardi).
      if (screen === 'fund') {
        try {
          await addDeliveredTokenToPrivateBucket({ privateAccountKey: cardSide, token: outputToken })
        } catch (e) {
          console.error('[private] teslim tokeni yazilamadi:', e)
        }
      }
      updateTxStatus(txId, 'processing', { txHash: h, chainId: chain.chainId, type: 'Transaction' }, cardSide).catch(() => {})
    }

    const { hash, wait } = await executePrivateDeposit({
      quote: rec.quote,
      wallet,
      gas,
      // Imza oncesi sabitleme: saklanan istek beklentileri (alici, tutar, rota) ve imzalayan
      // cuzdan; inputAddress'i yurutucu cuzdandan ekler.
      expected: {
        sourceChainId: rec.sourceChainId,
        sourceAsset: rec.sourceAsset,
        payoutUsdc: rec.payoutUsdc,
        outputToken,
        outputAddress: rec.outputAddress,
      },
      // onRelayed yurutucudendir: op relay edilince yatirma kaydi sonuc dogrulamasindan ONCE yazilir.
      atsExecute: ({ chainId, calls, onRelayed }) => executeAtsTransfer({
        privateKey: wallet.privateKey, chainId, rpcUrl: chain.rpc[0].url, calls, quoted: atsQuoted, opKind: 'private', onRelayed,
      }),
      // ATS ucret teklifinin dondurdugu artik izin (BigInt): yurutucu ayni cagri listesini kurar, izni yeniden OKUMAZ. Kayitta
      // yoksa ya da bozuksa undefined: yurutucu izni o anda okur. Native kol bunu kullanmaz.
      atsAllowanceRaw: gas === 'ats' && typeof rec.atsAllowanceRaw === 'string' && /^\d+$/.test(rec.atsAllowanceRaw) ? BigInt(rec.atsAllowanceRaw) : undefined,
      onSubmitted: recordDeposit,
    })

    // Bundan sonra HICBIR sey cevabi degistirmez: yatirma zincirde. Sunucuya bildirim en iyi
    // caba (SDK hatayi yutar); yatirimin sunucuya zincirden de yansidigi bir VARSAYIMDIR, dogrulanmadi.
    await afterPrivateDeposit(ticket, hash, accessToken)
    responded = true
    sendResponse({ success: true, ticket, hash })

    // Onay beklemesi kuyrugu TUTMAZ: cevap yukarida gitti, kart arkada guncellenir.
    const cardMeta = { txHash: hash, chainId: chain.chainId, type: 'Transaction' }
    if (wait) {
      providerHandedOff = true
      settlePrivateDeposit({ ticket, txId, cardMeta, cardSide, accessToken, wait, provider })
        .catch((e) => console.error('[private] yatirma sonucu islenemedi:', e))
    } else {
      updateTxStatus(txId, 'success', cardMeta, cardSide).catch(() => {})
    }
  } catch (e) {
    // Ham hata ve asil nedeni (e.cause: approve zaman asimi/revert, kayit yazimi, yayin hatasi)
    // teshis icin loglanir; arayuze yalniz kod gider (privacyErrorCode).
    console.error('[private] siparis basarisiz:', e, e?.cause)
    // onchainFailed: yurutucu bu yatirmanin zincirde status-0 makbuzuyla basarisiz oldugunu SOYLER
    // (nonce-too-low sonrasi makbuz sorgusu); kart, canli status-0 makbuzuyla (settlePrivateDeposit) AYNI
    // ONCHAIN_FAILED hatasini alir (T21 M6). Cevap kodu degismez (PRIVATE_FAILED).
    const failedMeta = (code, onchainFailed = false) => ({
      ...txErrorMeta(onchainFailed ? 'ONCHAIN_FAILED' : (PRIVATE_TX_ERROR_CODES[code] || null)), chainId: chainIdForCard, type: 'Transaction',
    })
    if (sentHash && gas === 'native') {
      // Kayit yayindan ONCE yazildi; yurutucu yayin sonucunu hash'li hatayla bildirir.
      if (responded) return
      responded = true
      const cardMeta = { txHash: sentHash, chainId: chainIdForCard, type: 'Transaction' }
      if (e?.definitive === true) {
        // Dugum islemi KABUL ETMEDI: para gitmedi. Kayit "yatirma basarisiz" isaretlenir (terminal:
        // rozet ve yoklama bu siparis icin biter); ticket yeniden gonderilmez, yeni teklif alinir.
        const code = privacyErrorCode(e)
        await markPrivateDepositFailed({ ticket, txId, meta: { ...failedMeta(code, e?.onchainFailed === true), txHash: sentHash }, cardSide })
        sendResponse({ success: false, error: code })
      } else {
        // BELIRSIZ (ag/zaman asimi/bilinmeyen): islem gitmis olabilir. Kayit acik kalir, yoklama
        // karar verir; kart hash'iyle 'processing' kalir. Kullanici tekrar denemeden once
        // Gizli islemler'e bakmali.
        updateTxStatus(txId, 'processing', cardMeta, cardSide).catch(() => {})
        await afterPrivateDeposit(ticket, sentHash, accessToken)
        sendResponse({ success: false, error: 'PRIVATE_DEPOSIT_UNCONFIRMED', txHash: sentHash })
      }
    } else if (sentHash) {
      // ATS: op relay edildi (hash kayitli) ama sonuc dogrulanamadi ya da relay "basarisiz" dedi
      // (islem yine de calismis olabilir). Hata cevabi basarisiz yapmaz: cevap basari + hash kalir,
      // kart 'processing' kalir ve runPendingRecovery / siparis yoklamasi sonucu cozer. Sunucu
      // bildirimi, alarm ve rozet burada da yapilir (afterPrivateDeposit hata yolunda atlanmaz).
      await afterPrivateDeposit(ticket, sentHash, accessToken)
      if (!responded) { responded = true; sendResponse({ success: true, ticket, hash: sentHash }) }
    } else {
      const code = privacyErrorCode(e)
      // ATS op'u gitti ama zincir hash'i yok (belirsiz): izlenemez, ama ayni ticket ikinci kez
      // gonderilmemeli. Kayit yazilmaz; ticket yalniz bellekte tuketilmis kalir (B:M8).
      if (gas === 'ats' && e?.message === 'PRIVATE_DEPOSIT_UNCONFIRMED') privateOrdersConsumed.add(ticket)
      if (queued) updateTxStatus(txId, 'error', failedMeta(code), cardSide).catch(() => {})
      // Cevap kodu: hash'siz ATS belirsizligi izlenemez (UNTRACKED); kart/ticket davranisi ayni kalir.
      const responseCode = gas === 'ats' && e?.message === 'PRIVATE_DEPOSIT_UNCONFIRMED' ? 'PRIVATE_DEPOSIT_UNTRACKED' : code
      if (!responded) sendResponse({ success: false, error: responseCode })
    }
  } finally {
    privateOrdersInFlight.delete(ticket)
    if (!providerHandedOff) destroyPrivateProvider(provider)
  }
}

// Yatirma zincirde ve cevap gitti: makbuzu bekler, karti ve kaydi sonuca baglar. Hicbir
// durumda firlatmaz (cagiran .catch ile de korur).
//  - makbuz status 0 (ya da makbuz tasiyan ret): yatirma zincirde REVERT oldu -> kart
//    ONCHAIN_FAILED, kayit "depositFailed" + terminal durum (rozet/yoklama temizlenir).
//  - TRANSACTION_REPLACED: karar NEDENE gore verilir, e.receipt'e gore DEGIL (ethers o alana
//    DEGISTIREN islemin makbuzunu koyar). 'repriced': ayni yatirma yeni hash'le gitti -> kayit ve
//    kart yeni hash'e tasinir, sunucuya yeni hash bildirilir, sonuc o makbuza gore. 'cancelled' /
//    'replaced': yatirma OLMADI (nonce baska islemle doldu) -> kart ONCHAIN_FAILED, kayit terminal.
//  - makbuzsuz diger ret (dusme, ag): kart 'processing' kalir, runPendingRecovery cozer.
//  - basari: sunucuya yatirma bir kez daha bildirilir (ilk bildirim madenlenmeden gitmisti;
//    idempotent), kart 'success'.
async function settlePrivateDeposit({ ticket, txId, cardMeta, cardSide, accessToken, wait, provider }) {
  try {
    await settlePrivateDepositNow({ ticket, txId, cardMeta, cardSide, accessToken, wait })
  } finally {
    destroyPrivateProvider(provider)
  }
}

async function settlePrivateDepositNow({ ticket, txId, cardMeta, cardSide, accessToken, wait }) {
  const markFailed = () => markPrivateDepositFailed({ ticket, txId, meta: { ...txErrorMeta('ONCHAIN_FAILED'), ...cardMeta }, cardSide })
  let receipt
  try {
    receipt = await wait()
  } catch (e) {
    const d = decideWaitFailure(e)
    if (d.kind === 'failed') {
      await markFailed()
      return
    }
    if (d.kind === 'none') return
    try {
      // Yeni hash: eski ham bayt artik gecersiz (nonce degistiren islemle doldu), yeniden yayinlanmaz.
      await updateOrder(ticket, { depositTxHash: d.newHash, rawDepositTx: null, updatedAt: Date.now() })
    } catch (err) {
      console.error('[private] yeni yatirma hash i kaydedilemedi:', err)
    }
    cardMeta = { ...cardMeta, txHash: d.newHash }
    reportPrivateDeposit(ticket, d.newHash, accessToken)
    receipt = d.receipt
    if (!receipt) {
      updateTxStatus(txId, 'processing', cardMeta, cardSide).catch(() => {})
      return
    }
  }
  if (receipt && receipt.status === 0) {
    await markFailed()
    return
  }
  reportPrivateDeposit(ticket, cardMeta.txHash, accessToken)
  // Makbuz goruldu (status 1): ham bayt artik gereksiz, uzlastirma bu siparisi bir daha sorgulamaz.
  if (receipt?.status === 1) {
    try {
      await updateOrder(ticket, { depositConfirmed: true, rawDepositTx: null, updatedAt: Date.now() })
    } catch (err) {
      console.error('[private] yatirma onayi kaydedilemedi:', err)
    }
  }
  await updateTxStatus(txId, 'success', cardMeta, cardSide)
}

// Yatirma basarisiz (zincirde revert ya da dugum reddi): kart hata olur, kayit terminal
// 'ABORTED' + depositFailed olur (yoksa kayit sonsuza dek acik sayilir: rozet ve dakikalik
// yoklama biter) ve rozet yenilenir. Kayit yoksa olusturulmaz (updateOrder). Firlatmaz.
async function markPrivateDepositFailed({ ticket, txId, meta, cardSide }) {
  // txId yoksa (kart kaydi bulunamadi: uzlastirma) kart yazilmaz.
  if (txId) {
    try {
      await updateTxStatus(txId, 'error', meta, cardSide)
    } catch (e) {
      console.error('[private] yatirma karti yazilamadi:', e)
    }
  }
  try {
    await updateOrder(ticket, { depositFailed: true, status: 'ABORTED', rawDepositTx: null, updatedAt: Date.now() })
    await updatePrivateOrdersBadge()
  } catch (e) {
    console.error('[private] yatirma basarisizligi kaydedilemedi:', e)
  }
}

// --- XSTOCKS / CoW AL-SAT (spec docs/superpowers/specs/2026-10-10-xstocks-entegrasyonu-design.md §5.5, §5.12; K1, K3, K7, K10, K13) ---
//
// Isleyiciler INCEDIR: kapi (messageGate + bayrak) dagiticida, is mantigi utils/cow/*.js icinde.
// Imza hesabi ve HER tutar yalniz arka plan kaydindan gelir: mesajdaki `account` NESNESI hic
// kullanilmaz (resolveAccount mesaji oldugu gibi kabul ettigi icin bu aksiyonlarda CAGRILMAZ);
// aktif hesap `chrome.storage.local.active_account`tan okunur. Log yalniz kod yazar
// (govde / imza / mesaj yazilmaz).

// Tembel ve TEK ornek: createCowApi() seri kuyrugu SW omru boyunca paylasilmali (iki yoklama + teklif
// CoW hiz sinirini birlikte tuketir).
let cowRuntime = null
// Iade talebi (POST /cow/refund-claim) cuzdanin kendi API'sine gider (TON kurtarma ile ayni taban).
const COW_REFUND_API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// Ilk alim kapisi -- CoW baglayicisi (K31). Servis ve onay katmanlari kapiyi BURADAN sorar (gate: cowStockGate). Karar yetkili
// arka plan kapisinda (getStockGate().evaluate); burada yalniz CoW'a ozgu iki denetim eklenir:
//  1. hisse olarak taninmayan adres (ok:true, stock:false) GECMEZ: CoW Al'i yalniz katalogdaki xStock icindir, tanimsiz adres
//     kapiyi atlatamaz (fail-closed);
//  2. servislere yalniz { ok, reason } doner. Karar hesaba bagli degildir (K39): imza hesabi ile kayit sahibinin esitligini
//     kapi degil dort bagimsiz denetim yapar (checkQuote, service, approve, cowFeeApproveChange).
// COW_FEE_*, settleCowFeesSafe, claimRefundsSafe ve poller bu islevi CAGIRMAZ (hisse uretmezler; K14, K31).
async function cowStockGate({ chainId, stockAddress }) {
  const g = await getStockGate().evaluate({ chainId, outAddress: stockAddress })
  if (!g.ok) return { ok: false, reason: g.reason }
  if (g.stock !== true) return { ok: false, reason: 'CHECK_FAILED' }
  return { ok: true }
}

function getCowRuntime() {
  if (cowRuntime) return cowRuntime
  const api = createCowApi()
  const chain = createCowChain()
  const reference = createCowReference({ chain })
  // Teklif deposu chrome.storage.session'a bagli (kasa kilitlenince / tarayici kapaninca silinir).
  const quoteStore = {
    newQuoteId: cowQuoteStore.newQuoteId,
    saveQuote: (record) => cowQuoteStore.saveQuote(record, { storage: chrome.storage.session }),
    claimQuote: (args) => cowQuoteStore.claimQuote({ ...args, storage: chrome.storage.session }),
    peekQuoteForApprove: (args) => cowQuoteStore.peekQuoteForApprove({ ...args, storage: chrome.storage.session }),
    // Salt okunur (claim ETMEZ, consumed yazmaz): emir kapisi teklifi yakmadan kararini kayittan verir (spec 5.6).
    peekQuote: ({ quoteId }) => cowQuoteStore.getQuote(quoteId, { storage: chrome.storage.session }),
  }
  const pendingRows = {
    save: (row) => saveOrUpdateTxInStorage(row),
    remove: removeCowPendingRow,
    resolve: resolveCowPendingRow,
  }
  const cowChainRpc = (chainId) => {
    const found = supported_chains.find((c) => Number(c.chainId) === Number(chainId))
    if (!found) throw new Error('Unsupported chain')
    requireEvmChain(found)
    return found.rpc[0].url
  }
  const approve = createCowApprove({
    chain,
    quoteStore,
    gate: cowStockGate,
    // Yalniz OKUMA: adres yeter, kasa ACILMAZ.
    atsQuote: ({ chainId, address, calls }) =>
      quoteAtsTransfer({ chainId, rpcUrl: cowChainRpc(chainId), address, calls }),
    // Anahtar YALNIZ atsExecuteWithKey icinde ham alana cevrilir; kapanis disina cikmaz ve log'a yazilmaz.
    atsExecute: async ({ chainId, calls, quoted, signer }) => {
      const rpcUrl = cowChainRpc(chainId)
      const txId = uniqueKey()
      const meta = { type: 'Transaction', chainId, ats: true }
      let cowOpHash = null
      updateTxStatus(txId, 'processing', meta)
      try {
        const { hash, txHash } = await atsExecuteWithKey({
          signer, chainId, rpcUrl, calls, quoted,
          onUserOp: ({ userOpHash }) => { cowOpHash = userOpHash },
          onRelayed: ({ txHash: relayed }) => updateTxStatus(txId, 'processing', { ...meta, txHash: relayed, ...(cowOpHash ? { userOpHash: cowOpHash } : {}) }),
        })
        updateTxStatus(txId, 'success', { ...meta, txHash: txHash || hash })
        return { hash, txHash }
      } catch (e) {
        // Belirsiz sonuc 'error' YAZILMAZ (cift odeme); hash'ler karta tasinir, kurtarma cozer.
        const fc = atsFailureCard(e)
        if (fc.status === 'processing') updateTxStatus(txId, 'processing', { ...meta, ...fc.extra })
        else updateTxStatus(txId, 'error', { ...meta, ...txErrorMeta('USEROP_FAILED') })
        throw e
      }
    },
  })
  // Ham anahtarin cikarildigi TEK yer (hem teklif onayi hem Faz 3 ucret op'u buradan gecer).
  function atsExecuteWithKey({ signer, ...rest }) {
    return executeAtsTransfer({
      privateKey: signer.privateKey, ...rest,
    })
  }
  const poller = createCowPoller({ api, orders: cowOrders, pendingRows })
  // Faz 3 ATS ucreti / iade (cow/feeRuntime.js): gercek modulleri baglar. Kurulum ag/kasa acmaz (tembel).
  // Imzaci (cowSignerFor kapanisindan) `signer` olarak atsExecuteWithKey'e iner; feeRuntime.js'e anahtar adi
  // bile girmez. Kapanislar tembel: ice aktarilan ATS fonksiyonlari kurulumda degil, cagri aninda okunur.
  const fee = createFeeRuntime({
    orders: cowOrders,
    atsFns: {
      quoteAtsTransfer: (args) => quoteAtsTransfer(args),
      readAtsStatus: (args) => readAtsStatus(args),
      executeAtsTransfer: atsExecuteWithKey,
    },
    rpcFor: cowChainRpc,
    fetchImpl: (...a) => fetch(...a),
    baseUrl: COW_REFUND_API_BASE,
    flag: XSTOCKS_ATS_FEE_ENABLED,
    log: (code) => cowLogError({ code }),
  })
  // Servis ucret planini (feePreview, fee.mode karari, borc kilidi) YALNIZ fee verilmis VE bayrak aciksa kullanir;
  // kapaliyken cagri dizisi Faz 2 ile birebir ayni (feeEnabled bayrak degerini dondurur).
  const service = createCowService({
    api, chain, reference, quoteStore, orders: cowOrders, pendingRows,
    fee, feeEnabled: () => XSTOCKS_ATS_FEE_ENABLED, gate: cowStockGate,
  })
  cowRuntime = { service, approve, poller, fee }
  return cowRuntime
}

// Alarm tikinin CoW yoklamasi: kasa ve bayrak okumaz; ASLA firlatmaz (ne senkron kurulum hatasi
// ne reddedilen soz). Alarm kapsayicisindaki `finally` bunu bekler, kilit karari beklemez.
//
// GIZLI MOD (gizli-mod cok-ag spec 4.7 satir 29; Dilim 0'in bilerek acik biraktigi karar H): ozel modda yoklama
// DURUR. Bekleyen emir GENEL hesaba aittir (ozel modda COW_PLACE_ORDER kapali); yoklama emrin UID'ini (ve
// `submitting` kayitta emir govdesini) api.cow.fi'ye IP ile gonderir ve bu, ozel moddayken ucuncu tarafla
// gereksiz bir temastir. Emirler `validTo` ile kendiliginden suresi dolar; genel moda donulunce sonraki tik
// yoklamayi surdurur. Mod her tikte OKUNUR (mod servis calisani yasarken degisebilir). Depo okunamazsa
// (activeIsPrivate fail-closed) yoklama atlanir.
async function pollCowOrdersSafe() {
  try {
    if (await activeIsPrivate()) return
    await getCowRuntime().poller.pollCowOrders().catch(() => {})
  } catch {
    // yan is: sessiz
  }
}

// Faz 3 iade talebi (alarm tiki). Kasa/hesap/bayrak OKUMAZ: bayrak kapaliyken de zaten `paid` ucretlerin
// iadesi surer; baseUrl yoksa claimer kendisi no-op. ASLA firlatmaz.
//
// GIZLI MOD (gizli-mod cok-ag spec 4.7 satir 32, Dilim 0c G2): ozel modda talep DURUR. Talep { uid, chainId, feeTxHash }
// gonderir ve genel hesabin CoW emrini/ucret odemesini IP ile ana API'ye baglar. Bekleyen iade kaydi kalicidir
// (claimDue zaman kapili): genel moda donunce sonraki tikte surer. Mod her tikte OKUNUR; depo okunamazsa
// (activeIsPrivate fail-closed) talep atlanir. Emsal: pollCowOrdersSafe.
async function claimRefundsSafe() {
  try {
    if (await activeIsPrivate()) return
    await getCowRuntime().fee.claimer.claimRefunds().catch(() => {})
  } catch {
    // yan is: sessiz
  }
}

// Faz 3 ucret tahsilati (kilit acilisi + alarm tikinin acik dali). Bayrak kapaliysa hemen doner.
// Isi transactionQueue'ya iter (kullanici islemleriyle seri). Kuyrukta FEE_SETTLE_QUEUE_WAIT_MS'den uzun
// bekleyen is calismadan atilir (bayat tik; sonraki tik yeniden dener). Ayni anda kuyrukta en fazla BIR
// ucret isi bulunur (modul bayragi, senkron kurulur). Doner soz isin bitisinde (ya da dusmesinde) cozulur;
// ASLA firlatmaz.
//
// GIZLI MOD (Dilim 0c G3): ozel modda ucret odenmez. cowActiveAccount() Gizli Hesabi da EVM hesabi olarak dondurur
// (kabul edilen kalinti), yani getSigner Gizli anahtari acabilirdi; kasa kaydi ise genel hesabin emridir. Mod
// feeSettleQueued kurulmadan ONCE okunur (fail-closed); kontrol ile kurma arasinda baska await yoktur.
let feeSettleQueued = false
async function settleCowFeesSafe() {
  if (!XSTOCKS_ATS_FEE_ENABLED) return
  if (await activeIsPrivate()) return
  if (feeSettleQueued) return
  feeSettleQueued = true
  return new Promise((resolve) => {
    const bitir = () => {
      feeSettleQueued = false
      resolve()
    }
    cowActiveAccount().then((account) => {
      if (!account) {
        bitir()
        return
      }
      const kuyrugaGirdi = Date.now()
      transactionQueue.push(async () => {
        try {
          if (Date.now() - kuyrugaGirdi > FEE_SETTLE_QUEUE_WAIT_MS) return
          await getCowRuntime().fee.settler.settleCowFees({
            owner: account.address, getSigner: cowSignerFor(account), flagOn: true,
          })
        } catch (e) {
          cowLogError(e)
        } finally {
          bitir()
        }
      })
      processQueue()
    }, () => bitir())
  })
}

// Aktif hesap (kasa ACILMAZ). EVM tasimayan / olmayan hesap -> null.
async function cowActiveAccount() {
  const { active_account } = await chrome.storage.local.get('active_account')
  if (!active_account || !accountHasEvm(active_account) || typeof active_account.address !== 'string') return null
  return active_account
}

// Imza gereken iki aksiyon icin: kasa kilitliysa KODLU hata (ham mesaj degil), degilse aktif hesabin cuzdani.
const cowSignerFor = (account) => async () => {
  if (!(await isUnlocked())) throw codedError(COW_ERROR.WALLET_LOCKED)
  return createWalletInstance(account, null)
}

const COW_UNKNOWN = { success: false, code: COW_ERROR.UNKNOWN }
const COW_NO_EVM = { success: false, code: COW_ERROR.UNSUPPORTED_CHAIN }

function cowLogError(e) {
  // Yalniz kisa ASCII kod; hata metni / govde / imza asla.
  const code = typeof e?.code === 'string' && /^[A-Za-z0-9_.:-]{1,40}$/.test(e.code) ? e.code : 'unknown'
  console.error('[cow]', code)
}

// Ortak calistirici: isleyici(account) sonucu toMessageSafe'ten gecip TEK kez yanitlanir.
// Imza gerekmeyen aksiyonlarda yalniz adres kullanilir (kasa acilmaz).
async function runCow(sendResponse, isleyici) {
  let sent = false
  const reply = (v) => {
    if (sent) return
    sent = true
    sendResponse(v)
  }
  try {
    const account = await cowActiveAccount()
    if (!account) return reply(COW_NO_EVM)
    reply(toMessageSafe(await isleyici(account)))
  } catch (e) {
    cowLogError(e)
    try {
      reply(COW_UNKNOWN)
    } catch {
      // yanit kanali kapanmis olabilir
    }
  }
}

// Kuyruk sirali calistirici (K7): is kuyruk islerinden biri olarak kosar, sozu is bitince cozulur.
// Cift tik / es zamanli iki cagri SERIDIR; ayni hesabin ATS nonce'u icin de yarisma olmaz.
function runCowQueued(sendResponse, isleyici) {
  const promise = new Promise((resolve) => {
    transactionQueue.push(async () => {
      try {
        const account = await cowActiveAccount()
        if (!account) {
          resolve(COW_NO_EVM)
          return
        }
        resolve(toMessageSafe(await isleyici(account)))
      } catch (e) {
        cowLogError(e)
        resolve(COW_UNKNOWN)
      }
    })
    processQueue()
  })
  promise.then((v) => {
    try {
      sendResponse(v)
    } catch (e) {
      cowLogError(e)
    }
  })
}

// Teklif: kasa ACILMAZ. Yalniz bilinen bes istek alani iletilir (receiver, owner, account... atilir).
async function cowQuote(message, sender, sendResponse) {
  const m = message?.message ?? {}
  const request = {
    side: m.side, chainId: m.chainId, stockAddress: m.stockAddress, payToken: m.payToken, amount: m.amount,
  }
  await runCow(sendResponse, (account) =>
    getCowRuntime().service.quote({ request, owner: account.address }))
}

// KESIN ret kodlari (para cikmadi, sonuc belli): yalniz bunlar basarisiz takas sayilir. TIMEOUT/NETWORK/SERVER/
// DUPLICATED_ORDER (belirsiz), QUOTE_* ve kilit kodlari (kullanici hatasi degil) ve COW_UNKNOWN SAYILMAZ.
const COW_COUNTED_REJECTS = new Set([
  'NO_LIQUIDITY', 'AMOUNT_TOO_SMALL', 'INSUFFICIENT_BALANCE', 'INSUFFICIENT_ALLOWANCE',
  'FORBIDDEN', 'RATE_LIMITED', 'CLOCK_SKEW', 'REJECTED',
])

async function cowPlaceOrder(message, sender, sendResponse) {
  const quoteId = message?.message?.quoteId
  runCowQueued(sendResponse, async (account) => {
    // Ag, placeOrder ONCE yan kanaldan okunur (teklif claim edilince kayit yanar; donus nesnesi degismez).
    let orderChainId = null
    try { orderChainId = await getCowRuntime().service.quoteChainId?.(quoteId) } catch { orderChainId = null }
    const res = await getCowRuntime().service.placeOrder({
      quoteId, activeAddress: account.address, getSigner: cowSignerFor(account),
    })
    // Yalniz KESIN kabul: 'submitting' (belirsiz) ve duplicated (ayni emir tekrar) SAYILMAZ.
    if (res?.success === true && res.state === 'open' && res.duplicated !== true) countAnalytics('swap', orderChainId)
    else if (res?.success === false && COW_COUNTED_REJECTS.has(res.code)) countAnalyticsFailure('swap')
    return res
  })
}

const COW_UID_RE = /^0x[0-9a-f]{112}$/i
const COW_REFRESH_MAX_UIDS = 20
const COW_REFRESH_TERMINAL_COUNT = 20

async function cowOrdersRefresh(message, sender, sendResponse) {
  const raw = message?.message?.uids
  // Gecersizler sessizce atilir, en fazla 20 UID.
  const uids = Array.isArray(raw)
    ? raw.filter((u) => typeof u === 'string' && COW_UID_RE.test(u)).slice(0, COW_REFRESH_MAX_UIDS)
    : undefined
  await runCow(sendResponse, async (account) => {
    await getCowRuntime().poller.pollCowOrders({ uids, withProgress: true })
    const owner = account.address.toLowerCase()
    const own = (await cowOrders.loadOrders()).filter((r) => r && String(r.owner ?? '').toLowerCase() === owner)
    const wanted = uids ? new Set(uids.map((u) => u.toLowerCase())) : null
    const picked = wanted
      ? own.filter((r) => wanted.has(String(r.uid).toLowerCase()))
      : [
          ...own.filter(cowOrders.isPendingOrder).sort((a, b) => b.createdAt - a.createdAt),
          ...own
            .filter((r) => !cowOrders.isPendingOrder(r))
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
            .slice(0, COW_REFRESH_TERMINAL_COUNT),
        ]
    return { success: true, orders: picked.map(orderView) }
  })
}

async function cowApproveQuote(message, sender, sendResponse) {
  const quoteId = message?.message?.quoteId
  await runCow(sendResponse, (account) =>
    getCowRuntime().approve.quote({ quoteId, activeAddress: account.address }))
}

// `quoted` = COW_APPROVE_QUOTE'tan donen ATS teklifi (ATS_FEE_QUOTE ile ayni "quoted" sozlesmesi).
async function cowApproveExecute(message, sender, sendResponse) {
  const { quoteId, quoted } = message?.message ?? {}
  runCowQueued(sendResponse, (account) =>
    getCowRuntime().approve.execute({
      quoteId, activeAddress: account.address, quoted, getSigner: cowSignerFor(account),
    }))
}

// --- XSTOCKS Faz 3: ATS UCRETI (plan 2026-10-22-xstocks-faz3-ats-ucret.md Task 10, spec §6.7) ---
//
// Uc IC aksiyon; messageGate.INTERNAL_ACTIONS'ta (sayfadan gelen internal-only ile duser). Is mantigi
// utils/cow/feeRuntime.js + feeSettle.js'te; burada yalniz dagitim. Aktif hesap storage'dan okunur
// (`message.account` KULLANILMAZ). PAY / APPROVE_CHANGE ucret bayragina baglidir ve transactionQueue'da
// SERI kosar (kullanici ATS islemi surerken ucret op'u araya girmez); STATUS bayraktan bagimsizdir ve
// kasayi ACMAZ.

const COW_FEE_UID_RE = /^0x[0-9a-f]{112}$/
const COW_FEE_DISABLED = { success: false, code: COW_ERROR.XSTOCKS_DISABLED }
const COW_FEE_INVALID = { success: false, code: COW_ERROR.INVALID_REQUEST }

async function cowFeeStatus(message, sender, sendResponse) {
  await runCow(sendResponse, async (account) => {
    const { fees, debt } = await getCowRuntime().fee.statusFor(account.address)
    return { success: true, fees, debt }
  })
}

// settleCowFees: imzaci YALNIZ settler gonderim adimina gelince istenir. Kasa kilitliyse getSigner
// WALLET_LOCKED firlatir (settler bunu PENDING/LOCKED'a cevirir); burada kodlu hataya cevrilir.
async function cowFeeSettle(account) {
  const kilit = { goruldu: false }
  const inner = cowSignerFor(account)
  const getSigner = async () => {
    try {
      return await inner()
    } catch (e) {
      if (e?.code === COW_ERROR.WALLET_LOCKED) kilit.goruldu = true
      throw e
    }
  }
  const outcome = await getCowRuntime().fee.settler.settleCowFees({ owner: account.address, getSigner, flagOn: true })
  if (kilit.goruldu && outcome?.outcome !== 'PAID') return { success: false, code: COW_ERROR.WALLET_LOCKED }
  return { success: true, outcome }
}

function cowFeePay(message, sender, sendResponse) {
  if (!XSTOCKS_ATS_FEE_ENABLED) {
    sendResponse(COW_FEE_DISABLED)
    return
  }
  runCowQueued(sendResponse, (account) => cowFeeSettle(account))
}

function cowFeeApproveChange(message, sender, sendResponse) {
  if (!XSTOCKS_ATS_FEE_ENABLED) {
    sendResponse(COW_FEE_DISABLED)
    return
  }
  const uid = message?.message?.uid
  if (typeof uid !== 'string' || !COW_FEE_UID_RE.test(uid)) {
    sendResponse(COW_FEE_INVALID)
    return
  }
  runCowQueued(sendResponse, async (account) => {
    const owner = account.address
    const list = await cowOrders.loadOrders()
    const rec = (Array.isArray(list) ? list : []).find((r) => r && String(r.uid ?? '').toLowerCase() === uid)
    // Baska hesabin kaydi: aktif hesap degismis (ya da mesaj sahte) -> onay da ucret de YOK.
    if (rec && String(rec.owner ?? '').toLowerCase() !== owner.toLowerCase()) {
      return { success: false, code: COW_ERROR.ACCOUNT_CHANGED }
    }
    const approved = await getCowRuntime().fee.settler.approveFeeChange({ owner, uid })
    // Gonderim yalniz onay gercekten islendiyse (APPROVED) tetiklenir; digerleri kullaniciya oldugu gibi doner.
    if (approved?.outcome !== 'PENDING' || approved?.code !== 'APPROVED') return { success: true, outcome: approved }
    return cowFeeSettle(account)
  })
}

// --- ATS SATISI (spec docs/superpowers/specs/2026-10-04-ats-satin-alma-design.md §6.2) ---
//
// Iki giris: arayuzun dogrudan mesajlari (ATS_SALE_QUOTE / ATS_SALE_EXECUTE) ve swapQuote/swap'in
// ERKEN DALI. Satis cifti hicbir yoldan Pancake'e gitmez. Bayrak kapaliyken liveSaleRequest null
// doner: iki uc da 'sale-closed' der, takas yolu birebir bugunku gibi calisir.

// GIZLI HESAP ATS ALIMI (K13): Gizli Hesap KENDI BSC varliklariyla gizli modda ATS alabilir; alici adresi sponsor
// sunucuya gider (kabul edilen bedel, spec 4.7 satir 24-25). Bu bir ESLIK denetimidir ve kapidan SONRA son savunmadir
// (SWAP/SWAP_QUOTE erken dallari da buradan gecer). Kimlikle calisir ve gizlilik bayragi kapaliyken de kosar:
//   signerPrivate = imzaci Gizli kimlik; privateMode = gizlilik kapisi canli VE aktif hesap Gizli kimlik.
// Engel: signerPrivate !== privateMode (gizli modda genel imzaci, genel modda ya da gizlilik bayragi kapaliyken Gizli imzaci)
// ya da signerPrivate iken PRIVATE_ATS_SALE kapali. Yanit: `error` kapinin kodu (PRIVATE_ATS_SALE_BLOCKED),
// `saleError.code` 'sale-closed' (eski ekranlar bunu bilir). Aktif hesap burada TAZE okunur: kapi karar verdikten
// sonra baska bir panel modu degistirmis olabilir (eskimis mod yarisi).
async function assertSaleSignerAllowed(account) {
  const { active_account, vaults } = await chrome.storage.local.get(['active_account', 'vaults'])
  const ctx = privateContextFrom(vaults)
  const signerPrivate = isPrivateIdentity(account, ctx)
  const privateMode = privacyGateActive() && isPrivateIdentity(active_account, ctx)
  if (signerPrivate !== privateMode || (signerPrivate && !PRIVATE_ATS_SALE)) {
    throw saleError('sale-closed', { message: PRIVATE_GATE_CODES.ATS_SALE_BLOCKED })
  }
}

async function atsSaleQuote(message, sender, sendResponse) {
  try {
    const msg = message.message
    const request = liveSaleRequest(msg)
    if (!request) throw saleError('sale-closed')
    // Teklif yalniz ADRES ister; kasa ACILMAZ.
    const account = await resolveAccount(msg)
    await assertSaleSignerAllowed(account)
    const buyer = ethers.getAddress(account.address)
    const resp = await fetchAtsSaleQuote({
      client: saleGaslessClient(), buyer, request, payAmountRaw: parseSaleAmount(msg.amount),
    })
    sendResponse(toMessageSafe({ success: true, data: mapSaleQuote(resp) }))
  } catch (e) {
    // Ekrana yalniz KOD gider (saleErrorOf); ham hata teshis icin burada kalir.
    console.error('[ats-sale] teklif alinamadi:', e)
    sendResponse(saleErrorResponse(e))
  }
}

// Yurutme ISLEM KUYRUGUNDA kosar (swap ile ayni): ayni hesabin EntryPoint nonce'unu kullanan baska
// bir ATS op'uyla yarismaz. Teklif tazeligi kuyrugun ICINDE ve islem kaydi acilmadan karar
// verilir: suresi azalan ya da tutari/alicisi degisen teklifle GONDERILMEZ -- yeni teklif
// `requote` olarak doner ve kullanici yeni fiyati yeniden onaylar (spec §6.2/1). Sponsor teklifin
// suresinin doldugunu soylerse (sale-quote-expired; ornegin sunucu yeniden basladi) AYNI yol:
// hicbir sey imzalanmadi ya da gonderilmedi, acilan kayit silinir ve yeni teklif doner.
async function atsSaleExecute(message, sender, sendResponse) {
  const msg = message.message
  const request = liveSaleRequest(msg)
  if (!request) {
    sendResponse(saleErrorResponse(saleError('sale-closed')))
    return
  }
  const meta = {
    // ats:true isareti: kart yalniz userOp olayiyla 'success' olur (TX status 1 ic revert'u gizler); userOpHash relay'de yazilir.
    chainId: ATS_SALE_CHAIN_ID, amount: msg.amount, type: 'Swap', ats: true,
    ...(msg.inTokenData?.symbol ? { symbol: msg.inTokenData.symbol } : {}),
    ...swapPairMeta(msg.inTokenData, msg.outTokenData),
  }
  const promise = new Promise((resolve) => {
    transactionQueue.push(async () => {
      let txId = null
      let buyer = null
      let payAmountRaw = null
      // Islem karti, imzalayan hesabin tarafina yazilir: kuyrukta beklerken mod cevrilirse kart ote tarafin listesine
      // dusmesin (updateTxStatus ilk yazimda aksi halde active_account'a bakar). Bayraktan BAGIMSIZ.
      let accountKey
      const requote = async () => {
        const fresh = await fetchAtsSaleQuote({ client: saleGaslessClient(), buyer, request, payAmountRaw })
        return toMessageSafe({ requote: mapSaleQuote(fresh) })
      }
      try {
        const found = supported_chains.find((c) => Number(c.chainId) === ATS_SALE_CHAIN_ID)
        if (!found) throw new Error('Unsupported chain')
        requireEvmChain(found)
        const account = await resolveAccount(msg)
        await assertSaleSignerAllowed(account)
        // Taraf belirsizse imzalama: anahtarsiz hesapta kart ote tarafin listesine dusebilir (eski geri dusme de yok).
        if (!account.key) throw saleError('sale-closed')
        accountKey = account.key
        const wallet = await createWalletInstance(account)
        buyer = wallet.address
        payAmountRaw = parseSaleAmount(msg.amount)
        if (!saleQuoteUsable(msg.saleQuote, { buyer, payTokenAddress: request.quoteAddress, payAmountRaw })) {
          resolve(await requote())
          return
        }
        txId = uniqueKey()
        updateTxStatus(txId, 'processing', meta, accountKey)
        const { userOpHash, txHash } = await executeAtsSale({
          privateKey: wallet.privateKey, rpcUrl: found.rpc[0].url, saleQuote: msg.saleQuote,
          onRelayed: ({ txHash: relayed, userOpHash: relayedOp }) => updateTxStatus(txId, 'processing', { ...meta, txHash: relayed, ...(relayedOp ? { userOpHash: relayedOp } : {}) }, accountKey),
        })
        updateTxStatus(txId, 'success', { ...meta, txHash }, accountKey)
        countAnalytics('swap', ATS_SALE_CHAIN_ID)
        resolve({ success: true, hash: userOpHash, txHash })
      } catch (e) {
        if (isSaleRequoteError(e) && buyer && payAmountRaw != null) {
          // Kayit, kuyruktaki 'processing' yazimindan SONRA silinir (withStorageList sirali calisir).
          if (txId) await withStorageList(CURRENT_TRANSACTIONS, (list) => list.filter((t) => t.id !== txId))
          try {
            resolve(await requote())
          } catch (e2) {
            console.error('[ats-sale] yeni teklif alinamadi:', e2)
            resolve(saleErrorResponse(e2))
          }
          return
        }
        console.error('[ats-sale] alim basarisiz:', e)
        // Imza/gonderim denemesi basladiysa (txId var) ve hata kapali/belirsiz sonuc degilse sayilir; requote dali
        // yukarida return ile cikti (orada sayim yok).
        if (txId && !isSaleRequoteError(e) && !SALE_UNCOUNTED_CODES.has(saleErrorOf(e).code)) countAnalyticsFailure('swap')
        if (txId) {
          if (saleErrorOf(e).code === 'result-unknown') {
            // Sonuc BILINMIYORSA kayit KASTEN 'processing' kalir, 'error' YAZILMAZ: alim
            // gerceklesmis olabilir; ekran bunu soyler. Bilinen userOpHash/txHash kayda yazilir
            // userOpHash ile kurtarma cozer (pendingRecovery); hash'siz kalirsa 5 dk kurali gecerlidir.
            updateTxStatus(txId, 'processing', {
              ...meta,
              ...(e.userOpHash ? { userOpHash: e.userOpHash } : {}),
              ...(e.txHash ? { txHash: e.txHash } : {}),
            }, accountKey)
          } else {
            updateTxStatus(txId, 'error', { ...meta, ...txErrorMeta('SWAP_FAILED') }, accountKey)
          }
        }
        resolve(saleErrorResponse(e))
      }
    })
    processQueue()
  })
  promise.then(sendResponse)
}

const TARGET_DATA_VERSION = 2

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "update" || details.reason === "install") await checkAndMigrateData()
})

async function checkAndMigrateData() {
  const result = await chrome.storage.local.get(['vaults', 'data_version', 'active_account', 'user']);
  const currentVersion = result.data_version || 0; 
  let vaults = result.vaults;
  let activeAccount = result.active_account

  // Profil tamamlama YARDIMCI bir adim; kasa migration'inin on kosulu DEGIL.
  // Try/catch olmadan duruyordu: sunucuda profil yoksa getProfile 404 doner, axios
  // reject eder ve hata checkAndMigrateData'nin disina tasarak v1->v2 kasa
  // migration'inin TAMAMINI (fingerprint, imported hesaplarin key'i, derivationPath
  // normalizasyonu, data_version) engelliyordu. Her guncellemede ayni sekilde
  // basarisiz oldugu icin migration kalici olarak bloke kaliyordu.
  if(!result.user?.userID && result.user?.username) {
    try {
      const { data } = await axios.post((import.meta.env.VITE_API_URL || 'http://localhost:8000') + '/profile/getProfile', {
        username: result.user.username
      })

      if(data.success) await chrome.storage.local.set({ user: data.user })
    } catch (e) {
      console.warn('Profil bilgisi alinamadi, migration devam ediyor:', e.message)
    }
  }
  
  if(!vaults) return

  if (currentVersion < TARGET_DATA_VERSION) {
    try {
      // Güvenlik: Orijinal verinin yedeğini al
      await chrome.storage.local.set({ vaults_v1_backup: vaults });

      const newVaults = vaults.map(vault => {
        if (vault.accounts && Array.isArray(vault.accounts)) {
          
          vault.accounts = vault.accounts.map((account, index) => {
            
            // 2. Her hesaba ait olduğu kasanın fingerprint'ini ekle
            account.fingerprint = vault.fingerprint;

            if(account.type === 'imported' && !account.key) {
              account.key = uniqueKey()
              account.index = 0
              delete account.derivationPath
            } else if(account.type === 'hd') {
              const newPath = `m/44'/60'/0'/0/${index}`;
              
              account.derivationPath = newPath;
              account.index = index; 
            }

            // 3. Eğer güncellenen bu hesap, o anki aktif hesapsa onu da yeni verilerle güncelle
            if (activeAccount && activeAccount.address.toLowerCase() === account.address.toLowerCase()) {
              delete activeAccount.derivationPath
              // account objesinde yaptığımız tüm değişiklikleri (fingerprint, path vb.) activeAccount'a aktarır
              activeAccount = { ...activeAccount, ...account };
            }

            return account;
          });
        }
        
        return vault;
      });

      // 4. Yeni vault'ları, yeni data_version'ı ve güncellenmiş active_account'u kaydet
      await chrome.storage.local.set({
        vaults: newVaults,
        active_account: activeAccount,
        data_version: TARGET_DATA_VERSION
      });
      
      console.log("✅ Data migration completed!");

    } catch (error) {
      console.error("❌ data migration error", error);
    }
  }
}