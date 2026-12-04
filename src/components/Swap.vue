<template>
    <div class="w-full h-full max-w-[420px] mx-auto flex flex-col bg-slate-50 dark:bg-[#09090b] text-slate-900 dark:text-white font-sans relative overflow-hidden selection:bg-indigo-500/30 transition-colors duration-300">
        
        <div class="absolute top-0 left-0 right-0 h-32 bg-linear-to-b from-indigo-500/10 dark:from-indigo-900/20 to-transparent pointer-events-none transition-colors duration-300"></div>
        
        <Transition enter-active-class="transition-all duration-300 ease-out" leave-active-class="transition-all duration-200 ease-in" enter-from-class="opacity-0 translate-y-4" enter-to-class="opacity-100 translate-y-0" leave-from-class="opacity-100 translate-y-0" leave-to-class="opacity-0 translate-y-4">
            <SwapFrom v-if="popups.swap_from"/>
        </Transition>

        <Transition enter-active-class="transition-all duration-300 ease-out" leave-active-class="transition-all duration-200 ease-in" enter-from-class="opacity-0 translate-y-4" enter-to-class="opacity-100 translate-y-0" leave-from-class="opacity-100 translate-y-0" leave-to-class="opacity-0 translate-y-4">
            <SwapTo v-if="popups.swap_to"/>
        </Transition>

        <Transition enter-active-class="transition-all duration-300 ease-out" leave-active-class="transition-all duration-200 ease-in" enter-from-class="opacity-0 scale-95" enter-to-class="opacity-100 scale-100" leave-from-class="opacity-100 scale-100" leave-to-class="opacity-0 scale-95">
            <Settings v-if="popups.swap_settings"/>
        </Transition>

        <section class="flex flex-col h-full relative z-10">
            
            <div class="flex items-center justify-between px-5 py-4">
                <Back page="home" class="hover:bg-slate-200 dark:hover:bg-white/5 p-2 -ml-2 rounded-full transition-colors text-slate-600 dark:text-white" />
                <span></span>
                
                <h1 class="text-lg font-bold tracking-tight text-slate-900 dark:text-white ms-5 transition-colors duration-300">{{ saleOnlyMode ? $t('atsSale.buy') : $t('swap.title') }}</h1>
                
                <!-- Ayarlar (kayma toleransi) yalniz yönlendirici takaslarina uygulanir; satin alma kipinde YOK. -->
                <button
                    v-if="!saleOnlyMode"
                    data-testid="swap-settings"
                    @click="popups.swap_settings = true"
                    class="p-2 rounded-full hover:bg-slate-200 dark:hover:bg-white/5 text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-white transition-colors duration-300 cursor-pointer"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"><path fill="currentColor" d="m19.588 15.492l-1.814-1.29a6.483 6.483 0 0 0-.005-3.421l1.82-1.274l-1.453-2.514l-2.024.926a6.484 6.484 0 0 0-2.966-1.706L12.953 4h-2.906l-.193 2.213A6.483 6.483 0 0 0 6.889 7.92l-2.025-.926l-1.452 2.514l1.82 1.274a6.483 6.483 0 0 0-.006 3.42l-1.814 1.29l1.452 2.502l2.025-.927a6.483 6.483 0 0 0 2.965 1.706l.193 2.213h2.906l.193-2.213a6.484 6.484 0 0 0 2.965-1.706l2.025.927l1.453-2.501ZM13.505 2.985a.5.5 0 0 1 .5.477l.178 2.035a7.45 7.45 0 0 1 2.043 1.178l1.85-.863a.5.5 0 0 1 .662.195l2.005 3.47a.5.5 0 0 1-.162.671l-1.674 1.172c.128.798.124 1.593.001 2.359l1.673 1.17a.5.5 0 0 1 .162.672l-2.005 3.457a.5.5 0 0 1-.662.195l-1.85-.863c-.602.49-1.288.89-2.043 1.179l-.178 2.035a.5.5 0 0 1-.5.476h-4.01a.5.5 0 0 1-.5-.476l-.178-2.035a7.453 7.453 0 0 1-2.043-1.179l-1.85.863a.5.5 0 0 1-.663-.194L2.257 15.52a.5.5 0 0 1 .162-.671l1.673-1.171a7.45 7.45 0 0 1 0-2.359L2.42 10.148a.5.5 0 0 1-.162-.67L4.26 6.007a.5.5 0 0 1 .663-.195l1.85.863a7.45 7.45 0 0 1 2.043-1.178l.178-2.035a.5.5 0 0 1 .5-.477h4.01ZM11.5 9a3.5 3.5 0 1 1 0 7a3.5 3.5 0 0 1 0-7Zm0 1a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5Z"/></svg>
                </button>
                <span v-else class="w-9 h-9" aria-hidden="true"></span>
            </div>

            <!-- pb-20 + overflow-y-auto: onay butonu `absolute bottom-5` ile AKISIN DISINDA
                 duruyor, yani icerik onun altina girer. ATS ucret/komisyon karti eklendikten
                 sonra sabit yukseklikte (h-150) yer kalmadi ve kart butonun arkasinda kesildi.
                 Bridge.vue ayni sorunu ayni sekilde cozuyor; iki ekran artik ayni yapida.
                 DEGER OLCUYE GORE: buton py-4 (32) + text-base satiri (~24) = 56 yuksek,
                 uzerine bottom-5 (20) -> ust kenari alttan 76px. pb-20 (80px) bunu 4px
                 payla temizler. pb-28 (112) fazlaydi ve sona kaydirinca bos bant birakiyordu. -->
            <div class="px-4 pb-20 flex-1 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
                <!-- ATS SATIN ALMA KIPINDA (saleOnlyMode) ag DEGISTIRILEMEZ: ekran yalniz BSC'de ATS alimidir. -->
                <div v-if="!saleOnlyMode" class="w-full flex justify-center" data-testid="swap-network">
                    <ChangeNetwork flow="swap" class="scale-90" />
                </div>

                <div class="relative w-full bg-white dark:bg-[#131315] border border-slate-200 dark:border-white/5 rounded-3xl p-4 shadow-md dark:shadow-xl transition-colors duration-300">
                    <div class="flex flex-col gap-3">
                        
                        <!-- SARMA POLITIKASI: bu satir tek sirada ALTI sey tasiyor (etiket,
                             bakiye ve dort yuzde cipi). Ekran koku eskiden 360px'e sabitti ve
                             icerik oraya gore ayarlanmisti; panel serbestce daraltilabildigi
                             icin artik tasabiliyor. Sarma yokken esneyebilen TEK oge bakiye
                             metniydi: sikisip "Bakiye:" / "0.0000" diye ortasindan kiriliyordu.
                             Cozum daraltmak degil, tasma yonunu SECMEK -- cipler alt satira
                             iner, bakiye hic kirilmaz (whitespace-nowrap), etiket hic kucumez
                             (shrink-0). Yer yeterliyken gorunum birebir ayni kalir. -->
                        <div class="flex justify-between items-start gap-2">
                            <!-- ROZET BUTONUN ICINDE DEGIL, ETIKET SATIRINDA. Secici butonu
                                 `shrink-0` ve ayni `flex ... gap-4` satirini miktar alaniyla
                                 paylasiyor: rozet butonun icine konunca buton 144 -> 194px buyuyor
                                 ve miktar alani 130 -> 80px'e dusuyordu. Popup 360px'e SABIT kilitli
                                 (popup/style.css) ve miktar `truncate` tasiyor -- yani kotasyonun
                                 urettigi HER deger ("0.5000" 92px) ucnokta ile kesiliyordu; sigan
                                 tek dize '0.00' yer tutucusuydu. Olculdu: headless Chrome + gercek
                                 dist CSS, 290px satir. Etiket satirinda maliyet SIFIR: miktar alani
                                 rozetsiz tabanla birebir ayni (130px). -->
                            <div class="flex items-center gap-1.5 shrink-0">
                                <span class="text-xs text-slate-500 dark:text-zinc-500 font-medium ml-1 transition-colors duration-300">{{ $t('swap.pay') }}</span>
                                <span v-if="inTokenIsBStock" :title="$t('token.bStockBadge')" class="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-1 py-0.5 rounded uppercase tracking-wider shrink-0 transition-colors duration-300">{{ $t('swap.stockTag') }}</span>
                            </div>
                            <div class="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400 transition-colors duration-300">
                                <!-- Token yokken SAYI BASILMAZ. useTokenBalance `undefined` adresi
                                     native sayiyor (nativeAsset.js): buton bombosken bakiye satiri
                                     "132.4999" gosteriyor ve kullanici token secili saniyordu. -->
                                <span class="whitespace-nowrap" :class="{ 'text-red-500 dark:text-red-400': insufficientBalance }">{{ $t('swap.balance') }}: {{ crypto.swap.inToken ? (Number(inBalance).toFixed(4) || 0) : '—' }}</span>
                                <!-- Yuzde cipleri. MAX eskiden TAM bakiyeyi yaziyordu ve native
                                     girdide bu bir cikmazdi: "yetersiz gaz" kirmiziya donuyor,
                                     dugme kilitleniyor ve MAX hicbir zaman tamamlanamiyordu.
                                     Artik ucret payi dusulmus HARCANABILIR bakiyeden pay
                                     aliniyor (Gonder ekraniyla ayni saf katman). -->
                                <button
                                    v-for="percent in SEND_PERCENTS"
                                    :key="percent"
                                    class="text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 font-bold px-1.5 py-0.5 bg-indigo-50 dark:bg-indigo-500/10 rounded hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    :disabled="!crypto.swap.inToken || !stockGateOpen"
                                    @click="setPercent(percent)"
                                >{{ percent === 1 ? 'MAX' : $t('common.percentChip', { value: percent * 100 }) }}</button>
                            </div>
                        </div>

                        <div class="flex items-center justify-between gap-4">
                            <button 
                                class="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 dark:bg-[#202022] dark:hover:bg-[#2a2a2c] text-slate-800 dark:text-white px-3 py-2 rounded-xl transition-all border border-transparent hover:border-slate-300 dark:hover:border-white/10 shrink-0 cursor-pointer" 
                                @click="popups.swap_from = true"
                            >
                                <!-- `image` guard'i IC alana kadar iner: Token.vue'nun yazdigi
                                     kayitta `image` hic olmayabiliyor ve `image.large` TypeError
                                     atiyordu. Sembol de kirik opsiyonel zincirdeydi.
                                     Guard ARTIK `tokenLogo`nun kendisinde: fonksiyon hicbir girdide
                                     firlatmaz ve TON jetton'larinin DIZE `image`ini de cozer
                                     (eski `image?.large` orada undefined kalip logoyu tumden
                                     gizliyordu -- olculdu 2026-09-14). -->
                                <TokenAvatar v-if="crypto.swap.inToken" :token="crypto.swap.inToken" :chain-id="network.currentNetwork?.chainId" :alt="crypto.swap.inToken.name" class="w-6 h-6 rounded-full border border-slate-200 dark:border-transparent" />
                                <span class="font-bold text-sm">{{ crypto.swap.inToken?.symbol?.toUpperCase() || $t('swap.selectToken') }}</span>
                                <svg class="w-4 h-4 text-slate-500 dark:text-zinc-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="m12 15.4l-6-6L7.4 8l4.6 4.6L16.6 8L18 9.4z"/></svg>
                            </button>

                            <input 
                                v-model="inTokenAmount" 
                                type="number" 
                                inputmode="numeric" 
                                class="w-full bg-transparent text-3xl font-bold text-right text-slate-900 dark:text-white placeholder-slate-300 dark:placeholder-zinc-700 outline-none caret-indigo-500 transition-colors duration-300" 
                                :class="insufficientBalance ? 'text-red-500 dark:text-red-400' : ''" 
                                placeholder="0" 
                                :disabled="!stockGateOpen"
                                @keydown="preventInvalidKeys"
                            >
                        </div>
                    </div>

                    <div class="relative h-8 w-full my-2 flex items-center justify-center">
                        <div class="absolute inset-0 flex items-center">
                            <div class="w-full border-t border-slate-100 dark:border-white/5 transition-colors duration-300"></div>
                        </div>
                        <!-- Yon degistirme: satin alma kipinde YOK (alinan taraf ATS'ye sabit). -->
                        <button
                            v-if="!saleOnlyMode"
                            data-testid="swap-reverse"
                            class="relative w-10 h-10 rounded-xl bg-slate-50 dark:bg-[#18181b] border-4 border-white dark:border-[#131315] flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-700 transition-all duration-300 group"
                            :disabled="!crypto.swap.outToken"
                            :style="{ cursor: !crypto.swap.outToken ? 'not-allowed' : 'pointer' }"
                            @click="reverse"
                        >
                            <svg class="w-5 h-5 transition-transform duration-300 group-hover:rotate-180" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M12 16L7 11l1.4-1.4l2.6 2.6V4h2v8.2l2.6-2.6L17 11l-5 5Z"/></svg>
                        </button>
                    </div>

                    <div class="flex flex-col gap-3">
                        <div class="flex justify-between items-center">
                            <div class="flex items-center gap-1.5 shrink-0">
                                <span class="text-xs text-slate-500 dark:text-zinc-500 font-medium ml-1 transition-colors duration-300">{{ $t('swap.receive') }}</span>
                                <span v-if="outTokenIsBStock" :title="$t('token.bStockBadge')" class="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-1 py-0.5 rounded uppercase tracking-wider shrink-0 transition-colors duration-300">{{ $t('swap.stockTag') }}</span>
                            </div>
                            <span v-if="crypto.swap.outToken" class="text-xs text-slate-500 dark:text-zinc-500 whitespace-nowrap transition-colors duration-300">{{ $t('swap.balance') }}: {{ Number(outBalance || 0).toFixed(4) }}</span>
                        </div>

                        <div class="flex items-center justify-between gap-4">
                            <button
                                v-if="!saleOnlyMode"
                                data-testid="swap-receive-picker"
                                class="flex items-center gap-2 px-3 py-2 rounded-xl transition-all shrink-0 border border-dashed cursor-pointer"
                                :class="crypto.swap.outToken 
                                    ? 'bg-slate-100 hover:bg-slate-200 dark:bg-[#202022] dark:hover:bg-[#2a2a2c] text-slate-800 dark:text-white border-transparent' 
                                    : 'bg-transparent border-slate-300 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-zinc-200 hover:border-indigo-400 dark:hover:border-zinc-500'"
                                @click="popups.swap_to = true"
                            >
                                <TokenAvatar v-if="crypto.swap.outToken" :token="crypto.swap.outToken" :chain-id="network.currentNetwork?.chainId" :alt="crypto.swap.outToken.name" class="w-6 h-6 rounded-full border border-slate-200 dark:border-transparent" />
                                <span class="font-bold text-sm">{{ crypto.swap.outToken?.symbol.toUpperCase() || $t('swap.selectToken') }}</span>
                                <svg class="w-4 h-4 opacity-70" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="m12 15.4l-6-6L7.4 8l4.6 4.6L16.6 8L18 9.4z"/></svg>
                            </button>
                            <!-- SATIN ALMA KIPI: alinan token ATS'ye SABIT -- secici ve ok yok, yalniz gosterim. -->
                            <div v-else data-testid="swap-receive-fixed" class="flex items-center gap-2 px-3 py-2 rounded-xl shrink-0 bg-slate-100 dark:bg-[#202022] text-slate-800 dark:text-white">
                                <TokenAvatar v-if="crypto.swap.outToken" :token="crypto.swap.outToken" :chain-id="network.currentNetwork?.chainId" :alt="crypto.swap.outToken.name" class="w-6 h-6 rounded-full border border-slate-200 dark:border-transparent" />
                                <span class="font-bold text-sm">{{ crypto.swap.outToken?.symbol?.toUpperCase() || $t('swap.selectToken') }}</span>
                            </div>

                            <div class="flex items-center justify-end h-9 flex-1 min-w-0">
                                <span 
                                    v-if="!swapLoading" 
                                    class="w-full text-right font-bold text-slate-800 dark:text-zinc-200 truncate transition-colors duration-300"
                                    :class="String(Number(swapData?.expectedOutput || 0).toFixed(4)).length > 10 ? 'text-xl mt-1.5' : 'text-3xl'"
                                >
                                    {{ swapData?.expectedOutput ? Number(swapData?.expectedOutput).toFixed(4) : '0.00' }}
                                </span>
                                <div v-else class="flex items-center gap-2 px-3 py-1 bg-slate-100 dark:bg-zinc-800 rounded-lg transition-colors duration-300 shrink-0">
                                    <svg class="w-4 h-4 text-slate-500 dark:text-zinc-400 animate-spin" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-dasharray="16" stroke-dashoffset="16" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3c4.97 0 9 4.03 9 9"><animate fill="freeze" attributeName="stroke-dashoffset" dur="0.2s" values="160"/><animateTransform attributeName="transform" dur="1.5s" repeatCount="indefinite" type="rotate" values="0 12 12360 12 12"/></path></svg>
                                    <span class="text-xs text-slate-500 dark:text-zinc-400">{{ $t('swap.calculating') }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- ILK ALIM KAPISI bandi (yalniz CIKTI tokenize hisseyse): hatirlatma / uyari / kilit. Teklif karti ve ATS
                     kartlari bunun ALTINDA; kapi acik degilken miktar girdisi ve yuzde cipleri pasif, ana CTA etiketi nedeni soyler. -->
                <StockGateBand v-if="outStock" :gate="stockGate" :issuer="outStock.issuer" />

                <!-- NE flex-1 NE justify-end: ikisi bu bloku kabin dibine, gonder butonunun
                     hemen ustune itiyordu ve takas karti ile ucret karti arasinda bos bant
                     kaliyordu. Kartlar takas kartinin ALTINDA akar; artan bosluk asagida,
                     butonun uzerinde toplanir.
                     pb-20 DA BURADA OLMAZ: saran kaydirma kabi (yukarida) zaten pb-20 tasiyor
                     ve mutlak konumlu gonder butonunu o temizliyor. -->
                <div class="flex flex-col gap-3">
                    
                    <div v-if="swapData" data-swap-quote-card class="w-full bg-white dark:bg-white/5 rounded-xl p-3 border border-slate-200 dark:border-white/5 flex flex-col gap-2 animate-fade-in-up shadow-sm dark:shadow-none transition-colors duration-300">
                        <div class="flex justify-between items-center text-xs text-slate-500 dark:text-zinc-400">
                            <span>{{ $t('swap.exchangeRate') }}</span>
                            <span class="text-slate-700 dark:text-zinc-200 font-mono transition-colors duration-300">1 {{ crypto.swap.inToken.symbol.toUpperCase() }} ≈ {{ swapData.exchangeRate }} {{ crypto.swap.outToken.symbol.toUpperCase() }}</span>
                        </div>
                        <div v-if="minReceivedShown" class="flex justify-between items-center text-xs text-slate-500 dark:text-zinc-400">
                            <span>{{ $t('stockTrade.confirm.minReceive') }}</span>
                            <span data-swap-min-received class="text-slate-700 dark:text-zinc-200 font-mono transition-colors duration-300">{{ swapData.minimumReceived }} {{ crypto.swap.outToken.symbol.toUpperCase() }}</span>
                        </div>
                        <p v-if="lcxCreditShown" data-swap-lcx-credit class="flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400 transition-colors duration-300"><img src="/images/partners/lcx-dex-mark.svg" alt="" aria-hidden="true" draggable="false" class="w-3.5 h-3.5 shrink-0"><span>{{ $t('swap.poweredByLcx') }}</span></p>
                        <!-- ATS SATISI (spec §6.3): fiyat, kaynak, komisyon ve ag ucreti. Odenecek tutar ve
                             alinacak ATS zaten yukaridaki iki kutuda. Fiyat okunamazsa satiri CIZILMEZ. -->
                        <template v-if="saleRoute && swapData.saleQuote">
                            <div v-if="salePrice" class="flex justify-between items-center text-xs text-slate-500 dark:text-zinc-400">
                                <span>{{ $t('atsSale.price') }}</span>
                                <span class="text-slate-700 dark:text-zinc-200 font-mono transition-colors duration-300">1 ATS ≈ {{ salePrice }}</span>
                            </div>
                            <div class="flex justify-between items-center text-xs text-slate-500 dark:text-zinc-400">
                                <span>{{ $t('atsSale.source') }}</span>
                                <span class="text-slate-700 dark:text-zinc-200 transition-colors duration-300">{{ $t('atsSale.sourceValue') }}</span>
                            </div>
                            <div class="flex justify-between items-center text-[11px] text-slate-500 dark:text-zinc-400">
                                <span>{{ saleCommissionPct > 0 ? $t('atsSale.commissionIncluded', { pct: saleCommissionPct }) : $t('atsSale.noCommission') }}</span>
                                <span>{{ $t('atsSale.noNetworkFee') }}</span>
                            </div>
                            <!-- GIZLI MOD (K13, E25): satis sunucusu Gizli Hesap adresini IP ile birlikte gorur ve her teklif bir defter satiri yazar. -->
                            <p v-if="privacy.active" class="text-[10px] leading-tight text-slate-500 dark:text-zinc-400">{{ $t('privacy.atsSale.notice') }}</p>
                        </template>
                        <!-- TAHMINI GAZ SATIRI KALDIRILDI: bu satir NATIVE gaz maliyetini
                             gosteriyordu, ama on agin hepsinde ucret ATS ile odeniyor
                             (payWithAts her zincirde true) — yani kullanicinin hic odemedigi
                             bir tutari, odeyecegi tutarin yaninda gostermek oluyordu. Gercek
                             maliyet asagidaki ATS kartinda TEK SATIRDA duruyor.
                             `swapData.estimatedGasFee` KALDI: ATS kolunun DISINDAKI
                             insufficientGas kontrolu ondan besleniyor. -->

                        <!-- Fiyat etkisi OLCULEMEDI: takas kilitlenmez ama kullanici uyarisiz
                             kalmaz (bkz. priceImpactUnmeasured). Derinlik kapisi V2'leri elediyse
                             (R20) metin sebebi soyler, degilse genel metin. -->
                        <div v-if="priceImpactUnmeasured" class="flex items-start gap-1.5 text-[10px] leading-tight text-amber-600 dark:text-amber-400 pt-1 border-t border-slate-100 dark:border-white/5">
                            <svg class="w-3 h-3 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                            <span>{{ swapData.depthGateWarning ? $t('swap.depthGateWarning') : $t('swap.priceImpactUnmeasured') }}</span>
                        </div>
                    </div>

                    <!-- Zincir cozulemedi: girdi tokeni kurulamiyor. Eskiden bu durumda ekran
                         hicbir sey soylemiyordu (bos buton + calisir gorunen bakiye satiri). -->
                    <!-- Zincir uyusmazligi: takasi ENGELLEMEZ, yalnizca neden baska bir token
                         gordugunu soyler. Kart degil satir — engel degil bilgi. -->
                    <!-- SUPHE (token KORUNUR): slug baska bir zincir diyor ama ayni adres
                         birden cok zincirde gecerli olabiliyor; kesinlik yok, o yuzden
                         secim silinmez, yalnizca uyarilir. -->
                    <!-- Cip basildi ama ucret payi bakiyenin tamamini yiyor. Uyari
                         OLMADAN bu "buton calismiyor" gibi gorunuyordu: kutuya 0
                         yaziliyor ve ekranda hicbir aciklama olmuyordu. -->
                    <div v-if="feeReserveEatsBalance" class="flex items-start gap-1.5 text-[10px] leading-tight text-amber-600 dark:text-amber-400 px-1">
                        <svg class="w-3 h-3 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        <span>{{ $t('swap.feeReserveEatsBalance', {
                            reserve: Number(sonUcretPayi).toFixed(4),
                            symbol: network.currentNetwork?.nativeCurrency?.symbol?.toUpperCase() || '',
                        }) }}</span>
                    </div>

                    <div v-if="tokenNotice === 'chain-suspect'" class="flex items-start gap-1.5 text-[10px] leading-tight text-amber-600 dark:text-amber-400 px-1">
                        <svg class="w-3 h-3 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        <span>{{ $t('swap.tokenChainSuspect') }}</span>
                    </div>

                    <div v-if="tokenNotice === 'chain-mismatch' || tokenNotice === 'foreign-asset'" class="flex items-start gap-1.5 text-[10px] leading-tight text-amber-600 dark:text-amber-400 px-1">
                        <svg class="w-3 h-3 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        <!-- 'foreign-asset' "baska bir agda" DEGIL, "cuzdanin desteklemedigi bir
                             agda" demektir; ayni metni basmak kullaniciyi yanlis yone gonderir. -->
                        <span>{{ $t(tokenNotice === 'foreign-asset' ? 'swap.tokenForeignAsset' : 'swap.tokenChainMismatch') }}</span>
                    </div>

                    <div v-if="tokenNotice === 'unsupported-chain'" class="w-full rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 p-3 flex items-start gap-3 transition-colors duration-300">
                        <svg class="w-5 h-5 text-amber-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div class="flex flex-col">
                            <span class="text-sm font-bold text-amber-600 dark:text-amber-400">{{ $t('swap.unsupportedChain') }}</span>
                            <span class="text-xs text-amber-600/80 dark:text-amber-300/70">{{ $t('swap.unsupportedChainDesc') }}</span>
                        </div>
                    </div>

                    <!-- Teklif hatasi — R17. Derinlik esigiyle elenen aday, "havuz yok" ile
                         AYNI metni uretiyordu ve ekranda hicbir sey gorunmuyordu: kullanici
                         yalnizca 0.00 goruyor, miktarin sorun oldugunu anlamiyordu.
                         UCUNCU DAL ('unknown'): tanimadigimiz hatalara "rota yok" demek yalan
                         olurdu, ama SESSIZ kalmak da yalandi — kullanici 0.00 gorup miktari
                         sucluyordu. Artik "teklif alinamadi" denir, sebep iddia edilmez. -->
                    <!-- ATS SATISI (spec §6.3): hedef ATS ama kaynak odeme tokeni degil -> genel "rota yok"
                         yerine yol gosterilir. Bayrak kapaliyken saleHint false: kart bugunku gibi. -->
                    <!-- GIZLI MOD + PRIVATE_ATS_SALE KAPALI (T28 M6): satis orada kapali; "USDT, USDC veya BNB ile al"
                         yonlendirmesi kapali satis yoluna goturur. Yerine ayni gizli mod notu (privacy.atsSale.blocked)
                         cizilir. Bayrak aciksa (K13) normal "USDT, USDC veya BNB ile al" ipucu cizilir. -->
                    <div v-if="saleHint && quoteError === 'route'" class="w-full rounded-xl p-3 flex items-start gap-3 border bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10 transition-colors duration-300">
                        <svg class="w-5 h-5 shrink-0 mt-0.5 text-slate-400 dark:text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        <span class="text-sm font-bold text-slate-700 dark:text-zinc-200">{{ purchaseBlockedInPrivate ? $t('privacy.atsSale.blocked') : $t('atsSale.payWithHint') }}</span>
                    </div>

                    <!-- ATS SATISI hata karti (spec §7). Kod -> cumle saf katmanda (utils/atsSaleView.js);
                         satis kapaliyken, tutar tavani asildiginda ve defter yetmediginde MEXC linki de
                         cizilir. Yurutme hatasi teklif hatasindan ONCE gelir: ekranda kalmasi gereken o. -->
                    <div v-if="saleRoute && saleErrorUi" class="w-full rounded-xl p-3 flex flex-col gap-2 border bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 transition-colors duration-300">
                        <span class="text-sm font-bold text-amber-700 dark:text-amber-400">{{ $t(saleErrorUi.key, saleErrorUi.params) }}</span>
                        <button v-if="saleErrorUi.exchange && !privacy.active" type="button" class="self-start text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer" @click="openExchange">{{ $t('atsSale.exchange') }}</button>
                    </div>

                    <!-- LCX reddi (Bolum 1, Gorev 8): 'lcx' degeri, ayni kart. Cumle red kodundan gelir (LCX_REFUSAL_KEYS), aciklama
                         satiri YOK: cumlenin kendisi ne yapilacagini soyler. Amber: koruma geregi durdurulan islem. -->
                    <div v-if="quoteError && !(saleHint && quoteError === 'route')" class="w-full rounded-xl p-3 flex items-start gap-3 border transition-colors duration-300"
                         :class="quoteError === 'amount' || quoteError === 'lcx'
                            ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20'
                            : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10'">
                        <svg class="w-5 h-5 shrink-0 mt-0.5" :class="quoteError === 'amount' || quoteError === 'lcx' ? 'text-amber-500' : 'text-slate-400 dark:text-zinc-500'" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div class="flex flex-col">
                            <span class="text-sm font-bold" :class="quoteError === 'amount' || quoteError === 'lcx' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-zinc-200'">
                                {{ quoteError === 'amount' ? $t('swap.quoteAmountTooLarge') : quoteError === 'lcx' ? $t(LCX_REFUSAL_KEYS[lcxRefusal?.code] || 'swap.quoteFailed', { max: lcxRefusal?.max ?? '' }) : quoteError === 'unknown' ? $t('swap.quoteFailed') : $t('swap.quoteNoRoute') }}
                            </span>
                            <span v-if="quoteError !== 'lcx'" class="text-xs" :class="quoteError === 'amount' ? 'text-amber-600/80 dark:text-amber-300/70' : 'text-slate-500 dark:text-zinc-400'">
                                {{ quoteError === 'amount' ? $t('swap.quoteAmountTooLargeDesc') : quoteError === 'unknown' ? $t('swap.quoteFailedDesc') : $t('swap.quoteNoRouteDesc') }}
                            </span>
                        </div>
                    </div>

                    <GasTokenSelector
                        v-if="gasTokenOptions.length && !payWithAts && !saleRoute"
                        v-model="gasToken"
                        :options="gasTokenOptions"
                        :native-symbol="network.currentNetwork.nativeCurrency.symbol"
                        :native-logo="network.currentNetwork.logoURI || `/chains/${network.currentNetwork.chainId}.png`"
                        :sent-asset-address="crypto.swap.inToken?.address"
                        :send-amount="inTokenAmount"
                    />

                    <!-- ATS ucret + komisyon karti — belge "Swap ve Bridge Komisyonu".
                         SECIM YOKTUR: ATS zincirinde ucret her zaman ATS ile odenir (Send
                         akisiyla ayni kural, bkz. atsFee.pickFeeBranch).
                         ROUND 1 REVIEW: bu kart ARTIK yalniz ATS-EVM'e ozel - TON'un kendi
                         fiyat karti ve engel karti ASAGIDA, AYRI bloklar (bulgu 1: fiyatsiz
                         bir TON karti gosterilmemeli; bulgu 4: TON'un engel karti fiyat
                         kartindan BAGIMSIZ gorunebilmeli - ikisi ayni kapta oldugu surece
                         biri digerini engelliyordu). -->
                    <!-- TEK SAYI. Gosterilen tutar `atsTotalDisplay` yani ag ucreti + op1
                         (bootstrap) ucreti + komisyon — bilesenler AYRI YAZILMAZ.
                         "en fazla" YALNIZ iade GERCEKTEN mumkunse: ayni zincirde VE ucret
                         minChargeAts tabaninin USTUNDEYSE (quoteAtsTransfer.feeRefundable).
                         Eskiden KOSULSUZ aciliyordu -- capraz-zincirde bile, postOp'un hic
                         olmadigi yerde. Bu ekranda "iade edilmez" satiri BILEREK yok.
                         `atsPaidWith` burada KARTIN BASLIGI (Send/Dapp'te yesil alt satir):
                         `paid-with-key` GECILMEZ, yoksa ayni dize iki kez cizilir. -->
                    <AtsFeeCard
                        v-if="payWithAts && !saleRoute && !saleOnlyMode"
                        label-key="send.confirmTransaction.atsPaidWith"
                        paid-on-bsc-key="send.confirmTransaction.atsPaidOnBsc"
                        :amount="atsFee != null ? atsTotalDisplay : null"
                        :usd-text="atsTotalUsdText"
                        :symbol="atsSymbol"
                        :loading="atsLoading"
                        logo-uri="/ats.png"
                        :show-up-to="atsFeeRefundable"
                        :prepaid-key="atsPrepaid ? 'send.confirmTransaction.atsPrepaidNote' : null"
                    >
                      <template #decision>
                        <!-- ENGEL AYRI KART DEGIL, AYNI KARTIN ALT BOLUMU (ATS-EVM icin - bu
                             kural DEGISMEDI). Engel her zaman ucretle AYNI seyi anlatiyor ("bu
                             ucreti odeyecek ATS'niz yok / izniniz yok"); iki ayri kutuya bolmek,
                             ust kartta bir tutar gosterip hemen altinda onu odeyemeyecegini
                             soylemek oluyordu. `severity` renklendirmeyi surduruyor: 'user' ->
                             kehribar (eylem kullanicida), digerleri -> notr. 'internal' HIC
                             cizilmez (istemci hatasi).
                             `!showAtsShortfall`: eksik ATS sayiyla anlatilirken bu kuru satir
                             ("BSC aginda ATS gerekli") ayni seyi ikinci kez soyluyordu -
                             ConfirmTransaction.vue'daki engel kartinin AYNI bastirmasi. -->
                        <div v-if="atsDecision && !atsLoading && atsDecision.severity !== 'internal' && !showAtsShortfall"
                             class="flex flex-col gap-1.5 pt-2 border-t border-slate-100 dark:border-white/5">
                            <span class="flex items-start gap-1.5 text-xs font-bold"
                                  :class="atsDecision.severity === 'user'
                                     ? 'text-amber-600 dark:text-amber-400'
                                     : 'text-slate-700 dark:text-zinc-200'">
                                <svg class="w-3.5 h-3.5 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                                <span>{{ $t(atsDecision.i18nKey, { symbol: atsSymbol }) }}</span>
                            </span>
                            <span v-if="atsDecision.action === 'run-onboarding'" class="text-[10px] leading-tight text-slate-500 dark:text-zinc-400">
                                {{ $t(atsNextSteps.length > 1 ? 'send.confirmTransaction.atsOnboardingDesc' : 'send.confirmTransaction.atsBudgetLowDesc') }}
                            </span>
                            <span v-else-if="atsDecision.i18nDescKey" class="text-[10px] leading-tight text-slate-500 dark:text-zinc-400">{{ $t(atsDecision.i18nDescKey) }}</span>
                            <button v-if="atsDecision.action === 'run-onboarding'"
                                    :disabled="atsLoading"
                                    class="self-start px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold disabled:opacity-50"
                                    @click="startAtsOnboarding">
                                {{ $t('send.confirmTransaction.atsOnboardingRun') }}
                            </button>
                            <!-- ATS AL (spec §6.4): satis yolu kapaliyken bilesen HICBIR SEY cizmez. -->
                            <AtsBuyButton v-if="atsDecision.action === 'buy-ats'" :handler="openAtsPurchaseFromSwap" />
                        </div>
                      </template>

                      <!-- Bakiye yetmiyorsa AYNI KARTIN icinde (Send ekraniyla ayni
                           gerekce): ucret ve eksik bakiye TEK bir konudur - "bu takasin
                           ucreti su kadar ATS" ve "senin ATS'n su kadar eksik". Ayri
                           kart, konuyu ekranda ikiye bolerdi. -->
                      <template #shortfall>
                        <AtsShortfallNote
                            v-if="showAtsShortfall"
                            :symbol="atsSymbol"
                            :logo-uri="atsLogoURI"
                            :exact="`${atsShortfall} ${atsSymbol}`"
                            :amount-display="atsShortfallDisplay"
                            :usd-text="atsShortfallUsdText"
                            :required-display="atsRequiredTotalDisplay"
                            :balance-display="atsBalanceDisplay"
                        />

                        <!-- Istemcinin kendi hesabi: teklifin bakiyesi bu takasin ucretine
                             yetmiyor. Cumleler Send/Dapp ile AYNI; zemin YOK -- ustteki
                             bolumun kart ici dali gibi yalniz ayrac + bosluk, uyari tonunu
                             tipografi tasir. Sunucu zaten ATS almayi soyluyorsa DISLANIR:
                             ayni sey iki kez yazilmaz. -->
                        <div v-else-if="atsInsufficient && !atsLoading && !(atsDecision && atsDecision.action === 'buy-ats')"
                             class="flex flex-col gap-1 border-t border-slate-100 dark:border-white/5 pt-2 transition-colors duration-300">
                            <span class="text-xs font-bold text-rose-600 dark:text-rose-400">{{ $t('send.confirmTransaction.atsInsufficientTitle', { symbol: atsSymbol }) }}</span>
                            <span class="text-[10px] text-rose-500 dark:text-rose-300/80">{{ $t('send.confirmTransaction.atsInsufficientDesc', { amount: atsRequiredDisplay, symbol: atsSymbol }) }}</span>
                            <span v-if="atsRequiredUsdText" class="flex items-center gap-1 text-[10px] text-rose-500/80 dark:text-rose-300/70 tabular-nums">
                                <img src="/ats.png" alt="ATS" class="w-3 h-3 rounded-full shrink-0" @error="e => e.target.style.display='none'" />
                                ≈ {{ atsRequiredUsdText }}
                            </span>
                        </div>
                        <!-- ATS AL: zincirin DISINDA (araya girseydi v-else-if kopardi). Eksik-ATS bolumu
                             cizildiginde engel satiri bastirildigi icin dugme TEK kez gorunur. -->
                        <AtsBuyButton v-if="showAtsShortfall" :handler="openAtsPurchaseFromSwap" />
                      </template>
                    </AtsFeeCard>
                    <!-- GIZLI MOD: ATS yetersiz / ATS Al durumunda KIRMIZI baglanti uyarisi (2026-10-28: Para yukle'deki ATS-once kartindan tasindi).
                         Gri "satis sunucusu IP'ni gorur" notu ATS satis blogunda zaten var, burada tekrarlanmaz. Kosul: utils/privacy/privateAtsLinkWarning.js. -->
                    <PrivateAtsLinkWarning v-if="privateAtsLinkWarn" />

                    <!-- TON GASLESS UCRET KARTI (2026-09-15'te ACILDI).
                         Burada uzun bir gerekce vardi: "kart BILEREK yok, cunku takas role
                         yolunu HIC kullanamaz". Iki dayanagi da olculdu ve ikisi de YANLIS
                         cikti:
                           - Sunucunun jetton eylemi `forwardTonNano` + `forwardPayloadBoc`
                             tasiyor (ayirt edici olcum: ayni turda `gasTonNano` ve uydurma
                             bir alan "is unknown" ile REDDEDILDI, bunlar gecti).
                           - Dogrulama kapisi da acilabiliyordu: parseJettonBody artik dolu
                             forward_payload'da dusmuyor, hash'ini disari veriyor ve V5 onu
                             niyetteki yukle BIREBIR karsilastiriyor.
                         Kart artik ULASILABILIR: `refreshTonFee` arka plandan gercek role
                         eylemini alip `tonFee.load`a veriyor, yani `atsMaxFee` cozuluyor.

                         KOSUL ConfirmTransaction.vue ile AYNI: yalniz GERCEK bir teklif
                         varsa cizilir. Fiyatsiz bir ucret karti alarmdan baska bir sey
                         katmaz. -->
                    <!-- "TAHMINI" DEGIL: /relay TAM OLARAK bu kadar keser (sozlesme ss03).
                         Gerekce ConfirmTransaction.vue'daki ayni kartta uzun uzun yazili.
                         SAYI DOGRUDAN imzalanacak alandan (tonFee.atsMaxFee) - ekranda
                         AYRI bir hesap YOK, component de bicimlemez.

                         UCRET YANAR uyarisi takasta HER ZAMAN gecerli: mesaj sendMode 3
                         (IGNORE_ERRORS) ile gidiyor ve fonlanamayan bir eylem ATLANIYOR -
                         islem "basarili" sayilir, seqno ilerler, ucret kesilmistir ve takas
                         OLMAMISTIR (sozlesme ss03 adim 8). Duz gonderimde bu dal yalniz
                         jetton icindi; takasta ayrim yok -- bu yuzden `burns-warning`
                         kosulsuz. -->
                    <AtsFeeCard
                        v-if="isTonNetwork && payWithTonFee && tonFee.atsMaxFee.value != null"
                        label-key="send.confirmTransaction.tonFeeExact"
                        paid-on-bsc-key="send.confirmTransaction.tonFeePaidOnBsc"
                        no-refund-key="send.confirmTransaction.tonFeeNoRefund"
                        :amount="tonFee.atsMaxFee.value"
                        :usd-text="tonAtsFeeUsdText"
                        :symbol="atsSymbol"
                        :logo-uri="atsLogoURI"
                        burns-warning
                    >
                      <template #shortfall>
                        <!-- Eksik ATS - TON kolunda da AYNI KARTIN icinde.
                             DAR AMA GERCEK BIR YOL (olculdu, 2026-09-15): bu kartin
                             cizilmesi `atsMaxFee != null` ister, oysa `feeDecision`i
                             useTonFee YALNIZ catch dalinda yaziyor ve AYNI catch
                             `atsMaxFee`i null'a cekiyor - yani normal akista ikisi ayni
                             anda dogru OLAMAZ. Tek istisna `runOnboarding`in finally'si:
                             kurulum denemesi src-balance-missing ile duser, hemen
                             ardindan calisan `load()` bu kez BASARILI olur (atsMaxFee
                             dolar) ve finally dusen denemenin kararini geri koyar
                             (`decision.value = d`, severity USER oldugu icin `urgent`
                             ezmez). Yani kullanici "Kurulumu calistir"a bastiktan sonra
                             bu kart ATS tutariyla BIRLIKTE cizilebilir - ve sayinin tam
                             o anda gorunmesi istenen seydir.
                             Yol daralirsa (useTonFee catch/finally'si degisirse) bu dal
                             olu kalir; kaldirilmasi ZARARSIZ olur ama yanlis bir gerekce
                             birakmak ileride yanlis karar dogurur, o yuzden olcum
                             burada yaziyor. AYNI CIFT ConfirmTransaction.vue'da da var. -->
                        <AtsShortfallNote
                            v-if="showAtsShortfall"
                            :symbol="atsSymbol"
                            :logo-uri="atsLogoURI"
                            :exact="`${atsShortfall} ${atsSymbol}`"
                            :amount-display="atsShortfallDisplay"
                            :usd-text="atsShortfallUsdText"
                            :required-display="atsRequiredTotalDisplay"
                            :balance-display="atsBalanceDisplay"
                        />
                      </template>
                    </AtsFeeCard>

                    <!-- TON engel karti - ROUND 1 REVIEW BULGU 4: fiyat kartindan BAGIMSIZ bir
                         kart, cunku `tonFeeDecisionActive` fiyat hazir olmadan da (bolge
                         kapisi okunamadi - statusUnreadable) dogru olabilir. Bu ifade
                         ConfirmTransaction.vue'dakiyle HARFI HARFINE AYNI - "iki ekran ayni
                         sekilde kapılıyor" (kablolama testiyle kilitli). abort-unsafe/blocked
                         icin YENI DAL YOK, mesaj burada butonsuz cizilir. -->
                    <div v-if="tonFeeDecisionActive && feeDecision && !feeLoading && feeDecision.severity !== 'internal' && !showAtsShortfall"
                         class="w-full rounded-xl bg-white dark:bg-[#131315] border border-slate-200 dark:border-white/5 px-3 py-2.5 flex flex-col gap-1.5 transition-colors duration-300">
                        <!-- KIRMIZI YALNIZ `blocked` icin (ConfirmTransaction.vue ile AYNI
                             kural): guvenlik reddi kimsenin cozemeyecegi durumdur ve
                             onceki `user ? amber : slate` onu SESSIZ bir gri yapiyordu.
                             `transient`/`operator` KEHRIBAR - bir /status ya da /quote
                             aksakligi calisan bir gonderimi durdurmuyor. -->
                        <span class="flex items-start gap-1.5 text-xs font-bold"
                              :class="feeDecision.severity === 'blocked'
                                 ? 'text-red-600 dark:text-red-400'
                                 : 'text-amber-600 dark:text-amber-400'">
                            <svg class="w-3.5 h-3.5 shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                            <span>{{ $t(feeDecision.i18nKey, { symbol: atsSymbol }) }}</span>
                        </span>
                        <span v-if="feeDecision.action === 'run-onboarding'" class="text-[10px] leading-tight text-slate-500 dark:text-zinc-400">
                            {{ $t(feeOnboardingDescKey) }}
                        </span>
                        <span v-else-if="feeDecision.i18nDescKey" class="text-[10px] leading-tight text-slate-500 dark:text-zinc-400">{{ $t(feeDecision.i18nDescKey) }}</span>
                        <button v-if="feeDecision.action === 'run-onboarding'"
                                :disabled="feeLoading"
                                class="self-start px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold disabled:opacity-50"
                                @click="startTonOnboarding">
                            {{ $t('send.confirmTransaction.atsOnboardingRun') }}
                        </button>
                    </div>

                    <!-- EKSIK ATS - KENDI KARTIYLA, yalnizca hicbir ucret karti
                         cizilmediginde. Bu YEDEK BIR YOL DEGIL, TON kolunun NORMAL yolu:
                         bakiye yetmeyince /quote hic donmez, `atsMaxFee` null kalir ve
                         yukaridaki TON ucret karti CIZILMEZ - yani bolumun icine
                         yerlesecegi bir kart YOKTUR. Tam da sayinin en cok gerektigi
                         durumda kullanici kartsiz kalirdi. ConfirmTransaction.vue'daki
                         ucuncu yerlesimin aynisi. -->
                    <AtsShortfallNote
                        v-if="showAtsShortfall && shortfallStandalone"
                        standalone
                        :symbol="atsSymbol"
                        :logo-uri="atsLogoURI"
                        :exact="`${atsShortfall} ${atsSymbol}`"
                        :amount-display="atsShortfallDisplay"
                        :usd-text="atsShortfallUsdText"
                        :required-display="atsRequiredTotalDisplay"
                        :balance-display="atsBalanceDisplay"
                    />

                    <!-- §06.1 — ATS SATAN swap: bakiye - gaz ucreti - komisyon.
                         BACKEND BUNU DENETLEMEZ; asilirsa op zincirde AA33 ile duser ve gaz yanar. -->
                    <div v-if="payWithAts && !saleRoute && atsCapExceeded" class="w-full rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 flex flex-col gap-1 transition-colors duration-300">
                        <span class="text-sm font-bold text-red-600 dark:text-red-400">{{ $t('send.confirmTransaction.atsCapTitle') }}</span>
                        <span class="text-xs text-red-500/80 dark:text-red-300/70">{{ $t('send.confirmTransaction.atsCapDesc', { amount: atsCapDisplay, symbol: atsSymbol }) }}</span>

                        <!-- Logo + dolar, cumlenin ALTINDA. Tutar cumlede zaten var;
                             burada TEKRARLANMAZ. Fiyat yoksa satir HIC cizilmez. -->
                        <span v-if="atsCapUsdText" class="flex items-center gap-1 text-[11px] text-red-500/80 dark:text-red-300/70 tabular-nums">
                            <img src="/ats.png" alt="ATS" class="w-3 h-3 rounded-full shrink-0" @error="e => e.target.style.display='none'" />
                            ≈ {{ atsCapUsdText }}
                        </span>
                        <button class="self-start mt-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold" @click="applyAtsCap">
                            {{ $t('send.confirmTransaction.atsCapApply', { amount: atsCapDisplay }) }}
                        </button>
                    </div>

                    <div v-if="payWithAts && !saleRoute && atsError && atsErrorCode !== 'STOCK_GATE' && (!atsDecision || atsDecision.severity === 'internal')" class="w-full rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 flex flex-col gap-1 transition-colors duration-300">
                        <span class="text-sm font-bold text-red-600 dark:text-red-400">{{ $t('send.confirmTransaction.atsQuoteFailedTitle') }}</span>
                        <span class="text-xs text-red-500/80 dark:text-red-300/70">{{ $t('send.confirmTransaction.atsQuoteFailedDesc') }}</span>
                    </div>

                    <!-- Pimlico gas-token kartlari YALNIZ ATS kolunun DISINDA. ATS ile odenirken
                         ne native gaz ne de secili fee-token konu disidir; gostermek kullaniciyi
                         var olmayan bir sorunu cozmeye iter. Send ekrani ayni korumayi
                         `!isAtsTransfer` ile yapiyor (ConfirmTransaction.vue). -->
                    <div v-if="!payWithAts && !saleRoute && selectedInsufficient" class="w-full rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 flex items-start gap-3 transition-colors duration-300">
                        <svg class="w-5 h-5 text-red-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div class="flex flex-col">
                            <span class="text-sm font-bold text-red-600 dark:text-red-400">{{ $t('send.confirmTransaction.insufficientToken') }}</span>
                            <span class="text-xs text-red-500/80 dark:text-red-300/70">{{ $t('send.confirmTransaction.insufficientGasTokenDesc', { symbol: crypto.swap.inToken?.symbol?.toUpperCase() }) }}</span>
                        </div>
                    </div>

                    <div v-if="insufficientBalance" class="w-full rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 flex items-start gap-3 animate-shake transition-colors duration-300">
                        <svg class="w-5 h-5 text-red-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div class="flex flex-col">
                            <span class="text-sm font-bold text-red-600 dark:text-red-400 transition-colors duration-300">{{ $t('swap.insufficientBalance') }}</span>
                            <span class="text-xs text-red-500/80 dark:text-red-300/70 transition-colors duration-300">
                                {{ $t('swap.insufficientBalanceDesc', { 
                                    amount: (inTokenAmount - inBalance).toFixed(4), 
                                    symbol: crypto.swap.inToken?.symbol?.toUpperCase() 
                                }) }}
                            </span>
                        </div>
                    </div>

                    <!-- `!swapRelayPaysGas`: TON role kolunda gazi roleci odiyor, bu kartin
                         anlattigi native yetersizlik orada bir engel DEGIL. Asil duzeltme
                         hesabin kendisinde (`insufficientGas` artik role farkinda bir
                         COMPUTED) - buradaki kapi onun AYNASI: `!payWithAts` TON'da ISLEVSIZ
                         (isAtsChain TON chainId'sini tanimaz, payWithAts hep false), yani
                         kart TON role kolunu HIC dislamiyordu. Satilan native TON hala
                         kullanicidan cikar; o yetersizlik yukaridaki bakiye kartinin isi.
                         AYNI UCLU `swapBlockReason`a da veriliyor (`relayPaysGas`): kartin
                         kapisi ile butonun kapisi ayni soruya farkli cevap verirse kullanici
                         ekranda hicbir aciklama olmadan olu bir dugmeyle kalir.

                         `!tonFeeBlocked`: TEK ENGEL, TEK MESAJ. Bloklayici bir ucret
                         karari varken (ATS eksik, kurulum gerekli, /status okunamadi)
                         takas ZATEN olmuyor - `swapBlockReason` 'ton-fee-blocked'u bu
                         karttan ONCE donduruyor, yani buton sebebi dogru soyluyordu ama
                         EKRAN iki kirmizi kart birden ciziyordu. Ikincisi yalnizca gurultu
                         degil, YANLIS YONLENDIRME: "yeterli GRAM yok" kullaniciya GRAM
                         almasini soyler, oysa GRAM almak hicbir seyi acmaz - eksik olan
                         ATS. Kullanici ekran goruntusu 2026-09-15: "Eksik bakiye 29.1 ATS"
                         kartinin hemen altinda "Yetersiz Bakiye (Gas)" duruyordu.
                         Role kolunun self-pay'e dusmesi bu kartin isi DEGIL: o dusus
                         ancak engel KALKINCA anlamli ve o an bu kapi zaten aciliyor. -->
                    <div v-if="!payWithAts && !swapRelayPaysGas && !tonFeeBlocked && !insufficientBalance && insufficientGas && !gasToken && !saleRoute" class="w-full rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 flex items-start gap-3 animate-shake transition-colors duration-300">
                        <svg class="w-5 h-5 text-red-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div class="flex flex-col">
                            <span class="text-sm font-bold text-red-600 dark:text-red-400 transition-colors duration-300">{{ $t('swap.insufficientBalance') }} (Gas)</span>
                            <span class="text-xs text-red-500/80 dark:text-red-300/70 transition-colors duration-300">
                                {{ $t('swap.insufficientFeeBalanceDesc', {
                                    symbol: network.currentNetwork.nativeCurrency.symbol.toUpperCase()
                                }) }}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            <div class="absolute bottom-5 left-0 w-full px-4 z-20">
                <!-- ATS SATISI (spec §7): teklif gonderim aninda yenilendi; yeni fiyat yukarida, dugme
                     YENIDEN onay ister. -->
                <div v-if="saleRoute && saleNotice === 'requote'" class="mb-3 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3">
                    <p class="text-[11px] font-bold text-amber-700 dark:text-amber-400">{{ $t('atsSale.requoted') }}</p>
                </div>
                <!-- LCX onay sonucu (Bolum 1, Gorev 8). 'requote': ATS satisindaki "fiyat guncellendi" karti ile AYNI gorunum
                     (fiyat yeniden alindi, kullanici YENIDEN onaylar). 'error': arka plan reddetti, islem imzalanmadi ya da
                     sonuc kartta; ekranda kalinir. Metin anahtari lcxNotice.key'den gelir (ham kod degil, cevrilmis cumle). -->
                <div v-if="lcxNotice" class="mb-3 rounded-xl border p-3"
                     :class="lcxNotice.tone === 'requote'
                        ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10'
                        : 'border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10'">
                    <p class="text-[11px] font-bold" :class="lcxNotice.tone === 'requote' ? 'text-amber-700 dark:text-amber-400' : 'text-red-600 dark:text-red-400'">{{ $t(lcxNotice.key) }}</p>
                </div>
                <!-- FIYAT ETKISI UYARISI. Sig havuzda buyuk emir, kullanicinin verdiginin cok
                     altinda bir cikti uretir - ve kayma korumasi (`min_ask_units`) bunu
                     ENGELLEMEZ, cunku o zaten dusmus fiyata gore hesaplanir. Bu yuzden
                     ACIK ONAY isteniyor; onay verilene kadar Takas dugmesi KILITLI.
                     Onay her yeni teklifte dusuyor (bkz. priceImpactAcknowledged). -->
                <div v-if="priceImpactHigh" class="mb-3 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3">
                    <p class="text-[11px] font-bold text-amber-700 dark:text-amber-400">{{ $t('swap.priceImpactTitle') }}</p>
                    <p class="mt-1 text-[10px] text-amber-700/80 dark:text-amber-400/80 leading-relaxed">{{ $t('swap.priceImpactBody') }}</p>
                    <p v-if="lcxImpactAtBuildLimit" data-swap-lcx-impact-warn class="mt-2 text-[11px] font-bold text-amber-700 dark:text-amber-400">{{ $t('swap.lcx.impactTooHigh') }}</p>
                    <label class="mt-2 flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" v-model="priceImpactAcknowledged" class="accent-amber-600" />
                        <span class="text-[11px] font-bold text-amber-800 dark:text-amber-300">{{ $t('swap.priceImpactAck') }}</span>
                    </label>
                </div>

                <button 
                    class="w-full py-4 rounded-2xl font-bold text-base tracking-wide flex items-center justify-center gap-2 transition-all duration-300 shadow-md dark:shadow-lg"
                    :class="isValid() 
                        ? 'bg-linear-to-r from-indigo-600 to-purple-600 text-white hover:scale-[1.02] shadow-indigo-500/20 cursor-pointer' 
                        : 'bg-slate-200 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 cursor-not-allowed border border-transparent dark:border-white/5'"
                    :disabled="!isValid()"
                    @click="onPrimary"
                >
                    <div v-if="loading || swapLoading" class="flex items-center gap-2">
                        <svg class="w-5 h-5 animate-spin text-white/70" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-dasharray="16" stroke-dashoffset="16" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3c4.97 0 9 4.03 9 9"><animate fill="freeze" attributeName="stroke-dashoffset" dur="0.2s" values="160"/><animateTransform attributeName="transform" dur="1.5s" repeatCount="indefinite" type="rotate" values="0 12 12360 12 12"/></path></svg>
                        <span>{{ $t('swap.loading') }}</span>
                    </div>
                    <!-- Buton metni BLOKLAMA SEBEBINI soylemeli. ATS kolunda sebep cogu zaman
                         bakiye DEGILDIR (kurulum gerekli, /status hazir degil) ve "Yetersiz
                         Bakiye" yazmak kullaniciyi olmayan bir sorunu cozmeye — daha fazla ATS
                         almaya — iter. Ayni gerekce ConfirmTransaction.vue'daki confirmLabel'da.
                         Sebep artik `swapGuard.swapBlockReason`'dan gelir; sira ORADA baglayicidir
                         — `select-in-token` ATS dalindan ONCE. Bugun Polygon'da token secili
                         degilken buton "ATS ile gonderilemiyor" yaziyordu; oysa ATS teklifi hic
                         istenmemisti, sebep token secilmemis olmasiydi. -->
                    <span v-else-if="['insufficient-balance', 'ats-insufficient', 'ats-cap', 'insufficient-gas', 'fee-token-insufficient'].includes(blockReason)">{{ $t('swap.insufficientBalance') }}</span>
                    <!-- `ton-fee-blocked` AYNI metni alir: iki kolda da sebep bakiye DEGIL,
                         ucret yolunun su an kullanilamamasidir. Sebebin AYRINTISI zaten
                         yukaridaki TON engel kartinda yaziyor. -->
                    <span v-else-if="blockReason === 'ats-not-ready' || blockReason === 'ton-fee-blocked'">{{ $t('send.confirmTransaction.atsCannotSend') }}</span>
                    <span v-else-if="blockReason === 'select-in-token' || blockReason === 'select-out-token'">{{ $t('swap.selectToken') }}</span>
                    <span v-else-if="blockReason === 'unsupported-chain'">{{ $t('swap.unsupportedChain') }}</span>
                    <span v-else-if="blockReason === 'stock-gate'">{{ $t(gateCta.labelKey) }}</span>
                    <span v-else-if="saleRoute">{{ $t('atsSale.buy') }}</span>
                    <span v-else>{{ $t('swap.confirm') }}</span>
                </button>
            </div>
        </section>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ethers } from 'ethers'
import contract_addresses from '../data/contract_addresses.json'
import { networkStore } from '../store/network'
import { useTokenBalance } from '../composables/useTokenBalance'
import { isNativeAsset } from '../utils/nativeAsset'
import { isBStock } from '../utils/bstocks'
// ILK ALIM KAPISI (arayuz aynasi; yetkili kapi arka planda).
import { stockOutputIssuer } from '../utils/tokenizedStocks'
import { unavailableOutput } from '../utils/stockGate/offerable'
import { useStockEligibility } from '../composables/useStockEligibility'
import { useStockGate, gateAllows } from '../composables/useStockGate'
import { parseStockGateError } from '../utils/stockGate/errors'
import { gateCtaOf } from '../utils/stockGate/gateCta'
import StockGateBand from './stocks/StockGateBand.vue'
import Back from './Back.vue'
import ChangeNetwork from './ChangeNetwork.vue'
import { preventInvalidKeys } from '../utils/preventInvalidKeys'
import { cryptoStore } from '../store/crypto'
import SwapFrom from './swap/swapFrom.vue'
import { popupStore } from '../store/popup'
import { pageStore } from '../store/pageStore'
import { privacyStore } from '../store/privacy'
import SwapTo from './swap/swapTo.vue'
import Settings from './swap/Settings.vue'
import { useTransactionStore } from '../store/transaction'
import { configStore } from '../store/config'
import { isGaslessChain } from '../utils/gaslessConfig'
import GasTokenSelector from './GasTokenSelector.vue'
import { useGasToken } from '../composables/useGasToken'
import { useAtsOpFee } from '../composables/useAtsOpFee'
import { useTonFee } from '../composables/useTonFee'
import { isAtsChain, getAtsConfig, isCrosschainCollection, ATS_COINGECKO_ID, ATS_LOGO_URI } from '../utils/atsConfig'
// EKSIK ATS bolumu Send ekraniyla ORTAK: metin ve duzen bilesende, hesap saf
// katmanda. Takas ekrani kendi kopyasini yazsaydi, biri duzeltilip digeri geride
// kalirdi - bu depoda yasanmis ayrisma tam olarak buydu.
import AtsShortfallNote from './AtsShortfallNote.vue'
import AtsFeeCard from './AtsFeeCard.vue'
import AtsBuyButton from './AtsBuyButton.vue'
import PrivateAtsLinkWarning from './privacy/PrivateAtsLinkWarning.vue'
import { privateAtsLinkWarningVisible } from '../utils/privacy/privateAtsLinkWarning'
import { useAtsPurchase, salePayRecord, ATS_SALE_OUT_RECORD } from '../composables/useAtsPurchase'
import { useAtsFuel } from '../composables/useAtsFuel'
import { atsRequiredFromBudget, atsShortfallAmount } from '../utils/atsShortfall'
// ATS tutarlarinin EKRAN bicimi - ConfirmTransaction.vue ile ORTAK (gerekce o
// dosyanin basinda; bolum ayni, sayinin okunusu da ayni olmali).
import { formatAtsAmount } from '../utils/atsAmountFormat'
import { useUsdPrice } from '../composables/useUsdPrice'
import { useMoney } from '../composables/useMoney'
import { tokenToUsd } from '../utils/assetPrice'
import { pickFeeBranch } from '../utils/atsFee'
import { clampToDecimals, isInsufficientBalance } from '../utils/swapValidation'
import { SEND_PERCENTS, percentAmount, spendableBalance } from '../utils/sendPercent'
import { buildNativeToken } from '../utils/nativeToken'
import { needsNativeReserve, reserveFromQuote, swapGasFallbackCost, SWAP_GAS_FALLBACK, TON_SWAP_GAS_RESERVE } from '../utils/nativeReserve'
// Native varsayilan artik AGDAN gelmiyor; gerekce utils/nativeToken.js basinda.
import { reconcileSwapToken } from '../utils/swapTokenState'
import { isTon, FLOW } from '../utils/chainKind'
import { tonRouterListesi, rawAdres } from '../utils/ton/tonRouters'
import { Address } from '@ton/core'
import { useFlowScreenGuard } from '../composables/useFlowScreenGuard'
import { useQuoteScopeGuard } from '../composables/useQuoteScopeGuard'
import { getTonClient } from '../utils/ton/tonClient'
import { getTonBalance } from '../utils/ton/tonBalance'
// Gaz ihtiyacinin VE gaz engelinin kurali zincir tarafindaki KAPI 6 ile ayni yerde
// yasar (saf katman) - ikisi de davranissal olarak orada olculuyor.
import { tonSwapGasNeed, tonSwapGasBlocked } from '../utils/ton/tonSwapGasNeed'
import { getJettonBalance } from '../utils/ton/jettonBalance'
import { getJettonWalletAddress } from '../utils/ton/jettonAddress'
import { ensureTonAddress } from '../utils/ton/tonIdentity'
import { swapBlockReason } from '../utils/swapGuard'
import { resolveTxError } from '../utils/txErrors'
// Motorun hata metinleri buraya chrome.runtime uzerinden yalniz STRING olarak gelir;
// sabitler swapRoutes.js'te (saf katman) durur ki iki taraf ayni metni tekrar yazmasin.
import { LIQUIDITY_GATE_ERROR, NO_ROUTE_ERROR, parsePriceImpactPercent, MAX_PRICE_IMPACT_PERCENT, LCX_BUILD_IMPACT_LIMIT_PERCENT } from '../utils/swapRoutes'
import TokenAvatar from './TokenAvatar.vue'
// ATS SATIS YOLU (spec docs/superpowers/specs/2026-10-04-ats-satin-alma-design.md §6.3).
import { isAtsSaleRoute, isAtsSaleHint, salePayTokenFor } from '../utils/atsSaleRoute'
import { ATS_SALE_REFRESH_MS, ATS_SALE_COMMISSION_PCT, ATS_SALE_ATS, ATS_SALE_CHAIN_ID, isAtsSaleLive } from '../utils/atsSaleConfig'
import { isSameChainId } from '../utils/vm'
import { saleErrorView, salePriceText, SALE_CODE_PRIVATE_BLOCKED } from '../utils/atsSaleView'
import { PRIVATE_GATE_CODES } from '../utils/privacy/privacyGate'
import { ATS_BUY_URL } from '../utils/atsFuel'
import { atsPurchaseBlocked } from '../utils/atsPurchaseGate'
import { PRIVATE_ATS_SALE } from '../utils/featureFlags'

const network = networkStore()
const crypto = cryptoStore()
const privacy = privacyStore()
const popups = popupStore()
const config = configStore()

// TOKENIZE HISSE ROZETI -- secili tokenin yaninda "Hisse" etiketi.
//
// chainId AKTIF AGDAN okunur, tokenin kendi alanindan DEGIL: takas TEK
// ZINCIRLI ve swapFrom.vue'nun `selectToken`i baska zincirdeki bir tokeni
// secerken ONCE agi o zincire cevirip SONRA inToken'i yaziyor. Yani inToken/
// outToken her zaman aktif agin tokenidir. Ayrica bu ekrandaki her bakiye/
// kotasyon cagrisi da ayni kaynagi kullanir (`network.currentNetwork?.chainId`,
// bkz. useTokenBalance cagrisi) -- rozeti baska bir kaynaga baglamak rozetin
// bakiyeyle CELISEBILECEGI bir yol acardi.
//
// `isBStock` zincir != 56'yi kendisi eler, yani TON/Solana'da HIC true olmaz.
const inTokenIsBStock = computed(() => isBStock(network.currentNetwork?.chainId, crypto.swap.inToken?.address))
const outTokenIsBStock = computed(() => isBStock(network.currentNetwork?.chainId, crypto.swap.outToken?.address))

// ILK ALIM KAPISI (spec 5.2, 6.4). Karar CIKTI tokenina bakar: Sat (girdisi hisse, ciktisi baska bir token) ve hisse
// olmayan her cikti kapiyi hic sormaz (ihracci null -> useStockGate idle, mesaj YOK). Zincir AKTIF AGDAN okunur
// (outTokenIsBStock ile ayni gerekce: takas tek zincirli). Bu yalniz arayuz AYNASIDIR: yetkili kapi arka plandadir
// (swap / swapQuote / atsSwapFeeQuote kapi oncesi 'queued' yazmaz ve ag cagrisi atmaz).
// Arka planla AYNI arama (stockOutputIssuer): katalog ihraccisi YA DA emekli adres (K28 xStocks, K42 bStocks BMNRB / FLNCB). stockEntry yalniz
// katalogu bilir; emekli bir bStock secili ciktiyken bant gorunmez ve kapi aynasi acik gorunurken arka plan alimi reddederdi.
const outStock = computed(() => {
    const issuer = stockOutputIssuer(network.currentNetwork?.chainId, crypto.swap.outToken?.address)
    return issuer ? { issuer } : null
})
const stockGate = reactive(useStockGate(() => outStock.value?.issuer ?? null))
// 'idle' | 'ok' | 'warn' acik; 'checking' | 'blocked' | 'error' kapali (miktar, teklif ve CTA pasif).
const stockGateOpen = computed(() => gateAllows(stockGate.state))
// reverse() icin KENDI uygunluk aboneligi (K34): swapTo popup'tir ve reverse() calisirken kapalidir, tekil store'un anlik
// goruntusune guvenilemez. Yalniz Odenen token katalog hissesiyse acilir (hisse olmayan Odenen ile STOCK_GATE_STATUS gitmez).
const { isAvailable: reverseIssuerAvailable } = useStockEligibility({
    enabled: () => stockOutputIssuer(network.currentNetwork?.chainId, crypto.swap.inToken?.address) !== null,
})
// D3 (sahip karari 2026-10-16): ana CTA etiketi ve kipi nedene baglidir (utils/stockGate/gateCta.js, tek karar noktasi).
// mode 'open' normal etiket; 'locked' PASIF dugme + KISA neden etiketi (K32: kilitliyken tiklama hicbir sey yapmaz).
const gateCta = computed(() => gateCtaOf(stockGate))

// Slippage YÜZDE olarak saklanır: Settings hazır değerleri 0.5 ve 1.0, varsayılan
// seçim 0.5. Yedek değer 0.05 idi — Settings 0.5% gösterirken gerçekte 0.05%
// kullanılıyordu, yani ayarlara hiç girmemiş kullanıcı 10 kat dar toleransla
// işlem yapıyor ve router normal fiyat hareketinde bile revert ediyordu.
const DEFAULT_SWAP_SLIPPAGE = 0.5

// TON ucret onizlemesi teklif akisini EN FAZLA bu kadar bekletir (bkz. getSwapData
// icindeki `Promise.race`). Zincirindeki ag cagrilarinin hicbirinde zamanasimi
// olmadigi icin ustte bir sinir SART: sinirsiz bir bekleme, askida kalan tek bir
// fetch yuzunden Takas dugmesini kalici olarak "teklif yukleniyor"da birakirdi.
// 2.5 sn: saglikli turda dort cagri bunun ALTINDA bitiyor (yani normalde sure hic
// dolmuyor), dolarsa da akis fail-closed devam edip bayrak cozulunce kendini duzeltiyor.
const TON_FEE_PREVIEW_TIMEOUT_MS = 2500

const inTokenAmount = ref(0)
const swapData = ref(null)
// null | 'amount' (derinlik esigi) | 'route' (havuz yok). Tanimadigimiz hatalar burada
// null kalir: teklif yolu RPC hatasinda da patlayabiliyor ve ona "rota yok" demek yanlis
// bilgi vermek olur.
const quoteError = ref(null)

// --- LCX (Bolum 1, Gorev 8) ----------------------------------------------------------------------------------------------
// Arka plan LCX yolunda iki sey doner: teklif (`data.lcxQuote`, opak: ekran dokunmadan SWAP / ATS ucret teklifine geri
// tasir, bkz. swap() ve refreshAtsOpFee) ve red (`code: 'LCX_REFUSED'`, `lcxCode`, `lcxDetails`).
//   quoteError === 'lcx'  : LCX reddetti ve red kodunun kendi cumlesi var; `lcxRefusal` = { code, max }. `max` YALNIZ
//                           insufficient_liquidity'de, `fillsUpTo`tan bicimlenmis metin (aksi halde null).
//   lcxNotice             : onaydan sonraki sonuc { key, tone: 'requote' | 'error', scope? }; key bir i18n anahtaridir. Token / miktar
//                           degisince, yeni onay denemesinde ve ag / hesap degisince silinir. `scope` yalniz BUILD reddinde vardir ve onu teklif
//                           yolunun silmesinden korur (lcxScope / clearQuoteNotice).
//   build reddi           : onaydan sonra SWAP yaniti `LCX_UNAVAILABLE` + dize `lcxCode` ya da `LCX_REFUSED` (imzadan ONCE verilen ret): cumleyi
//                           lcxBuildRefusalKey secer ve lcxNotice'a yazar; ekranda KALIR (K32.4). Teklif ve build yolu AYNI tabloyu (LCX_REFUSAL_KEYS) okur.
// Red kodu -> cumle. Tabloda olmayan kod teklif yolunda 'unknown' (mevcut "teklif alinamadi") kartina duser: sebep UYDURULMAZ.
// AYNI tablo iki yolda okunur: teklif reddi (quoteError 'lcx') ve build reddi (handleLcxSwapResponse, lcxBuildRefusalKey). off_reference artik
// KENDI cumlesini tasir (belowTolerance ile paylasmaz); no_reference_price hisse teklifinin kardesi kodu olarak noReferenceRate'i paylasir.
const LCX_REFUSAL_KEYS = {
    below_tolerance: 'swap.lcx.belowTolerance',
    off_reference: 'swap.lcx.offReference',
    off_peg: 'swap.lcx.offPeg',
    insufficient_liquidity: 'swap.lcx.insufficientLiquidity',
    no_reference_rate: 'swap.lcx.noReferenceRate',
    no_reference_price: 'swap.lcx.noReferenceRate',
    excluded_coin: 'swap.lcx.excluded',
    excluded: 'swap.lcx.excluded',
    use_rwa: 'swap.lcx.useStocks',
    impact_too_high: 'swap.lcx.impactTooHigh',
    too_large_for_block: 'swap.lcx.tooLargeForBlock',
    transfer_tax: 'swap.lcx.transferRestricted',
    transfer_blocked: 'swap.lcx.transferRestricted',
    pricing_unreliable: 'swap.lcx.pricingUnreliable',
    not_a_stablecoin: 'swap.lcx.notAStablecoin',
}
// BUILD reddi cumlesi (SWAP yaniti: code LCX_UNAVAILABLE + lcxCode, bkz. utils/lcx/calls.js lcxErrorBody). Karar:
//   lcxCode dize degil / yok  -> swap.lcx.unavailable (hizmet yok, kapi kapali, gizli hesap ...: sebep LCX reddi degil)
//   tabloda VAR               -> tablodaki cumle; insufficient_liquidity HARIC ({max} cumlesi build'de deger tasimaz)
//   baska her dize            -> swap.lcx.refused ("hazirlanamadi, hicbir sey gonderilmedi"; sebep uydurulmaz)
// Yalniz tablonun KENDI anahtarlari sayilir (constructor, __proto__ gibi Object.prototype uyeleri tablo girdisi degildir).
const lcxBuildRefusalKey = (lcxCode) => {
    if (typeof lcxCode !== 'string') return 'swap.lcx.unavailable'
    const renderable = Object.prototype.hasOwnProperty.call(LCX_REFUSAL_KEYS, lcxCode) && lcxCode !== 'insufficient_liquidity'
    return renderable ? LCX_REFUSAL_KEYS[lcxCode] : 'swap.lcx.refused'
}
const lcxRefusal = ref(null)
const lcxNotice = ref(null)
// BUILD reddi bildirimi KALICIDIR (K32.4): { key, tone: 'error', scope }. `scope` reddin ait oldugu hesap / mod sayaci + ag + giris tokeni + cikis tokeni + miktardir
// (lcxScope). Teklif yolu (saglikli yenileme, teklif hatasi, yakalanan hata) bildirimi clearQuoteNotice ile siler ve ayni scope'taki
// build reddini KORUR; scope'u olmayan her bildirim ("fiyat degisti", hizmet yok, adres uyusmazligi, bakiye ...) bugunku gibi silinir.
// Cift ya da miktar degisince (token / miktar izleyicisi), ag ya da hesap degisince ve yeni onay denemesinde bildirim KOSULSUZ silinir.
// Hesap / gizli mod degisimi (onQuoteScopeChange) cifti ve miktari degistirmez: sayac kapsamin parcasidir, eski hesabin gec gelen reddi yeni hesaba yazilmaz.
// K44: SWAP yanitinin HER bildirimi (kalici build reddi, kisa omurlu hata, "fiyat degisti") yalniz basis kapsami hala gecerliyse yazilir (handleLcxSwapResponse).
// Basis kapsami swap() icinde, mesaj kurulduktan SONRA ve mesajin kendi alanlarindan kurulur: depo okumasi sirasinda cift / miktar degistiyse reddedilen islem
// ekrandaki islemdir; degisip geri dondugunde ekrandaki islem DEGILDIR. Hesap / mod sayaci ise basis anindadir.
let lcxScopeEpoch = 0
// K44: ayni bicim iki yerde kurulur: simdiki ekrandan (lcxScope) ve SWAP'a giden mesajin kendi alanlarindan (swap() icindeki basis kapsami).
const lcxScopeOf = (epoch, chainId, inAddress, outAddress, amount) => [epoch, chainId, inAddress, outAddress, amount].join('|')
const lcxScope = () => lcxScopeOf(lcxScopeEpoch, network.currentNetwork?.chainId, crypto.swap.inToken?.address, crypto.swap.outToken?.address, inTokenAmount.value)
const clearQuoteNotice = () => {
    const n = lcxNotice.value
    if (n && typeof n.scope === 'string' && n.scope === lcxScope()) return
    lcxNotice.value = null
}
// Ortaklik satiri (Gorev L1): GOSTERILEN teklif LCX'inse (motor lcx VE lcxQuote var), teklif yuklenmiyorken ve teklif hatasi yokken tek,
// sade bir metin satiri (swap.poweredByLcx). Yalniz ekrandaki durumu okur; hicbir istek atmaz.
const lcxCreditShown = computed(() => !swapLoading.value && !quoteError.value
    && swapData.value?.routerType?.name === 'lcx' && Boolean(swapData.value.lcxQuote))
// "Minimum received" satiri (T28, K57): yalniz gosterilen degerin IMZALANAN en az cikti oldugu motorlarda (LCX lcxQuote, TON tonQuote,
// ATS satis saleQuote) ve swapData.minimumReceived bos olmayan bir dizeyse cizilir. Uniswap/Pancake teklifinin minimumReceived'i teklif
// anindaki rotadandir; imzada rota yeniden aranip amountOutMin yeniden hesaplandigi icin o motorda satir YOKTUR (son inceleme I-1).
// Deger OLDUGU GIBI yazilir (mapper onu imzalanan en az ciktidan, cikti tokeninin ondaligiyla KIRPARAK bicimler); yuvarlama ya da toFixed yoktur.
const minReceivedShown = computed(() => Boolean(swapData.value?.lcxQuote || swapData.value?.tonQuote || swapData.value?.saleQuote)
    && typeof swapData.value?.minimumReceived === 'string' && swapData.value.minimumReceived.trim() !== '')

// `lcxDetails` GUVENILMEZ sunucu verisidir: yalniz `fillsUpTo` okunur, ham birim (rakam dizgesi ya da tam sayi) olmali ve
// girdi tokeninin ondaligiyla bicimlenir. Gecersiz / sifir / bicimlenemeyen deger null: cagiran "en fazla {max}" demez.
// "En fazla" bir USTSINIRDIR: gosterilen sayi gercek sinirdan BUYUK olamaz (kullanici tam o sayiyi yazinca yine reddedilirdi).
// Bu yuzden kayan noktaya (fmt / toFixed) hic girilmez; formatUnits dizgesi 4 ondaliga YUVARLANMADAN KIRPILIR.
const lcxMaxText = (details, token) => {
    const raw = details !== null && typeof details === 'object' && !Array.isArray(details) ? details.fillsUpTo : undefined
    let units = null
    if (typeof raw === 'string' && /^[0-9]{1,78}$/.test(raw)) units = BigInt(raw)
    else if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) units = BigInt(raw)
    const decimals = Number(token?.decimals)
    if (units === null || units <= 0n || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null
    const [whole, fraction = ''] = ethers.formatUnits(units, decimals).split('.')
    const kept = fraction.slice(0, 4).replace(/0+$/, '')
    // Kirpinca hicbir sey kalmadiysa (0.00009 gibi) "en fazla 0" denemez: cagiran "miktar cok buyuk" kartina duser.
    if (BigInt(whole) === 0n && kept === '') return null
    const text = kept ? `${whole}.${kept}` : whole
    const symbol = String(token?.symbol || '').toUpperCase()
    return symbol ? `${text} ${symbol}` : text
}

// --- ATS SATIS YOLU (spec §6.3) ---------------------------------------------------------
//
// Bayrak acik + zincir 56 + hedef ATS + kaynak USDT/USDC/BNB. Karar saf katmanda
// (utils/atsSaleRoute.js) ve arka planin erken dali AYNI fonksiyonu sorar: ikisi ayrisirsa ekran
// satis teklifi gosterirken gonderim Pancake'e giderdi.
const saleRoute = computed(() => isAtsSaleRoute({
    chainId: network.currentNetwork?.chainId,
    inTokenAddress: crypto.swap.inToken?.address,
    outTokenAddress: crypto.swap.outToken?.address,
}))
// GIZLI MOD + PRIVATE_ATS_SALE KAPALI: Gizli Hesap ATS alamaz (gizli-mod spec 23.8). Satis cifti secili kalir (Pancake'e
// DUSMEZ) ama teklif ISTENMEZ, dugme kapali, yerine kisa aciklama cizilir. Bayrak aciksa (K13) bu kapi hic kapanmaz:
// Gizli Hesap kendi alimini yapar (teklif istenir, isValid() teklife baglidir). Tek kosul: utils/atsPurchaseGate.js.
const purchaseBlockedInPrivate = computed(() => atsPurchaseBlocked(privacy))

// YALNIZ ATS SATIN ALMA KIPI (2026-10-31, "ATS al bos ekran"). Gizli modda KLASIK Takas/Kopru HER ZAMAN kapali (PRIVATE_SWAP_BRIDGE'nin degerinden
// bagimsiz; bayrak yalniz kendine Takas/Kopru'yu, yani PrivateTransfer swap/bridge ekranlarini acar); Gonder'deki "ATS al" ise bu ekrani acar:
// satin alma ekrani Takas'in KENDISIDIR (satis rotasi). App.vue 'swap' sayfasini Gizli Hesap kendi alimini yapabildigi surece baglar ve ekran BU
// kipte genel takas OLMAZ: alinan token ATS'ye sabit, yon/secici/ag/ayarlar yok, odeme listesi yalniz BNB/USDT/USDC, satis cifti disinda HICBIR
// istek (SWAP, SWAP_QUOTE, ATS_SWAP_FEE_QUOTE, Kopru) gitmez. Kosul SABITTIR (token secimine bakmaz): ekran kullanici uzerindeyken kaybolmaz.
const saleOnlyMode = computed(() => privacy.active)
// Kipin calisabilecegi durum: BSC + satis canli + alim (PRIVATE_ATS_SALE) acik. Degilse ekran ana sayfaya doner (bos ekran asla).
const saleOnlyAllowed = () => isSameChainId(network.currentNetwork?.chainId, ATS_SALE_CHAIN_ID)
    && isAtsSaleLive() && !purchaseBlockedInPrivate.value
// Cift satis cifti degilse openAtsPurchase'in kullandigi yardimcilarla kurulur (odeme tokeni gecerliyse KORUNUR).
const normalizeSalePair = () => {
    if (!salePayTokenFor(crypto.swap.inToken?.address)) crypto.swap.inToken = salePayRecord()
    if (String(crypto.swap.outToken?.address || '').toLowerCase() !== String(ATS_SALE_ATS).toLowerCase()) {
        crypto.swap.outToken = { ...ATS_SALE_OUT_RECORD }
    }
}
// SETUP'ta (ilk cizimden ONCE, izleyiciler kurulmadan): tokenler dogru cifte cekilir. Sayfa degisimi ise onMounted'ta (gecis kilidi).
if (saleOnlyMode.value && saleOnlyAllowed()) normalizeSalePair()
const saleBlockedPrivate = computed(() => saleRoute.value && purchaseBlockedInPrivate.value)
// Hedef ATS ama kaynak odeme tokeni degil: genel "rota yok" yerine yol gosterilir.
const saleHint = computed(() => isAtsSaleHint({
    chainId: network.currentNetwork?.chainId,
    inTokenAddress: crypto.swap.inToken?.address,
    outTokenAddress: crypto.swap.outToken?.address,
}))
// Secili birimde tutar yazici. Hesaplanan karsilik metinleri (salePrice, saleErrorUi.params.usd ve
// asagidaki *UsdText'ler) SON BICIMLI tutardir ("$0.0504", "₺2,02", kur yokken "USD 0.0504"):
// sablon yalniz "≈ " ekler, sembol basmaz.
const { money } = useMoney()
// Teklif asamasinin hatasi (her teklif turunda sifirlanir) ile yurutmenin hatasi (token/miktar
// degisene ya da yeni bir deneme baslayana kadar KALIR: 20 sn'lik yenileme onu silmemeli).
const saleError = ref(null)
const saleExecError = ref(null)
// 'requote': gonderim aninda teklifin suresi azalmisti, yeni fiyat gosterildi (spec §7).
const saleNotice = ref(null)
const saleErrorUi = computed(() => saleErrorView(
    saleBlockedPrivate.value ? { code: SALE_CODE_PRIVATE_BLOCKED } : (saleExecError.value || saleError.value),
    { privateSale: PRIVATE_ATS_SALE, money },
))
// ALIM SONUCU BILINMIYOR (spec §7): `result-unknown` ya da "teklif kullanildi" (`consumed`:
// sunucu bu teklifi zaten bir op icin imzalamisti). Op imzalanmis ve gonderilmis olabilir, yani
// yeni teklif istemek ikinci bir alima kapi acar. Bekletme `saleExecError`'dan TURETILIR:
// token/miktar degisince izleyici hatayi siler, bekletme kendiliginden kalkar.
const saleOutcomeUnknown = computed(() => saleRoute.value
    && (saleExecError.value?.code === 'result-unknown' || saleExecError.value?.consumed === true))
const salePrice = computed(() => salePriceText(swapData.value?.saleQuote?.display?.price, money))
// Sayiya cevrilir: sunucu 0'i dize ("0") olarak da gonderebilir. Alan YOKSA ya da sayi degilse
// yedek %1 gosterilir -- bilinmeyen komisyonu "yok" diye gostermek alinan bir ucreti saklardi.
const saleCommissionPct = computed(() => {
    const raw = swapData.value?.saleQuote?.display?.commissionPct
    // null/'' AYRICA elenir: Number(null) ve Number('') 0 verir.
    const n = raw == null || raw === '' ? NaN : Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : ATS_SALE_COMMISSION_PCT
})
// MEXC'ye giden yol ozel modda HICBIR durumda yok (E22): dugme cizilmez, bu islev de gizli modda hicbir sey acmaz.
const openExchange = () => { if (!privacy.active) window.open(ATS_BUY_URL, '_blank') }

const isTonNetwork = computed(() => isTon(network.currentNetwork))

// FIYAT ETKISI ONAYI. Sig havuzda buyuk emir, kullanicinin verdiginin cok
// altinda bir cikti uretir - ve `minAskUnits` bunu ENGELLEMEZ, cunku o zaten
// dusmus fiyata gore hesaplanir. Yani kayma korumasi fiyat etkisine karsi
// KORUMAZ; kullanicidan ACIK onay istenir.
//
// Onay HER YENI TEKLIFTE dusurulur: onceki teklif icin verilen onay yenisine
// tasinirsa kapi hic sorulmadan acilmis olur (zehirli adres onayindaki ayni
// karar, useAddressSecurity.js).
const priceImpactAcknowledged = ref(false)

// Teklif fiyat etkisi esigi asiyor mu?
//
// ESKIDEN `isTonNetwork.value && depthGateWarning` idi: EVM'de bu ifade ASLA
// true olmuyordu, yani onay kutusu ve buton kilidi yalnizca TON'da vardi.
// V3 rotalarinda fiyat etkisi artik gercekten olculuyor, kapi EVM'de de acik.
//
// 'N/A%' (olculemedi) YUKSEK SAYILMAZ ve takasi KILITLEMEZ - ama kullanici
// uyarisiz da kalmaz: priceImpactUnmeasured satiri o durumu HER ZAMAN bildirir.
const priceImpactHigh = computed(() => {
    if (isTonNetwork.value) return swapData.value?.depthGateWarning === true
    const measured = parsePriceImpactPercent(swapData.value?.priceImpact)
    return measured !== null && measured > MAX_PRICE_IMPACT_PERCENT
})

// LCX build'i fiyat etkisi >= %15 olan teklifi reddeder (LCX_BUILD_IMPACT_LIMIT_PERCENT). Basmadan ONCE tek amber uyari satiri icin; yalniz UYARI:
// dugme kilitlenmez (sayi bizim teklif ayristirmamizdir, build karari LCX'indir). 'N/A%' (olculemedi) uyari sayilmaz.
const lcxImpactAtBuildLimit = computed(() => {
    if (swapData.value?.routerType?.name !== 'lcx') return false
    const measured = parsePriceImpactPercent(swapData.value.priceImpact)
    return measured !== null && measured >= LCX_BUILD_IMPACT_LIMIT_PERCENT
})

// Teklifte fiyat etkisi OLCULEMEDI mi ('N/A%', TON'da 'NaN%')? Uyari satirinin
// TEK kosulu; kural her zincirde ayni.
//
// Eskiden satir `depthGateWarning`a bagliydi. O bayrak V3 etkisinin hic
// olculemedigi donemde yazildi (V2 derinlik kapisinda elendi VE V3 kazandi) ve
// iki yonde yanlis calisiyordu: V2 havuz uyusmazligi ya da V3 probunun dusmesi
// 'N/A' uretip bayrak false kalinca kullanici NE kart NE uyari goruyordu; etki
// OLCULUP %5'i asinca da "Fiyat etkisi yuksek" kartinin yaninda "olculemedi"
// yaziyordu. TON'da depthGateWarning "etki yuksek" demek (background.js): o
// durumda etki sayisaldir ve bu satir cikmaz, onay karti cikar.
const priceImpactUnmeasured = computed(() => !!swapData.value
    && parsePriceImpactPercent(swapData.value.priceImpact) === null)
// null | 'unsupported-chain' | 'chain-mismatch' | 'foreign-asset'. Girdi tokeni cozulemediginde ekran
// bunu SOYLEMEK zorunda: eski davranis (undefined token + dolu bakiye satiri)
// kullaniciyi "token secili" sanmaya itiyordu.
const tokenNotice = ref(null)
const inBalance = ref(0)
const outBalance = ref(0)

const swapLoading = ref(false)
const loading = ref(false)
const balanceLoading = ref(false)
// EVM kolunun gaz yetersizligi. Duz bir ref KALIYOR ve kalmali: orada karar tek bir
// anin girdilerinden turer (provider bakiyesi + gaz tahmini) ve sonradan degisen bir
// kolu yoktur. TON kolu AYRIDIR ve COMPUTED'dir (asagida `tonInsufficientGas`,
// gerekcesiyle birlikte); ikisi `insufficientGas` computed'inde birlesir.
const evmInsufficientGas = ref(false)
const activeAccount = ref(null)

const { gasToken, gasTokenOptions, selectedInsufficient, loadGasOptions } = useGasToken()

// --- ATS ile ode (swap/bridge komisyonu) ---------------------------------------------
//
// SECIM YOKTUR; ATS ZORUNLUDUR — kural Send akisiyla BIREBIR ayni (bkz. atsFee.pickFeeBranch:
// dapp degilse ve zincir ATS ise kosulsuz 'ats', native'e dusus yok).
//
// ONCE bir onay kutusu olarak yapilmisti; iki sebeple YANLISTI:
//   1. Ayni cuzdanda iki farkli kural olurdu (Send'de zorunlu, swap'ta istege bagli).
//   2. Kapali varsayilanla komisyon HIC toplanmazdi — belgenin butun amaci op basina
//      komisyon tahsil etmek; isaretlenmeyen bir kutuya bagli komisyon olu koddur.
//
// Bedeli acikca kabul ediliyor: ATS zincirlerinde ATS'si olmayan kullanici once kurulumu
// tamamlamak zorunda. Send bu bedeli ZATEN odetiyor; swap/bridge'i ayri tutmak tutarsizlikti.
//
// `fromDapp: false` SABIT: bu bilesen yalnizca kullanicinin kendi swap ekranidir. Dapp'in
// tetikledigi islemler buradan GECMEZ (background.js'teki gate gerekcesi).
const payWithAts = computed(() =>
  pickFeeBranch({ fromDapp: false, atsEnabled: isAtsChain(network.currentNetwork.chainId) }) === 'ats')
const {
  atsFee, atsSymbol, ready: atsReady, decision: atsDecision,
  nextSteps: atsNextSteps, loading: atsLoading, error: atsError, errorCode: atsErrorCode,
  commissionHuman, totalAtsCost, maxAtsSellRaw, exceedsAtsCap, feeRefundable: atsFeeRefundable,
  prepaid: atsPrepaid,
  insufficient: atsFeeInsufficient, requiredAtsFor,
  load: loadAtsOpFee, runOnboarding: runAtsOnboardingOp, reset: resetAtsOpFee,
} = useAtsOpFee()

const atsConfig = computed(() => getAtsConfig(network.currentNetwork.chainId))
const atsDecimals = computed(() => atsConfig.value?.token?.decimals ?? 18)

const fmt = (n) => (n == null ? '—' : Number(n).toFixed(4).replace(/\.?0+$/, ''))
// Kart TEK SAYI gosterir: ag ucreti + op1 (bootstrap) ucreti + komisyon. Bilesenleri ayri
// ayri bicimleyen `atsFeeDisplay`/`commissionDisplay` kaldirildi — dokum ekrandan cikinca olu
// koda dondu. (`totalAtsCost` toplamini da komisyonu da useAtsOpFee icinde yapiyor.)
const atsTotalDisplay = computed(() => fmt(totalAtsCost.value))

// ATS ucretinin dolar karsiligi. Kimlik zincire gore DEGISMEZ: ucret her zaman
// BSC'deki gercek ATS'ten tahsil edilir (atsConfig.js'teki ATS_COINGECKO_ID).
// Fiyat ya da tutar bilinmiyorsa `null` -> satir HIC cizilmez; sifirli bir tutar metni bir
// ucret satirinda "bedava" demek olurdu (assetPrice.js'teki ayni kural).
const atsPrice = useUsdPrice({ apiBase: () => config.api })
const atsTotalUsdText = computed(() => money(tokenToUsd(totalAtsCost.value, atsPrice.price.value)))

// "Miktar cok yuksek" (satis tavani) uyari karti. Tutar bu kartta da bir
// CUMLENIN ICINDE geciyor (atsCapDesc), o yuzden dolar cumleye sokulmaz;
// altina kendi satiri olarak eklenir. Ham deger `maxAtsSellRaw` -- ekrandaki
// `atsCapDisplay` bicimlenmis METIN ve '—' de olabiliyor.
const atsCapUsdText = computed(() => {
    if (maxAtsSellRaw.value == null) return null
    const tutar = ethers.formatUnits(BigInt(maxAtsSellRaw.value), atsDecimals.value)
    return money(tokenToUsd(tutar, atsPrice.price.value))
})

// Girdi tokeni UCRETIN ODENDIGI ATS mi? §06.1 tavani YALNIZ o zaman anlamlidir — baska bir
// token satarken ATS bakiyesi yalnizca ucret+komisyon icin gerekir, swap miktarina girmez.
// YALNIZ BSC: orada paymaster'in pesin tahsilati ile router'in transferFrom'u AYNI bakiyeden
// cikar. Spoke zincirlerde ucret op'tan ONCE BSC'den tahsil edilir; satilan ATSOFT o bakiyeye
// hic dokunmaz. Spoke'ta ATSOFT'u BSC bakiyesinden kurulan tavanla olcmek calisan takasi
// kilitliyor, "yetersiz ATS" blogunda gereken tutara eklemek de kullaniciya yuzlerce kat
// fazla ATS aldiriyordu (Kopru'deki `bridgingAts` ile ayni kural).
const sellingAts = computed(() => {
  const chainId = network.currentNetwork?.chainId
  const inAddr = crypto.swap.inToken?.address
  const atsAddr = atsConfig.value?.token?.address
  return !isCrosschainCollection(chainId) && !!inAddr && !!atsAddr
    && inAddr.toLowerCase() === atsAddr.toLowerCase()
})

const inAmountRaw = computed(() => {
  try { return ethers.parseUnits(String(inTokenAmount.value || 0), atsDecimals.value).toString() }
  catch { return null }
})

// ATS bakiyesi bu takasin ucretini (transfer + op1 + komisyon) karsilamiyor. Karar
// composable'da, teklifin `atsBalance`i ile -- tavanin kuruldugu AYNI bakiye.
const atsInsufficient = computed(() => payWithAts.value && atsFeeInsufficient.value)

// TEK SEBEP, TEK KART: ucret tek basina bakiyeyi asinca tavan 0'a iner ve tavan karti
// "en fazla 0 ATS takas edilebilir / 0'a ayarla" derdi -- yetersiz bakiye bloguyla yan
// yana, birbirine aykiri iki oneri. Ucret karsilaniyorsa tavan eskisi gibi calisir.
const atsCapExceeded = computed(() =>
  payWithAts.value && sellingAts.value && exceedsAtsCap(inAmountRaw.value) && !atsInsufficient.value)

const atsCapDisplay = computed(() => {
  if (maxAtsSellRaw.value == null) return '—'
  return fmt(ethers.formatUnits(BigInt(maxAtsSellRaw.value), atsDecimals.value))
})

// Tavani tek dokunusla uygula: kullaniciya "97'ye dus" deyip hesaplamayi ona birakmak,
// yuvarlama yuzunden tekrar tekrar ayni karti gormesi demekti.
const applyAtsCap = () => {
  if (maxAtsSellRaw.value == null) return
  inTokenAmount.value = ethers.formatUnits(BigInt(maxAtsSellRaw.value), atsDecimals.value)
}

const refreshAtsOpFee = async () => {
  // Satis yolunda ATS ucreti YOK (sponsor oder, spec §6.3): ucret teklifi istenmez, ipucu yazilmaz.
  if (saleRoute.value) return
  // ILK ALIM KAPISI: kapi acik degilken ATS ucret teklifi de istenmez (arka plan kapisi zaten reddederdi).
  if (!stockGateOpen.value) return
  // Satin alma kipinde ATS ucret teklifi (ATS_SWAP_FEE_QUOTE) HIC istenmez: genel takas yok.
  if (saleOnlyMode.value) return
  if (!payWithAts.value) return
  if (!crypto.swap.inToken || !crypto.swap.outToken) return
  if (!inTokenAmount.value || Number(inTokenAmount.value) <= 0) return
  // LCX bu cifti reddetti: bugunku motorda ucret fiyatlamak yok (ekranda zaten red karti var, yanina ikinci bir ATS hata
  // karti cikmasin). Red kalkinca (yeni teklif ya da tutar degisimi) quoteError temizlenir ve teklif yeniden istenir.
  if (lcxRefusal.value && quoteError.value) return
  const { active_account, swap_slippage } = await chrome.storage.local.get(['active_account', 'swap_slippage'])
  const payload = {
    index: active_account.type === 'imported' ? active_account.address : active_account.derivationPath,
    chainId: network.currentNetwork.chainId,
    inTokenAddress: crypto.swap.inToken.address,
    outTokenAddress: crypto.swap.outToken.address,
    amount: String(inTokenAmount.value),
    slippage: swap_slippage || DEFAULT_SWAP_SLIPPAGE,
  }
  // LCX: ucret, gonderilecek op'un cagri listesiyle fiyatlanir; arka plan bunu mesajdaki teklifle kurar (swap() ile AYNI
  // kosul ve AYNI nesne). Yalniz motor 'lcx' iken: baska motorun teklifi LCX gibi gonderilmez.
  if (swapData.value?.routerType?.name === 'lcx' && swapData.value.lcxQuote) payload.lcxQuote = swapData.value.lcxQuote
  await loadAtsOpFee({ kind: 'swap', payload })
}

const startAtsOnboarding = async () => {
  const { active_account } = await chrome.storage.local.get('active_account')
  const ok = await runAtsOnboardingOp({
    chainId: network.currentNetwork.chainId,
    address: active_account.address,
    index: active_account.type === 'imported' ? active_account.address : active_account.derivationPath,
  })
  if (ok) await refreshAtsOpFee()
}

// --- TON gasless ucret onizlemesi (Task 8, spec 8) --------------------------
//
// `payWithAts` bu ekranda TON icin HIC true olmaz (isAtsChain TON chainId'sini
// taniMAZ) - TON'un kendi ucret kolu burada. ROUND 1 REVIEW: fiyat karti ve
// engel karti ARTIK AYRI bloklar (bulgu 1 + 4, template'teki notlara bakin).
// `tonFee` yalniz ONIZLER, imzalamaz/gondermez (bkz. useTonFee.js).
const tonFee = useTonFee()
const payWithTonFee = computed(() => isTonNetwork.value && tonFee.relayActive.value)

// ROUND 1 REVIEW BULGU 4: TON engel kartinin gorunurlugu ne cipilak
// `isTonNetwork`e (calisan bir self-pay'in yanina bile boyanirdi) ne de
// cipilak `payWithTonFee`ye (bir /status kesintisinde sessizce kaybolurdu -
// tam olarak bu ekranda yasanan hataydi) baglanir. ConfirmTransaction.vue'daki
// AYNI ifade, harfi harfine - kablolama testi bunu iki dosya arasinda
// kilitliyor.
const tonFeeDecisionActive = computed(() => isTonNetwork.value && (payWithTonFee.value || tonFee.statusUnreadable.value))

// TON'un karar/yukleme degiskenleri - ConfirmTransaction.vue'daki AYNI isimler
// ve AYNI formul (isTonNetwork'e gore dallanir, `payWithTonFee`ye DEGIL - bir
// /status kesintisinde `payWithTonFee` false olsa bile `tonFee.decision` yine
// de okunabilmeli). Yalniz asagidaki TON engel kartinda kullanilir; ATS-EVM
// karti kendi `atsDecision`/`atsLoading`/`atsNextSteps`'ini DOGRUDAN kullanir
// (yukarida, degismedi).
const feeDecision = computed(() => isTonNetwork.value ? tonFee.decision.value : atsDecision.value)
const feeLoading = computed(() => isTonNetwork.value ? (tonFee.loading.value || tonFee.onboarding.value) : atsLoading.value)

// TON relay kolunda ucret karari TAKAS BUTONUNU DA kilitler - EVM'deki `ats-not-ready`in
// karsiligi ve ConfirmTransaction.vue'daki `tonFeeBlocked` ile AYNI formul. Onceden
// yalniz KART ciziliyordu: buton acik kaliyor, gonderim sessizce self-pay'e dusuyor ve
// gasless soylenmisken kullanicinin KENDI TON'u yaniyordu (2026-09-01).
// 'internal' DISLANIR: o aile kartta da cizilmez (yukaridaki kartin AYNI kurali) ve
// gorunmeyen bir sebeple kilitlenen buton aciklamasi olmayan olu bir butondur.
const tonFeeBlocked = computed(() =>
  tonFeeDecisionActive.value && feeDecision.value != null && feeDecision.value.severity !== 'internal')
// TON'un kendi `nextSteps` sayisi YOK (onboarding'i dogrudan BSC'de calistirir,
// bir adim listesi onizlemez) - daha kapsamli aciklama guvenli varsayilan.
const feeOnboardingDescKey = computed(() => isTonNetwork.value
  ? 'send.confirmTransaction.atsOnboardingDesc'
  : (atsNextSteps.value.length > 1 ? 'send.confirmTransaction.atsOnboardingDesc' : 'send.confirmTransaction.atsBudgetLowDesc'))

// TON agindayken YALNIZ BOLGE DURUMUNU (relayActive/statusUnreadable) yukler/tazeler.
//
// `tonPublicKey` ve `actions` BILEREK GECILMEZ: useTonFee o ikisi olmadan /quote'a
// HIC gitmez, yani bu ekran TEKLIF ISTEMEZ. Sebep, unutulmus bir alan degil - TAKAS
// RELAY YOLUNU KULLANAMAZ (sunucunun eylem sozlesmesinde takas turu yok; yukarida,
// kaldirilan ucret kartinin yerindeki notta ayrintili). Buraya alan eklemek ekrana
// odenmesi mumkun olmayan bir ucret yazdirirdi.
//
// `active_account` HER cagrida DEPODAN TAZE okunur (getSwapData'daki AYNI desen) -
// `activeAccount.value` (setup aninda bir kez atanan yerel kopya) ensureTonAddress'in
// yazdigi tonAddress/tonAddressTestnet onbellegini HIC GORMEZ; bu ekran uzun omurlu
// oldugu icin (ag degistirmede unmount OLMAZ) bayat kopyayla her seferinde TAM
// turetme (PBKDF2+SLIP10) calisirdi.
// Takasin ROLE EYLEMI - arka plandan gelir (bkz. TON_SWAP_FEE_ACTION).
// Bilesen bunu KENDI kuramaz: eylem SDK'nin kurdugu gercek mesajdan cikiyor ve o
// mesaj router sozlesmesini, zincirden okunan jetton cuzdanini ve kasadan cikan
// anahtari gerektiriyor.
//
// NULL = ROLE YOK. Kart `atsMaxFee`e bagli ve eylem olmadan teklife hic
// gidilmiyor, yani null kalmak karti KENDILIGINDEN gizler - ayrica bir kapi
// gerekmiyor. Gonderim de ayni degiskene bakar, boylece "ekranda gordugu" ile
// "gonderilen" ayrisamaz.
const tonSwapRelayAction = ref(null)

// "ROLE GERCEKTEN ODEYECEK" - ConfirmTransaction.vue'daki AYNI AD ve AYNI FORMUL.
// Iki ekranin ayni soruyu ayni cumleyle sormasi bu depoda BILEREK yapilan bir sey
// (tonFeeDecisionActive ve tonFeeBlocked ile ayni desen, kablolama testiyle kilitli):
// ayrisirlarsa biri ucret kartini cizerken digeri gonderimi self-pay'e dusurur.
// `payWithTonFee` tek basina YETMEZ - o yalniz "bolge acik mi" der; fiyat cozulmemisse
// (teklif dusmus) ortada kullanicinin gordugu bir tutar ve imzalanacak bir ust sinir yok.
const sendWithTonRelay = computed(() => payWithTonFee.value && tonFee.atsMaxFee.value != null)

// TAKASA OZGU UCUNCU TERIM. Send ekraninda bir "takas eylemi" kavrami yok; burada
// eylem kurulamadiysa (liste disi router, cozulemeyen SDK govdesi) gonderim self-pay'e
// duser ve gazi KULLANICI oder. O yuzden "gazi roleci odiyor" sorusunun cevabi bu
// ekranda sendWithTonRelay'den bir adim DAHA SIKIDIR. Gaz yeterlilik hesabi, gaz karti
// ve gonderimdeki role kapisi AYNI bu ifadeyi okur - onizleme ile gonderim ayrisamasin.
//
// Ucret PAYI (swapReserve) bilerek daha gevsek bir kapida (payWithTonFee) kaliyor:
// orada bir dongu var (pay -> miktar -> teklif -> fiyat) ve fiyati sart kosmak dongüyü
// hic kapatmaz. Yeterlilik kontrolunde boyle bir dongu YOK - gaz maliyeti ve bakiye
// teklifi belirlemiyor - bu yuzden burada siki ifade kullanilabilir ve kullanilmali.
const swapRelayPaysGas = computed(() => sendWithTonRelay.value && tonSwapRelayAction.value != null)

// --- TON kolunun gaz yeterliligi: OLCU HAM, KARAR COMPUTED ------------------------
//
// DESEN ConfirmTransaction.vue'dan ALINDI (`tonBalanceOkunan`/`tonInsufficient`) ve
// AYNI kok sebeple: role kolunun cozulmesi bakiye okumasiyla AYNI ANDA olmuyor.
//
// 2026-09-15 GERILEMESI (bu blogun var olma sebebi): karar teklif turunun ortasinda
// duz bir `insufficientGas` ref'ine YAZILIYORDU. Iki yonu de kiriliyordu:
//   A1 - Mount'tan sonraki ILK teklifte `swapRelayPaysGas` kesinlikle false'tur
//        (mount'taki refreshTonFee ortada teklif yokken kosar ve eylemi null birakir).
//        Gaz payi ekleniyor, `insufficientGas` true YAZILIYORDU. 1-2 sn sonra role
//        cozulunce kart reaktif olarak kayboluyor ama YAZILMIS deger true'da kaliyor:
//        kullanici, ekranda hicbir aciklama yokken kilitli bir dugmeyle kaliyordu.
//   A2 - Ters yon daha kotuydu: onceki turdan kalan bayat bir eylemle gerekenTon 0
//        cikiyor, `insufficientGas` false YAZILIYOR, sonra refreshTonFee dusup
//        gonderimi self-pay'e cekiyordu. Dugme YESIL, TON'u olmayan kullanici basiyor,
//        islem gazsizliktan duser. (Degisiklikten ONCE bu durum kilitliydi.)
//
// COZUM: yazilan sey yalnizca OLCUM (teklifin gaz girdileri + okunan bakiye); karar
// bunlardan ve `swapRelayPaysGas`tan TUREYEN bir computed. Role sonradan cozulse de
// cokse de kart ile dugme AYNI ANDA ve AYNI cevapla doner. Kural saf katmanda
// (utils/ton/tonSwapGasNeed.js) ve davranisi orada olculuyor.
//
// `null` = HENUZ OLCULMEDI, "0" DEGIL - sifir bakiye gercek bir cevaptir.
const tonGasOlculeri = ref(null)      // { isNativeIn, amount, gasCost } | null
const tonBalanceOkunan = ref(null)    // insan birimi TON | null
const tonBalanceOkunamadi = ref(false) // okuma DUSTU (RPC/kasa) -> fail-closed

const tonGasNeed = computed(() => (tonGasOlculeri.value === null ? null : tonSwapGasNeed({
    ...tonGasOlculeri.value,
    relayPaysGas: swapRelayPaysGas.value,
})))

const tonInsufficientGas = computed(() => {
    // OLCUM YOKKEN "yetersiz" DENMEZ: teklif henuz gelmemisken kirmizi kart yanip
    // sonerdi. Dugme o arada zaten `swapLoading`/`hasQuote` ile kapali.
    if (!isTonNetwork.value || tonGasOlculeri.value === null) return false
    return tonSwapGasBlocked({
        need: tonGasNeed.value,
        balance: tonBalanceOkunan.value,
        unreadable: tonBalanceOkunamadi.value,
    })
})

// NATIVE GAZ YETERSIZLIGININ TEK OKUMA NOKTASI - ConfirmTransaction.vue'daki
// `nativeBalanceShort` ile AYNI is. Sablondaki kirmizi kart ve `swapBlockReason`
// IKISI DE bunu okur; ayri kaynaklara baglanirlarsa kart cizilmezken dugme kilitli
// kalan (ya da tersi) bir durum dogar - 2026-09-15'te aynen bu yasandi.
const insufficientGas = computed(() => (isTonNetwork.value
    ? tonInsufficientGas.value
    : evmInsufficientGas.value))

// --- "Daha ne kadar ATS gerekli" bolumu (ConfirmTransaction.vue'nun AYNISI) --------
//
// ONCEKI DAVRANIS (kullanicinin bildirdigi kusur): ATS yetmeyince takas ekraninda
// YALNIZ "BSC aginda {symbol} gerekli" yazan TEK SATIR kuru bir metin vardi
// (feeDecision.i18nKey = atsSrcBalanceMissing; o anahtarin i18nDescKey'i bile yok).
// KAC ATS eksik oldugu hicbir yerde yazmiyordu - kullanici tahminen yukleyip ayni
// satirla geri donuyordu. Send ekrani ayni soruyu 2026-09-01'den beri sayiyla
// cevapliyor; iki ekranin ayni durumda farkli dil konusmasi icin bir sebep yok.
//
// KOPYA DEGIL AYNI KAYNAK: bolumun metni ve duzeni AtsShortfallNote.vue'da, hesabi
// utils/atsShortfall.js'te. Buraya yalnizca TELLER geliyor ve adlari Send ekraniyla
// BIREBIR ayni tutuluyor ki iki ekran metin duzeyinde karsilastirilabilsin.
const atsFuel = useAtsFuel()

// Logo zincire bagli DEGIL: ATS her zincirde ayni varlik, tahsilat her zaman BSC'de.
// TON'da `atsConfig` NULL doner (ATS_CHAINS yalniz EVM tutar) - paylasilan sabite
// dusulmezse TON kolundaki bolum logosuz kalirdi.
const atsLogoURI = computed(() => atsConfig.value?.token?.logoURI || ATS_LOGO_URI)

// GEREKEN TOPLAM. Iki kolun kaynagi FARKLI ve olmak zorunda:
//   TON -> /status budget'in minChargeAts'i. Bakiye yetmeyince TON teklifi HIC
//          donmez, `atsMaxFee` yoktur ve geriye tek sayi kaynagi budur. Bu dal Send
//          ekraniyla BIREBIR ayni (atsRequiredFromBudget). budget.commissionAts
//          EKLENMEZ -- gerekcesi atsShortfall.js'te yazili.
//   EVM -> takasin KENDI ucreti: `totalAtsCost` (ag ucreti + op1 (bootstrap) ucreti +
//          komisyon). Satilan ATS BURAYA EKLENMEZ (Send'deki `requiredAts`tan farki).
//          Ucret bakiyeye yetiyorsa satilan miktari tavan karti (atsCapExceeded)
//          anlatir. Ucret TEK BASINA bakiyeyi asiyorsa tavan karti SUSAR, yetersiz
//          ATS blogu kazanir ve satilan miktari yalniz o sayar (atsRequiredTotal) --
//          ama o blok buy-ats'ta gizli: bu yolda satilan miktar ekranda HIC gorunmez,
//          gosterilen eksigi yukleyen kullanici tavan kartini ikinci adimda gorur.
//          Dugme bu arada hep kilitli; yanlis bir sey gonderilmez.
const atsRequiredForShortfall = computed(() => isTonNetwork.value
  ? atsRequiredFromBudget(tonFee.budget.value)
  : totalAtsCost.value)

// Bakiye ZINCIRDEN okunur (ATS_FUEL_BALANCE, her zaman BSC). /status'un
// `budget.srcBalance`i BU is icin KULLANILAMAZ: chainId=56 sorgusunda sabit "0"
// donuyor ve ondan hesaplanan "eksik" kullaniciya gerekenin TAMAMINI yukletirdi.
const atsShortfall = computed(() => atsShortfallAmount({
  required: atsRequiredForShortfall.value,
  balance: atsFuel.balance.value,
}))
// BICIMLEYICI DE ORTAK - yerel `fmt` DEGIL (2026-09-15). Ayni bolume giden sayilar
// iki ekranda iki farkli kuralla yaziliyordu: `fmt` toFixed(4) uyguluyor, yani eksik
// 0.00004 ATS takasta "0" gorunuyordu ("0 ATS eksik" diyen bir kartin yaninda kilitli
// bir dugme), 8.583333 ise "8.5833"e kirpiliyordu - gosterilen kadar yukleyen
// kullanici YINE bloklu kalirdi. Kural tek kaynakta: utils/atsAmountFormat.js.
// Ekranin DIGER sayilari (`atsTotalDisplay`, `maxAtsSellDisplay`) `fmt`te KALIR:
// onlar bu ortak bolumun degil, takas ekraninin kendi kartlarinin sayilari.
const atsShortfallDisplay = computed(() => formatAtsAmount(atsShortfall.value))
const atsBalanceDisplay = computed(() => formatAtsAmount(atsFuel.balance.value))
const atsRequiredTotalDisplay = computed(() => formatAtsAmount(atsRequiredForShortfall.value))
// Fiyat ya da tutar bilinmiyorsa null -> satir HIC cizilmez (ekranin geri kalaniyla
// ayni kural; sifirli bir dolar metni "bedava" demek olurdu).
const atsShortfallUsdText = computed(() => money(tokenToUsd(atsShortfall.value, atsPrice.price.value)))

// --- Yetersiz ATS blogu (Send/Dapp ile AYNI cumleler) --------------------------------
//
// Yukaridaki eksik-ATS bolumu YALNIZ sunucu "ATS al" derken cizilir ve bakiyeyi zincirden
// okur. Bu blok istemcinin KENDI hesabidir (`atsInsufficient`): teklifin bakiyesi bu
// takasin ucretine yetmiyor. Sayilar yalniz tekliften gelir ki blok butonla celismesin.
//
// GEREKEN TOPLAM satilan ATS'yi de icerir (Send kurali, ConfirmTransaction requiredAts):
// gosterilen kadar yukleyen kullanici GERCEKTEN acilmali. Tavan karti bu durumda
// susuyor (atsCapExceeded), yani satilan miktari hesaba katan tek yer burasi. Blok
// buy-ats'ta gizli (eksik-ATS bolumu ya da engel satiri anlatir); o yolda satilan
// miktar hic sayilmaz -- bkz. atsRequiredForShortfall.
const atsRequiredTotal = computed(() => requiredAtsFor(sellingAts.value ? inTokenAmount.value : 0))
const atsRequiredDisplay = computed(() => formatAtsAmount(atsRequiredTotal.value))
// Tutar cumlenin ICINDE (atsInsufficientDesc); dolar altinda kendi satirinda. Fiyat ya da
// tutar yoksa null -> satir HIC cizilmez.
const atsRequiredUsdText = computed(() => money(tokenToUsd(atsRequiredTotal.value, atsPrice.price.value)))

// TON ucret kartinin dolar karsiligi. ConfirmTransaction.vue'daki AYNI kart bunu
// gosteriyordu, bu ekran GOSTERMIYORDU: ayni ucret iki ekranda iki farkli
// ayrintida okunuyordu. `atsPrice` zaten bu ekranda yuklu (EVM karti kullaniyor),
// eklenen tek sey ayni tabloya ikinci bir soru.
// Fiyat gelmemisse `null` doner ve kart satiri HIC cizmez -- sifirli bir dolar
// metni bir ucret kartinda "bedava" demek olurdu.
const tonAtsFeeUsdText = computed(() => money(tokenToUsd(tonFee.atsMaxFee.value, atsPrice.price.value)))

// GORUNURLUK KAPISI - Send ekranindaki dort kosulun aynisi: (a) yalniz ATS ya da TON
// kolunda, (b) yukleme bitmisken, (c) YALNIZ sunucu "ATS satin al" derken, (d) ve
// GERCEK bir sayi hesaplanabilmisken. Sayi yoksa kuru uyari YERINDE KALIR: sayisiz
// bir "eksik bakiye" karti eskisinden daha iyi degil.
const showAtsShortfall = computed(() =>
  (payWithAts.value || tonFeeDecisionActive.value) &&
  !feeLoading.value &&
  feeDecision.value?.action === 'buy-ats' &&
  atsShortfall.value != null)

// GIZLI MOD kirmizi baglanti uyarisi (ATS ucret kartinin ardindan): yalniz gizli modda ve yalniz EVM ATS ucret karti cizilirken (satis rotasinda
// kart yok, ayri gri not var) ATS yetersiz / ATS Al durumunda. Kosulun tek kopyasi: utils/privacy/privateAtsLinkWarning.js.
const privateAtsLinkWarn = computed(() => privateAtsLinkWarningVisible({
  privacyActive: privacy.active,
  payWithAts: payWithAts.value && !saleRoute.value,
  shortfall: showAtsShortfall.value,
  insufficient: atsInsufficient.value,
  buyAts: atsDecision.value?.action === 'buy-ats',
}))

// YERLESIM KAPISI. Bolum varsayilan olarak UCRET KARTININ ICINDE durur; hicbir ucret
// karti cizilmiyorsa kendi kabugunu takar. Kosul iki kartin v-if'inin TAM DEGILIDIR:
// ATS karti `payWithAts` ile, TON karti `isTonNetwork && payWithTonFee && atsMaxFee
// != null` ile (yani `sendWithTonRelay` ile) cizilir. Ayrisirsa bolum ya iki kez
// cizilir ya hic cizilmez. TON kolunda standalone bir YEDEK DEGIL, NORMAL yoldur:
// bakiye yetmeyince teklif donmez, ucret karti cizilmez ve sayinin en cok gerektigi
// anda kullanici kartsiz kalirdi.
const shortfallStandalone = computed(() => !payWithAts.value && !sendWithTonRelay.value)

/**
 * Eksik-ATS bolumunun BAKIYE yarisini tazeler.
 *
 * MOUNT'A BAGLI OLAMAZ (2026-09-15 bulgusu): ChangeNetwork BU EKRANIN ICINDE duruyor
 * ve ekran ag degisiminde unmount OLMUYOR. Yalnizca onMounted'ta cagrildiginda, o an
 * kapi kapaliysa (or. Solana/Avalanche'da acilip TON'a gecen kullanici) `balance`
 * null kaliyor, `atsShortfall` null doniyor ve `showAtsShortfall` HIC true olmuyordu -
 * yani eksik-ATS bolumunun tamami O YOLDA olu koddu, kullanici yine tek satirlik
 * "BSC aginda ATS gerekli" metnini goruyordu. Bu yuzden ag izleyicisinden de cagrilir.
 *
 * HESAP DEPODAN TAZE OKUNUR, `activeAccount.value`dan DEGIL: setup aninda alinan
 * kopya, ekran acikken depoya yazilan bir hesap degisimini gormez ve bakiye ONCEKI
 * hesabin sayisi olarak ekranda kalirdi - yani YANLIS bir "eksik ATS" cizilirdi.
 * (Olcum: bu ekranda hesap degistiren bir bilesen YOK - hesap secici Header.vue'da ve
 * Swap ekraninda cizilmiyor. Yani bu bugun ulasilamayan bir yol; taze okuma yine de
 * tercih edildi cunku bedeli SIFIR ve digeri sessizce yanlis sayi gosteren bir sinif.)
 *
 * BAKIYE HER ZAMAN BSC'DEN okunur; `chainId` yalnizca hangi zincirin ucret ipucunun
 * gecerli oldugunu secer. Bu yuzden bakiye ZATEN eldeyse `setChain` yeter - her ag
 * anahtarlamasinda bir balanceOf atmak gereksiz bir tur olurdu (useAtsFuel'in kendi
 * notu da bunu soyluyor).
 */
const yenileAtsYakiti = async () => {
    if (!isTonNetwork.value && !isAtsChain(network.currentNetwork.chainId)) return
    if (atsFuel.balance.value != null) {
        await atsFuel.setChain(network.currentNetwork.chainId)
        return
    }
    const { active_account } = await chrome.storage.local.get('active_account')
    if (!active_account?.address) return
    await atsFuel.load(active_account.address, network.currentNetwork.chainId)
}

const refreshTonFee = async () => {
  // TUR BASINDA EYLEM SIFIRLANIR. Eylem TEK BIR TEKLIFI anlatir (router, yuk,
  // forward payi hepsi ondan turuyor); yeni bir tur basladiginda eskisi artik
  // GONDERILECEK seyi tarif etmiyor. Eskiden yalniz basarisiz DALLARDA
  // sifirlaniyordu ve iki delik birakiyordu:
  //   - `!isTonNetwork` dali hic sifirlamiyor: TON'dan cikip geri donunce eski
  //     eylem hala orada duruyordu.
  //   - Bir tur boyunca (await'ler surerken) bayat eylem `swapRelayPaysGas`i true
  //     tutuyor, gaz hesabi "role odiyor" diye 0 cikariyordu (A2'nin yarisi).
  // Bedeli kabul: tur suresince `swapRelayPaysGas` false olur, yani gonderim o
  // pencerede self-pay'e duser. Bu GUVENLI taraftir - bilmedigimiz bir eylemi
  // roleye yollamaktansa kullanicinin kendi gazini odemesi yeglenir.
  tonSwapRelayAction.value = null
  if (!isTonNetwork.value) { tonFee.stop(); return }
  try {
    const { active_account } = await chrome.storage.local.get('active_account')
    if (!active_account) return
    const tonWallet = await ensureTonAddress(active_account, {
      testnet: Boolean(network.currentNetwork?.testnet),
    })

    const q = swapData.value?.tonQuote
    const inDecimals = crypto.swap.inToken?.decimals
    const outDecimals = crypto.swap.outToken?.decimals
    // TEKLIF ya da ONDALIK YOKSA eylem KURULAMAZ. Yine de bolge durumu okunur:
    // bir /status kesintisi bu ekranda kullaniciya SOYLENMELI ve engel karti
    // ucret kartindan BAGIMSIZ (tonFeeDecisionActive).
    if (!q || !Number.isInteger(inDecimals) || !Number.isInteger(outDecimals)) {
      tonSwapRelayAction.value = null
      await tonFee.load({ sender: active_account.address, tonWallet })
      return
    }

    const resp = await chrome.runtime.sendMessage({
      type: 'TON_SWAP_FEE_ACTION',
      message: {
        chainId: network.currentNetwork.chainId,
        amount: inTokenAmount.value,
        inTokenAddress: crypto.swap.inToken?.address,
        outTokenAddress: crypto.swap.outToken?.address,
        inDecimals, outDecimals,
        tonQuote: q,
        apiBase: config.api,
      },
    })

    // EYLEM URETILEMEDIYSE ROLE TEKLIFI ISTENMEZ. Ham kod kullaniciya
    // GOSTERILMEZ - sebep teshis icin konsola gider; ekranda olan sey yalnizca
    // ucret kartinin cizilmemesi ve takasin self-pay'e dusmesi.
    if (!resp?.success || !resp.action) {
      tonSwapRelayAction.value = null
      if (resp?.error) console.warn('TON takas role eylemi kurulamadi:', resp.error)
      await tonFee.load({ sender: active_account.address, tonWallet })
      return
    }

    // ROUTER BEYAZ LISTE KAPISI - ISTEMCI YARISI.
    //
    // Sunucu zaten zorluyor (`ton-payload-not-allowed`) ve o red /quote'un
    // BASINDA, ucret hesaplanmadan duser - yani "ucreti gosterip sonra reddetme"
    // riski yok. Bu kontrolun isi daha erken bir soru: listede olmayan bir
    // router'da role teklifine HIC gitmemek, bosuna bir tur atmamak.
    //
    // LISTE OKUNAMAZSA (null) KAPALI TARAFA DUSULUR: okunamayan bir beyaz liste
    // "her sey serbest" degildir (bkz. tonRouters.js).
    const liste = await tonRouterListesi()
    const hedef = rawAdres(Address, resp.action.to)
    if (!liste || !hedef || !liste.routers.has(hedef)) {
      tonSwapRelayAction.value = null
      await tonFee.load({ sender: active_account.address, tonWallet })
      return
    }

    tonSwapRelayAction.value = resp.action
    // ONIZLEMENIN NIYETI = GONDERIMIN NIYETI: ayni eylem nesnesi asagida
    // gonderime de gidiyor. Iki yerde ayri kurulsalardi teklif BASKA bir govde
    // icin fiyatlanir ve dogrulama (V5) fiyati GORULMUS bir takasta duserdi.
    await tonFee.load({
      sender: active_account.address,
      tonWallet,
      tonPublicKey: resp.tonPublicKey,
      actions: [resp.action],
    })
  } catch (e) {
    tonSwapRelayAction.value = null
    console.error('TON ucret onizlemesi basarisiz:', e.message)
  }
}

// ATS onboarding HER ZAMAN BSC'de (tonFee.runOnboarding ATS_SRC_CHAIN_ID
// kullanir, TON'un kendi chainId'si DEGIL) - startAtsOnboarding'in TON karsiligi.
const startTonOnboarding = async () => {
  const { active_account } = await chrome.storage.local.get('active_account')
  await tonFee.runOnboarding({
    address: active_account.address,
    index: active_account.type === 'imported' ? active_account.address : active_account.derivationPath,
  })
}

// Ag degisince kol da degisir. ATS koluna GIRERKEN Pimlico secimi temizlenir (ikisi de ayni
// op'u sponsorlamaya calisir); ATS kolundan CIKARKEN eski teklif ekranda ASILI KALMAMALI —
// baska bir agda odenmeyecek bir ATS ucreti gostermek kullaniciyi yaniltir.
watch(payWithAts, async (on) => {
  if (!on) return resetAtsOpFee()
  gasToken.value = null
  await refreshAtsOpFee()
}, { immediate: true })

// Yetersiz bakiye ELLE atanmaz, miktar ve bakiyeden türetilir. Elle atandığında
// token değiştirildikten sonra karar "yeterli"de takılı kalıyordu (bkz.
// utils/swapValidation.js). Bakiye yüklenirken kırmızı uyarı gösterilmez;
// gönderimi isValid() ayrıca engeller.
// UCRET PAYI. Yalniz native verilirken ve ucret gercekten native'den
// odenirken ayrilir (needsNativeReserve); ATS ya da gas-tokeni kolunda pay
// ayirmak, hedef kitlesi zaten native'i OLMAYAN kullaniciyi engellerdi.
const swapReserve = async () => {
    const isNativeIn = isNativeAsset(crypto.swap.inToken?.address)
    // `payWithTonFee` -- `sendWithTonRelay` benzeri "fiyat cozuldu" kosulu DEGIL.
    // Sebep bir dongu: pay miktari, miktar teklifi, teklif de fiyati belirliyor.
    // Fiyati sart kosmak dongüyü hic kapatmaz ve pay kalici olarak asili kalirdi.
    if (!needsNativeReserve({
        isNativeIn,
        gasToken: gasToken.value,
        payWithAts: payWithAts.value,
        payWithTonRelay: payWithTonFee.value,
    })) return 0

    // Canli teklif varsa ONUN tahmini kullanilir: takasin gaz maliyeti duz
    // transferin kat kat ustunde ve rotaya gore degisiyor, sabit bir sayi
    // buradaki her zinciri birden yanlis tahmin ederdi.
    const quoted = reserveFromQuote(swapData.value?.estimatedGasFee?.totalCost)
    if (quoted > 0) return quoted

    // Teklif HENUZ YOK - MAX'a ilk basista olan budur. Ihtiyatli sabite dusulur.
    if (isTonNetwork.value) return TON_SWAP_GAS_RESERVE

    try {
        const provider = new ethers.JsonRpcProvider(network.rpc)
        const feeData = await provider.getFeeData()
        const gasPrice = feeData.maxFeePerGas || feeData.gasPrice
        if (!gasPrice) throw new Error('gas fiyati okunamadi')
        return Number(ethers.formatEther(BigInt(SWAP_GAS_FALLBACK) * BigInt(gasPrice)))
    } catch (e) {
        // Gaz fiyati okunamadi: oransal paya dusulur. Pay AYIRMAMAK, duzeltilen
        // cikmaza geri donmek olurdu.
        console.warn('Takas gaz payi tahmin edilemedi:', e.message)
        return Number(inBalance.value) * 0.01
    }
}

/**
 * Girdi tokeninin ondalik sayisi.
 *
 * `?? 18` YETMIYOR: native TON 9 ondalikli ve Takas'a Token ekranindan gelen
 * kayitta `decimals` alani HIC olmayabiliyor (Token.vue selectSwap token-liste
 * kaydini oldugu gibi yaziyor). O zaman 18 varsayiliyordu ve yuzde ciplerinin
 * urettigi sayi 18 ondaliga kadar KIRPILMADAN kutuya giriyordu -- olculen ornek:
 * bakiye 0.75 TON'da MAX "0.15000000000000002" yaziyordu. Bu dize TON'un 9
 * ondaligiyla ayrıstirilamaz, yani o miktarla takas HIC tamamlanamazdi.
 *
 * Kayitta deger varsa O kullanilir; yoksa native icin zincirin kanonik native
 * kaydindan turetilir (buildNativeToken: TON -> 9, EVM -> 18).
 */
const girdiOndaligi = () => {
    const kayitli = Number(crypto.swap.inToken?.decimals)
    if (Number.isInteger(kayitli) && kayitli >= 0) return kayitli

    if (isNativeAsset(crypto.swap.inToken?.address)) {
        const native = buildNativeToken(network.currentNetwork?.chainId)
        const d = Number(native?.decimals)
        if (Number.isInteger(d) && d >= 0) return d
    }
    return 18
}

// Ciplerin KULLANDIGI ucret payi. Cipler sessizce '0' uretebiliyor (pay
// bakiyenin tamamini yiyorsa) ve kullanici bunu "buton calismiyor" olarak
// goruyordu - ekranda hicbir aciklama yoktu. Deger burada saklanip uyariya
// veriliyor, boylece rakam uydurulmuyor: gosterilen pay, HESAPTA kullanilan pay.
const sonUcretPayi = ref(0)

const setPercent = async (percent) => {
    const decimals = girdiOndaligi()
    const reserve = await swapReserve()
    sonUcretPayi.value = reserve

    // clampToDecimals bu ekranin parseUnits oncesi SON kapisi (ustel gosterim +
    // fazla ondalik). Yuzde sonucu da ondan geciyor ki ikinci bir bicimlendirme
    // yolu dogmasin.
    inTokenAmount.value = clampToDecimals(
        percentAmount({ balance: inBalance.value, reserve, percent, decimals }),
        decimals,
    )
}

// Bakiye VAR ama ucret payindan sonra harcanacak bir sey KALMIYOR. Yalniz cipe
// basildiktan sonra dogru olabilir (`sonUcretPayi` o an yaziliyor), yani uyari
// tam da "bastim, bir sey olmadi" aninda cikar.
const feeReserveEatsBalance = computed(() =>
    Number(sonUcretPayi.value) > 0
    && Number(inBalance.value) > 0
    && spendableBalance(inBalance.value, sonUcretPayi.value) === 0
)

const insufficientBalance = computed(() =>
    !balanceLoading.value && isInsufficientBalance(inTokenAmount.value, inBalance.value)
)

/**
 * EKRANDA GORUNEN bakiyeyi okur - zincire gore DALLANIR.
 *
 * Bu dallanma OLMADAN, TON'da bakiye "0.0000" gorunuyordu: useTokenBalance
 * bastan sona ethers'tir ve `network.rpc` TON'da null'dur; ethers v6
 * JsonRpcProvider(null) SESSIZCE localhost:8545'e duser, baglanti reddedilir,
 * okuma hata verir ve catch bakiyeyi 0 yazar. Kullanicinin parasi yerinde
 * dururken ekran "paran yok" diyordu.
 *
 * AYNI kusur gaz kontrolunde bir kez zaten duzeltilmisti (asagidaki TON dali,
 * `estimatedGasFee` blogu) ama GORUNEN bakiye o zaman atlanmisti. Bu yuzden
 * okuma tek bir yere toplandi: in ve out bakiyeleri BURADAN gecer, yani
 * birinin duzelip digerinin geride kalmasi mumkun degil.
 *
 * Takas yalnizca TON ve EVM'de acik (chainKind.js, FLOW.SWAP), o yuzden iki dal
 * yeterli - Solana bu ekrana hic giremez.
 */
const okuBakiye = async (tokenAddress, token) => {
    if (!isTonNetwork.value) {
        // `network.rpc` AKTIF agin ucu; chainId de oradan alinir ki ikisi tutsun.
        return await useTokenBalance(activeAccount.value?.address, tokenAddress, network.rpc, network.currentNetwork?.chainId)
    }

    // `active_account` DEPODAN TAZE okunur: `activeAccount.value` setup aninda
    // alinmis bir kopya ve ensureTonAddress'in yazdigi adres onbellegini gormez
    // (ayrintili gerekce refreshTonFee'nin ustundeki notta).
    const { active_account } = await chrome.storage.local.get('active_account')
    if (!active_account) throw new Error('ACTIVE_ACCOUNT_UNAVAILABLE')

    const tonAddress = await ensureTonAddress(active_account, {
        testnet: Boolean(network.currentNetwork?.testnet),
    })
    const client = getTonClient(config.api)

    if (isNativeAsset(tokenAddress)) return await getTonBalance(client, tonAddress)

    // ONDALIK ZORUNLU ve VARSAYILANI YOK: jettonlar 9 ondalik degildir
    // (USDT-TON 6). Varsayilan koymak bakiyeyi 1000 kat yanlis gosterirdi ve
    // kullanici MAX'a basip o carpanla takas ettigi icin bu DOGRUDAN para
    // kaybi olurdu. Bilinmeyen ondalik, sessiz bir sayidan iyidir.
    const decimals = token?.decimals
    if (!Number.isFinite(Number(decimals))) throw new Error('JETTON_DECIMALS_MISSING')

    const walletAddress = await getJettonWalletAddress({
        client,
        owner: tonAddress,
        master: tokenAddress,
        chainId: network.currentNetwork.chainId,
        storage: chrome.storage.local,
    })
    return await getJettonBalance({ client, walletAddress, decimals })
}

// Art arda token değiştirmede geç dönen eski isteğin yeni bakiyeyi ezmemesi için.
let balanceRequestId = 0

const loadInBalance = async (tokenAddress) => {
    const requestId = ++balanceRequestId
    balanceLoading.value = true
    try {
        const balance = await okuBakiye(tokenAddress, crypto.swap.inToken)
        if (requestId !== balanceRequestId) return // daha yeni bir istek var, bunu yok say
        inBalance.value = balance
    } catch (error) {
        console.error('inBalance okunamadi:', error.message)
        if (requestId === balanceRequestId) inBalance.value = 0
    } finally {
        if (requestId === balanceRequestId) balanceLoading.value = false
    }
}

// ALINAN taraf. Tek okuma yolu: onMounted tohumu da outToken izleyicisi de bunu cagirir.
// onMounted de cagirir cunku openAtsPurchase ("ATS Al") outToken'i ekran KURULMADAN once yazar ve
// izleyici kuruldugu andaki degeri ATESLEMEZ; tohum olmazsa alinan taraf "Balance: 0"da kalirdi.
// `{ immediate: true }` COZUM DEGIL: setup aninda `activeAccount` henuz null; okuma
// `useTokenBalance(undefined, ...)` ile duser ve outToken bir daha degismeyecegi icin tazelenmez.
const loadOutBalance = async() => {
    try {
        if(!crypto.swap.outToken) return
        let out_token_address
        if(crypto.swap.outToken.address) out_token_address = crypto.swap.outToken.address
        else {
            out_token_address = contract_addresses[crypto.swap.outToken.uuid]?.[network.currentNetwork.chainId]
            if (!out_token_address && contract_addresses[crypto.swap.outToken.uuid]) out_token_address = '0x0'
        }
        outBalance.value = await okuBakiye(out_token_address, crypto.swap.outToken)
    } catch (error) {
        // Okunamayan bakiye ESKI degeri birakmaz: kullanici token degistirdikten
        // sonra ekranda ONCEKI tokenin bakiyesi kalirdi.
        outBalance.value = 0
        console.error('outBalance okunamadi:', error.message)
    }
}

let swapInterval
let onVisible = null
// R18: miktar watcher'i her tus vurusunda calisiyordu, tek teklif onlarca RPC
// cagrisi yapabiliyor. Dort agda TEK RPC uc noktasi var ve failover yok; 429
// findBestDexRoute'un aday-basina catch'ine dusup adayi sessizce null yapiyor,
// yani hiz siniri "likidite yok" ile ayirt edilemez hale geliyordu. Debounce
// yalniz yazma durunca bir sorgu gitmesini saglar, 10sn periyodik yenilemeye
// dokunmaz.
let quoteDebounceTimer = null

const txStore = useTransactionStore()

let quoteFetchId = 0
const getSwapData = async () => {
    // Bu sorgunun sira numarasi -- Bridge.vue'daki getBridgeData ile AYNI desen.
    // Panel gizliyken duran interval yeniden gorunur olunca hem kendi bir
    // sonraki turunu hem de onVisible'in tek seferlik tazelemesini calistirabilir;
    // sira numarasi olmadan YAVAS cevap veren eski sorgu, ekranda zaten
    // gosterilen daha YENI bir teklifin uzerine yazardi.
    const currentFetchId = ++quoteFetchId
    const isStale = () => currentFetchId !== quoteFetchId

    try {
        // ILK ALIM KAPISI (aynasi): kapi acik degilse (kontrol suruyor / engelli / hata) teklif ISTENMEZ.
        // Yetkili kapi arka plandadir; burasi yalniz bos yere RPC / LI.FI / ATS istegi atmayi onler. Hisse olmayan cikti
        // her zaman 'idle' (acik). Kapi acilinca asagidaki izleyici (watch stockGateOpen) teklifi bir kez ister.
        if (!stockGateOpen.value) {
            swapData.value = null
            quoteError.value = null
            lcxRefusal.value = null
            saleError.value = null
            swapLoading.value = false
            return
        }
        // Gizli Hesap ATS alamaz: sunucuya (alici adresi) HICBIR istek gitmez.
        if (saleBlockedPrivate.value) {
            quoteError.value = null
            lcxRefusal.value = null
            saleError.value = null
            return swapData.value = null
        }
        // Satin alma kipinde satis cifti DISINDA hicbir teklif istenmez (SWAP_QUOTE gizli modda kapida zaten reddedilir; burada hic
        // gonderilmez). Kaynak odeme tokeni degilse mevcut "USDT, USDC veya BNB ile al" ipucu cizilir.
        if (saleOnlyMode.value && !saleRoute.value) {
            quoteError.value = saleHint.value ? 'route' : null
            lcxRefusal.value = null
            saleError.value = null
            return swapData.value = null
        }
        if (!inTokenAmount.value || Number(inTokenAmount.value) <= 0) {
            quoteError.value = null
            lcxRefusal.value = null
            saleError.value = null
            return swapData.value = null
        }
        // SONUC BILINMIYOR (spec §7): son alim zincirde gerceklesmis olabilir. Yeni teklif ne 20 sn'lik
        // yenilemeyle ne panel gorunur olunca kendiliginden istenir -- dugme kapali kalir, ikinci bir
        // alim yapilamaz. Token ya da miktar degisince teklif izleyicisi hatayi temizler.
        if (saleOutcomeUnknown.value) return
        swapLoading.value = true
        // Sorgu baslarken resetle. TON kolunda sifirlanan sey KARAR degil OLCUM:
        // karar artik bir computed ve olcum yokken kendiliginden false doner.
        evmInsufficientGas.value = false
        tonGasOlculeri.value = null
        tonBalanceOkunan.value = null
        tonBalanceOkunamadi.value = false
        quoteError.value = null
        lcxRefusal.value = null
        saleError.value = null

        const { active_account, swap_slippage } = await chrome.storage.local.get(['active_account', 'swap_slippage'])

        const message = { index: active_account.type === 'imported' ? active_account.address : active_account.derivationPath, chainId: network.currentNetwork.chainId, inTokenAddress: crypto.swap.inToken.address, outTokenAddress: crypto.swap.outToken.address, amount: String(inTokenAmount.value), slippage: swap_slippage || DEFAULT_SWAP_SLIPPAGE }

        // TON'un teklif yolu EVM'inkinden iki sey daha istiyor ve IKISI DE
        // ZORUNLU:
        //   - ondaliklar: TON'da zincirden okunacak bir ERC20.decimals() yok,
        //     token kaydindan gelir. VARSAYILANI YOK - jettonlar 9 ondalik
        //     degildir (USDT-TON 6) ve bir varsayilan gosterilen ciktiyi 1000
        //     kat yanlis yapardi.
        //   - apiBase: teklif kendi sunucumuzdan proxy'leniyor.
        if (isTonNetwork.value) {
            message.inDecimals = crypto.swap.inToken?.decimals
            message.outDecimals = crypto.swap.outToken?.decimals
            message.apiBase = config.api
        }

        // ATS SATIS YOLU: teklif satis masasindan gelir (spec §6.2), Pancake'e HIC gidilmez. Yanit
        // takas ekraninin bicimindedir; yaninda `saleQuote` (imzali teklif) tasir.
        const data = await chrome.runtime.sendMessage({ type: saleRoute.value ? 'ATS_SALE_QUOTE' : 'SWAP_QUOTE', message })

        // Bu cevap beklenirken daha yeni bir sorgu basladiysa sonucu yok say.
        if (isStale() || saleOutcomeUnknown.value) return

        // Mod, sorgu ucustayken degisti: kapi ya da isleyici savunmasi Gizli Hesap'i reddetti. Genel
        // "teklif alinamadi" DEGIL, kendi cumlesi (privacy.atsSale.blocked) cizilir.
        if (data?.error === PRIVATE_GATE_CODES.ATS_SALE_BLOCKED) {
            swapData.value = null
            saleError.value = { code: SALE_CODE_PRIVATE_BLOCKED }
            return
        }

        // Satis hatasi KENDI kartini cizer (spec §7); "rota yok" kartina dusmez.
        if (data?.saleError) {
            swapData.value = null
            saleError.value = data.saleError
            return
        }

        // Motor hatasi: background sendResponse({ error }) donuyor ve bu dal bugune kadar
        // hic okunmuyordu — ekranda yalnizca 0.00 kaliyordu. Iki BILINEN sebep ayirt edilir;
        // metin getExpectedOutput tarafindan sarmalandigi icin icerik esleşmesi kullanilir.
        if (data?.error) {
            // P12: kapi YARISI (teklif ile kapi karari arasinda kural / ulke degisti). Genel hata karti ve console.error
            // YOK: bant arka plana yeniden sorup gercek nedeni gosterir.
            if (parseStockGateError(data.error)) {
                swapData.value = null
                stockGate.refresh()
                return
            }
            swapData.value = null
            // Teklif hatasi cizilecek: eski "fiyat degisti" / hata bildirimi onun ustunde KALMAZ (ayni cift ve miktardaki KALICI build reddi kalir).
            clearQuoteNotice()
            // LCX REDDI: kod KENDI cumlesini cizer ve BASKA MOTORA DUSULMEZ (arka plan zaten dusmedi). `lcxDetails` guvenilmez
            // veridir: yalniz fillsUpTo okunur (lcxMaxText). Gecersiz fillsUpTo'da "en fazla {max}" yazilmaz, mevcut "miktar cok
            // buyuk" karti cizilir. Tabloda olmayan kod "teklif alinamadi" olur.
            if (data.code === 'LCX_REFUSED') {
                const max = data.lcxCode === 'insufficient_liquidity' ? lcxMaxText(data.lcxDetails, crypto.swap.inToken) : null
                lcxRefusal.value = { code: typeof data.lcxCode === 'string' ? data.lcxCode : '', max }
                if (!Object.prototype.hasOwnProperty.call(LCX_REFUSAL_KEYS, data.lcxCode)) {
                    console.error('LCX teklifi reddedildi (bilinmeyen kod):', data.lcxCode)
                    quoteError.value = 'unknown'
                } else if (data.lcxCode === 'insufficient_liquidity' && max === null) {
                    quoteError.value = 'amount'
                } else {
                    quoteError.value = 'lcx'
                }
                return
            }
            // TON MAKINE ANAHTARI kullaniyor, EVM ise serbest INGILIZCE METIN ve
            // arayuz onu `includes()` ile ayirt ediyor. Iki konvansiyon ayni
            // alanda bulusamaz, bu yuzden `code` EK bir alan olarak tasiniyor ve
            // ONCE ona bakiliyor. EVM kolu `code` yazmiyor - davranisi degismiyor.
            if (data.code === 'TON_SWAP_NO_ROUTE') quoteError.value = 'route'
            else if (data.code) {
                console.error('TON takas teklifi alinamadi:', data.code, data.error)
                quoteError.value = 'unknown'
            }
            else if (data.error.includes(LIQUIDITY_GATE_ERROR)) quoteError.value = 'amount'
            else if (data.error.includes(NO_ROUTE_ERROR)) quoteError.value = 'route'
            else {
                // Tanimadigimiz hata: sebebini bilmedigimiz icin "rota yok" DEMEYIZ,
                // ama sessiz de kalmayiz — eskiden ekranda yalnizca 0.00 kaliyordu.
                console.error('Swap teklifi alinamadi:', data.error)
                quoteError.value = 'unknown'
            }
            return
        }

        swapData.value = data.data
        // Yeni teklif -> onceki onay DUSER (yukaridaki gerekce).
        priceImpactAcknowledged.value = false
        // Saglikli yenileme: onay sonrasi bildirim (hata ya da "fiyat degisti") eski teklife aitti, yenisinin ustunde KALMAZ.
        // Yeniden teklif akisi (handleLcxSwapResponse) "fiyat degisti"yi bu cagridan SONRA yazar. Ayni cift ve miktardaki KALICI build reddi kalir.
        clearQuoteNotice()

        // Satis yolunda gazi sponsor oder: native gaz kontrolu ve fee-token kesfi KOSMAZ (spec §6.3).
        // Kossaydi BNB'si olmayan alici "Yetersiz Bakiye (Gas)" ile kilitlenirdi.
        if (saleRoute.value) return

        // ROLE UCRETI TEKLIFE BAGLI, bu yuzden BURADA tazelenir.
        //
        // `refreshTonFee` eskiden yalniz mount ve ag degisiminde calisiyordu;
        // o siralarda ortada teklif YOKTU, yani role eylemi kurulamiyor ve
        // ucret karti HIC cizilmiyordu. Takasin gazsiz gidebilmesi icin eylem
        // TEKLIFTEN turemek zorunda (router, yuk ve forward payi orada).
        //
        // AWAIT EDILIR (2026-09-15'te DEGISTI - eski yorum "await YOK" diyordu).
        //
        // Beklenen sey teklifin GOSTERILMESI DEGIL: `swapData` hemen yukarida ZATEN
        // atandi, fiyat ekranda. Bekleyen tek sey asagidaki GAZ KONTROLU ve onun
        // beklemesi ZORUNLU: gaz ihtiyaci `swapRelayPaysGas`tan turuyor ve o bayrak
        // tam da bu cagrinin sonucunda (bolge durumu + role eylemi) belli oluyor.
        //
        // Await olmadan ne oluyordu: `refreshTonFee` ilk await'inde askiya aliniyor,
        // kontrol asagi akiyor ve bayrak BIR TUR ESKI okunuyordu. Ilk teklifte bu
        // kesinlikle false demekti - ekran, role gazi odeyecekken "Yetersiz Bakiye
        // (Gas)" kartini ciziyordu. Karar artik computed oldugu icin 1-2 sn sonra
        // kendini duzeltirdi, ama tam o 1-2 sn boyunca kullaniciya YANLIS bir kirmizi
        // kart gosterilirdi - hem de sikayetin KONUSU olan kart.
        //
        // Bedeli: bu tur bitene kadar `swapLoading` acik kalir, yani dugme "teklif
        // yukleniyor" der. Dugme o pencerede zaten acilmamali (gaz kararini henuz
        // BILMIYORUZ), o yuzden bekleme dogruluktan bir sey goturmuyor.
        //
        // AMA SURESIZ BEKLENMEZ. `refreshTonFee`nin zincirindeki dort ag cagrisinin
        // (TON_SWAP_FEE_ACTION, router listesi, /paymaster/status, /quote) HICBIRINDE
        // zamanasimi YOK. Cipilak bir `await` bu yuzden dugmeyi KALICI "teklif
        // yukleniyor"da birakabilirdi: askida kalan tek bir fetch, hicbir aciklama
        // uretmeden ekrani olu birakir - await'ten ONCE bir hang yalnizca ucret
        // kartini bos birakiyordu, yani bu await'in GETIRDIGI bir risk.
        //
        // Sure dolarsa AKIS DEVAM EDER; bayrak henuz cozulmemis demektir ve
        // `swapRelayPaysGas` false kalir -> gaz kullanicidan istenir (FAIL-CLOSED,
        // await oncesi davranisin AYNISI). Yaris kaybedilmis olmaz: `refreshTonFee`
        // arka planda surer ve karar zinciri COMPUTED oldugu icin bayrak cozulunce
        // kart da dugme de kendiliginden duzelir.
        if (isTonNetwork.value && !isStale()) {
            await Promise.race([
                refreshTonFee(),
                new Promise((c) => setTimeout(c, TON_FEE_PREVIEW_TIMEOUT_MS)),
            ])
        }
        if (isStale()) return

        // --- FEE BALANCE (GAS) KONTROLÜ ---
        if (swapData.value && swapData.value.estimatedGasFee && isTonNetwork.value) {
            // TON EVM DEGIL: `network.rpc` TON'da null ve ethers v6
            // JsonRpcProvider(null) SESSIZCE localhost:8545'e duser - kullaniciya
            // gorunmeyen, hicbir zaman cevap vermeyecek bir ag cagrisi. Bakiye
            // TON istemcisinden okunur.
            //
            // Native TON verilirken MIKTAR + GAZ ayni bakiyeden cikar; jetton
            // verilirken yalnizca gaz. Arka plandaki KAPI 6 ile ayni kural -
            // burasi onun GORUNUR yuzu, yerine gecmiyor.
            //
            // 2026-09-15 KUSURU: bu hesap role kolundan HABERSIZDI. `gasCost`
            // KOSULSUZ ekleniyordu, oysa role acikken gazi roleci odiyor
            // (prepareTonSwap KAPI 6: jetton satisinda kullanicidan SIFIR TON,
            // native satisinda yalniz `offerUnits`). Sonuc: GRAM->USDT takasinda
            // ekran "Yetersiz Bakiye (Gas)" kartini ciziyor ve swapGuard butonu
            // kilitliyordu - gonderim yolunun HIC uygulamadigi bir sart.
            //
            // SATILAN NATIVE TON KALIR: role gazi odese bile takasa GIREN TON
            // kullanicinin bakiyesinden cikar (ConfirmTransaction.vue'daki
            // `tonInsufficient` ile ayni ayrim: paylar sifirlanir, MIKTAR kalir).
            //
            // Hesabin KENDISI artik burada degil: utils/ton/tonSwapGasNeed.js, yani
            // KAPI 6 ile yan yana durabilecek ve davranisi olculebilen saf bir katman.
            // BURADA YALNIZ OLCUM YAPILIR, KARAR VERILMEZ (yukaridaki
            // `tonInsufficientGas` blogu): kararin girdisi olan `swapRelayPaysGas`
            // bu turdan SONRA da degisebiliyor (useTonFee'nin 60sn'lik sessiz
            // tazelemesi, onboarding sonrasi yeniden yukleme). Yazilan bir cevap
            // orada donardi; turemis bir cevap kendini duzeltir.
            const olculer = {
                isNativeIn: isNativeAsset(crypto.swap.inToken.address),
                amount: inTokenAmount.value,
                gasCost: swapData.value.estimatedGasFee.totalCost,
            }
            let okunan = null
            let okunamadi = false
            try {
                // BAKIYE ROLE ACIKKEN DE OKUNUR (2026-09-15'te DEGISTI). Onceki
                // surum ihtiyac 0 cikinca zincire HIC cikmiyordu - KAPI 6'nin
                // `tonNeeded > 0n` kuralinin aynasi diye. O kural ZINCIR tarafinda
                // dogru (orada okuma bir islem maliyeti), ekranda ise bir TUZAK:
                // role sonradan cokerse (teklif dusme, liste disi router) ihtiyac
                // aniden > 0 olur ve elimizde bakiye OLMADIGI icin karar
                // fail-closed'a, yani aciklamasiz kilitli bir dugmeye duserdi.
                // Sayiyi elde tutmak, o anda EK BIR TUR ATMADAN dogru cevabi
                // vermeyi saglar. Okumanin BOSA GITMESI zararsiz: ihtiyac 0 iken
                // karar katmani bakiyeye BAKMAZ - okunamamasi bile engel uretmez.
                okunan = await getTonBalance(getTonClient(config.api), await ensureTonAddress(active_account, {
                    testnet: Boolean(network.currentNetwork?.testnet),
                }))
            } catch (e) {
                // FAIL-CLOSED: bakiye okunamadiysa yeterli oldugunu BILMIYORUZ.
                // Bir RPC/kasa hiccup'i takas dugmesini ACMAMALI. Kilidi saf katman
                // verir (tonSwapGasBlocked: `unreadable` -> true), ama YALNIZ ihtiyac
                // gercekten > 0 iken; role odiyorken bu okuma zaten sorulmamis bir
                // sorudur ve dugmeyi kapatmaz.
                console.error('TON bakiye kontrolu basarisiz:', e.message)
                okunamadi = true
            }
            // Zincir sorgulari beklenirken yeni bir teklif baslamis olabilir.
            if (isStale()) return
            // UCU BIRLIKTE yazilir: olcum varken bakiyenin henuz yazilmamis olmasi,
            // kartin bir kare boyunca haksiz yere cizilmesi demekti.
            tonBalanceOkunan.value = okunan
            tonBalanceOkunamadi.value = okunamadi
            tonGasOlculeri.value = olculer
        } else if (swapData.value && swapData.value.estimatedGasFee) {
            const provider = new ethers.JsonRpcProvider(network.rpc)
            const nativeBalWei = await provider.getBalance(active_account.address)
            // Zincir sorgusu beklenirken yeni bir teklif baslamis olabilir.
            if (isStale()) return
            const nativeBal = Number(ethers.formatEther(nativeBalWei))
            
            // Tahmini gas maliyetini number formatında al
            let gasCost = Number(swapData.value.estimatedGasFee.totalCost || 0)
            // Teklif gaz tahmini TASIMIYORSA (LCX `gasEstimateWei` null -> mapQuote totalCost null) 0 SAYILMAZ: 0 sayilsaydi
            // native gaz uyarisi sessizce kaybolurdu. swapReserve'in teklif yokken kullandigi ihtiyatli sabit (spec 3:
            // SWAP_GAS_FALLBACK x gaz fiyati). Bugunku motorun teklifi her zaman bir deger tasir: o yolda ek RPC yok.
            // Gaz fiyati okunamazsa teklif DUSURULMEZ; uyari bugunku gibi (0) kalir, gonderim zincirde yine denetlenir.
            if (swapData.value.estimatedGasFee.totalCost == null) {
                try {
                    const feeData = await provider.getFeeData()
                    gasCost = swapGasFallbackCost(feeData.maxFeePerGas || feeData.gasPrice)
                } catch (e) {
                    console.warn('Takas gaz tahmini okunamadi:', e.message)
                }
                if (isStale()) return
            }

            // Native mi? KENDI listesini tutma — `isNativeAsset` projedeki tek dogru kapi.
            // Buradaki elle yazilmis kiyas '0x0'i TANIMIYORDU ve varsayilan girdi tokeni artik
            // tam olarak o adresi tasiyor (buildNativeToken). Sonuc: on zincirin hepsinde
            // native takas ERC20 dalina dusuyor, yani "miktar + gaz" yerine yalniz "gaz"
            // denetleniyordu. MAX ile takasta buton yesil kaliyor, islem zincirde
            // "insufficient funds for gas * price + value" ile duser ve gaz yanar.
            const isNativeIn = isNativeAsset(crypto.swap.inToken.address)

            if (isNativeIn) {
                // Eğer Native veriyorsak toplam ihtiyaç (Giden Miktar + Gas) bakiyeyi geçemez
                if (nativeBal < (Number(inTokenAmount.value) + gasCost)) {
                    evmInsufficientGas.value = true
                }
            } else {
                // Eğer farklı bir token veriyorsak sadece gas parası var mı diye bakıyoruz
                if (nativeBal < gasCost) {
                    evmInsufficientGas.value = true
                }
            }
        }

        // GASLESS: bu zincirde fee-token secenekleri (kesif yalniz inToken/chain degisince yapilir).
        // GASLESS bir EVM paymaster akisi; TON'da kavram yok ve isGaslessChain
        // negatif zincir kimligini tanimiyor. Acikca disariyor ki ileride o liste
        // degisse bile TON o yola girmesin.
        //
        // GIZLI MOD: kesif `/bundler/auth` imzasi ve elde tutulan token listesini bundler'a gonderir
        // (gizli-mod cok-ag spec 4.7 satir 16); ozel modda atlanir, hesap ici takas ATS ile oder (10 agin
        // hepsi ATS zinciridir). Normal mod degismez.
        if (!privacy.active && !isTonNetwork.value && isGaslessChain(network.currentNetwork.chainId)) {
            await loadGasOptions({
                chainId: network.currentNetwork.chainId,
                address: active_account.address,
                bundlerBase: config.bundlerBase,
                sentAsset: {
                    address: crypto.swap.inToken.address,
                    symbol: crypto.swap.inToken.symbol,
                    decimals: crypto.swap.inToken.decimals,
                    image: crypto.swap.inToken.image,
                },
                sendAmount: inTokenAmount.value,
                nativeInsufficient: insufficientGas.value,
            })
            // Gasless secenekleri beklenirken yeni bir teklif baslamis olabilir.
            if (isStale()) return
        }

    } catch (error) {
        if (isStale()) return
        // RPC/mesajlasma hatasi da SESSIZ OLMEZ: kullanici 0.00 gorup miktarin
        // sorun oldugunu saniyordu. Sebep bilinmiyor -> 'unknown' karti.
        console.error('Swap hatası:', error)
        swapData.value = null
        clearQuoteNotice()
        quoteError.value = 'unknown'
    } finally {
        // Stale bir cagrinin finally'si NEWER (halen suren) sorgunun spinner'ini
        // erken kapatmasin -- Bridge.vue bunu ayri if(isStale()) return
        // noktalariyla yapiyor, burada tek finally oldugu icin kapida toplanir.
        if (!isStale()) swapLoading.value = false
    }
}

// Girdi tokeni ile AKTIF ZINCIRI uzlastirir. Eski hali uzak `POST /getTokenByName`
// cagiriyordu; ad ucuncu tarafin mulkiyetinde oldugu icin Polygon'da 404 doner ve
// `crypto.swap.inToken` SESSIZCE `undefined` kalirdi (buton bos, bakiye satiri dolu).
// Karar artik saf katmanda: utils/swapTokenState.js.
const ensureSwapInToken = () => {
    const chainId = network.currentNetwork?.chainId
    const { token, reason } = reconcileSwapToken(crypto.swap.inToken, chainId)
    crypto.swap.inToken = token
    tokenNotice.value = (reason === 'seeded' || reason === null) ? null : reason

    // KESIN uyusmazlikta token ekranda ASILI KALMAZ: bu zincirin native'i ile tohumlanir,
    // boylece kullanici bos bir butonla bas basa birakilmaz. 'chain-suspect' BURAYA
    // GIRMEZ — orada kesinlik yok (ayni adres birden cok zincirde gecerli olabiliyor),
    // token korunur ve yalnizca uyari basilir.
    if (reason === 'chain-mismatch' || reason === 'foreign-asset') {
        const seeded = reconcileSwapToken(null, chainId)
        crypto.swap.inToken = seeded.token
        // SEBEP GOSTERILIR. Tohum kullaniciyi bos butonla birakmiyor ama sessizce baska bir
        // token koymak da yaniltici: Home'dan Arbitrum USDC'ye basip Takas'ta POL bulan
        // kullanici NEDEN oldugunu goremiyordu. Kart degil tek satir — takas yine yapilabilir.
        // Sebep KORUNUR: 'foreign-asset' "baska bir agda" DEGIL, "cuzdanin desteklemedigi
        // bir agda" demektir; ayni metni basmak yanlis yonlendirir.
        tokenNotice.value = seeded.token ? reason : 'unsupported-chain'
    }
    // Bakiye ELLE cagrilmaz: `watch(crypto.swap.inToken)` zaten loadInBalance yapiyor.
}

onMounted(async() => {
    // Satin alma kipi calisamiyorsa (BSC degil / satis kapali / alim kapali) ekran bos kalmaz: ana sayfa. Sayfa degisimi burada
    // (onMounted) olmak ZORUNDA: setup'ta yazmak sayfa anahtarini tek flush'ta iki kez degistirip gecisi kilitler (useFlowScreenGuard).
    if (saleOnlyMode.value && !saleOnlyAllowed()) { pageStore().currentPage = 'home'; return }
    // ATS fiyati BEKLENMEZ (`await` yok): yalnizca ikincil bir dolar satirini
    // besliyor, gelmemesi ekranin kurulmasini geciktirmemeli.
    // GIZLI MOD: fiyat istegi atilmaz (gizli-mod cok-ag spec 4.7 satir 2); fiyat bilinmeyince USD satiri zaten cizilmez.
    if (!privacy.active) atsPrice.loadById(ATS_COINGECKO_ID)

    const { active_account } = await chrome.storage.local.get('active_account')
    activeAccount.value = active_account

    // EKSIK ATS bolumunun bakiye yarisi. AWAIT EDILMEZ (Send ekranindaki AYNI
    // kural): bolum bir yardimdir, ekranin acilisini bir balanceOf'un arkasina
    // koymaz; useAtsFuel kendi hatalarini zaten yutuyor.
    yenileAtsYakiti()

    // SIRA ONEMLI: tohum `activeAccount` ATANDIKTAN SONRA calisir. Once calissaydi
    // (or. `{ immediate: true }` bir izleyiciyle) `useTokenBalance(undefined, …)`
    // reject eder, `inBalance` 0'a duser ve `inToken` bir daha degismedigi icin
    // bakiye HIC tazelenmezdi.
    ensureSwapInToken()
    if (crypto.swap.inToken) await loadInBalance(crypto.swap.inToken.address)
    await loadOutBalance()
    await refreshTonFee()

    // Panel gorunur oldugunda bir kez tazele: gizliyken atlanan turlar birikmesin,
    // kullanici panele dondugunde bayat bir teklif gormesin.
    onVisible = async () => {
        if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
        await getSwapData()
        await refreshAtsOpFee()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
})

// IKINCI KOK NEDEN: ChangeNetwork bu ekranin ICINDE duruyor ve applyNetworkChange
// swap secimlerini null'a cekiyor. onMounted bir daha calismadigi icin buton
// bosaliyor, bakiye satiri onceki zincirin BAYAT degerini gosteriyordu.
// `immediate` YOK: setup aninda `activeAccount` henuz null olurdu (yukaridaki not).
watch(() => network.currentNetwork?.chainId, async () => {
    // Satin alma kipinde ag BSC disina giderse ekran anlamsizdir: ana sayfa.
    if (saleOnlyMode.value && !saleOnlyAllowed()) { pageStore().currentPage = 'home'; return }
    // Eski miktar farkli decimals'li yeni tokene TASINMAZ; bayat teklif de silinir.
    inTokenAmount.value = ''
    quoteError.value = null
    lcxRefusal.value = null
    lcxNotice.value = null
    swapData.value = null
    ensureSwapInToken()
    // TON disina cikildiysa onceki bolgenin sessiz tazelemesi DURUR (asagidaki
    // refreshTonFee kendi icinde tonFee.stop() cagirir) - baska bir agdayken
    // arka planda TON /status'una gitmeye devam etmenin bir anlami yok.
    await refreshTonFee()
    // EKSIK ATS bolumunun bakiyesi de BURADA tazelenir: mount aninda kapi kapali
    // olabilir (bkz. yenileAtsYakiti) ve o durumda bolum bu ekranda HIC cizilmezdi.
    await yenileAtsYakiti()
})

// UCUNCU KOK NEDEN: Home.vue'nun Swap dugmesini gizlemesi bu ekrandan CIKMAYA
// engel degil -- yukaridaki ChangeNetwork bilesenin TAM ICINDE, oradan Solana
// secilebilir. `tokenNotice = 'unsupported-chain'` (reconcileSwapToken/buildNativeToken)
// zaten cokmeyi engelliyordu ama ekran ACIK, dugme SADECE devre disi kalirdi --
// arayuzun her yerde uyguladigi "v-if, disabled degil" ilkesini (bkz. evmGates.js)
// tam da bu ekranda bozardi. Zincir akisi desteklemiyorsa ekran KENDINI kapatir.
//
// KORUMA DURUYOR, OTORITESI DEGISTI: `evmOnlyFeatures(chain).swap` yerine
// dugmeyi SUNAN kapinin ta kendisi (chainSupportsFlow + FLOW.SWAP) sorulur.
// Eski hali TON'da dugmeyle CELISIYORDU -- ve ilk kontrol setup'ta senkron
// calistigi icin sonuc kalici siyah ekrandi. Iki kararin da tam gerekcesi
// composables/useFlowScreenGuard.js bas yorumunda.
useFlowScreenGuard(FLOW.SWAP)

// P10 (gizli-mod cok-ag spec 4.6): hesap ya da gizli mod degisti -> onbellekteki takas teklifi, ATS ucret teklifi
// ve BAKIYELER ESKI hesaba aittir. Teklif atilir ve yeni hesap icin yeniden istenir. Ilk satirdaki quoteFetchId++
// ucusta olan eski teklifin sonucunu, asagidaki depo/bakiye okumalari surerken de yazamaz kilar (getSwapData
// kendi sira numarasini sonra yine alir; spinner'i son cagrinin finally'si kapatir). `activeAccount` yalniz
// onMounted'ta atandigi icin depodan tazelenir: okuBakiye yeni hesabin adresini okusun, ekran yarim kalmasin
// (getSwapData hesabi zaten depodan taze okur). Satis yolunun YURUTME hatasi (saleExecError: sonuc bilinmiyor /
// teklif kullanildi) BILEREK silinmez: ikinci bir alimi engelleyen odur. Bekleyen 400 ms'lik teklif zamanlayicisi
// (quoteDebounceTimer) de BILEREK temizlenmez: dolunca hesabi depodan taze okuyup teklifi yeniden ister ve
// periyodik yenilemeyi (startQuoteTimer) kurar; temizlemek o yenilemeyi kaybettirirdi. ATS yakit bakiyesi
// (eksik-ATS bolumunun sayisi) da eski hesabindir: yenileAtsYakiti bakiye eldeyken yalniz zincir ipucunu tazeler,
// bu yuzden burada ZORLA yeni hesapla yuklenir; ikincil bir okuma oldugu icin teklifi bekletmez, sonunda beklenir.
// Hesap OKUNAMAZSA KAPALI-BASARISIZ: eski hesabin bakiyesi ve yeni hesabin teklifi ayni ekranda karismasin diye
// hesap atilir (null), bakiyeler sifirlanir, teklif hata karti cikar ve teklif YENIDEN ISTENMEZ (burada yeni
// sorgu baslamadigi icin swapLoading de burada kapatilir).
const onQuoteScopeChange = async () => {
    quoteFetchId++
    lcxScopeEpoch++
    // Mod/hesap degisti ve ekran artik satin alma kipinde: cift yeniden kurulur ya da (kip calisamiyorsa) ana sayfa.
    if (saleOnlyMode.value) {
        if (!saleOnlyAllowed()) { pageStore().currentPage = 'home'; return }
        normalizeSalePair()
    }
    swapData.value = null
    quoteError.value = null
    lcxRefusal.value = null
    lcxNotice.value = null
    saleError.value = null
    resetAtsOpFee()
    // Gaz yetersizligi isaretleri eski hesabin olcumudur: getSwapData bunlari yalniz bos-miktar erken donusunden
    // SONRA sifirlar, miktar bosken kirmizi gaz karti (swapData'ya bagli degil) eski hesapla kalirdi.
    evmInsufficientGas.value = false
    tonGasOlculeri.value = null
    tonBalanceOkunan.value = null
    tonBalanceOkunamadi.value = false
    try {
        const { active_account } = await chrome.storage.local.get('active_account')
        activeAccount.value = active_account
    } catch (e) {
        console.error('Takas hesap degisimi: aktif hesap okunamadi:', e.message)
        activeAccount.value = null
        inBalance.value = 0
        outBalance.value = 0
        swapLoading.value = false
        quoteError.value = 'unknown'
        return
    }
    const yakit = activeAccount.value?.address && (isTonNetwork.value || isAtsChain(network.currentNetwork.chainId))
        ? atsFuel.load(activeAccount.value.address, network.currentNetwork.chainId).catch(() => {})
        : null
    if (crypto.swap.inToken) await loadInBalance(crypto.swap.inToken.address)
    await loadOutBalance()
    await getSwapData()
    await refreshAtsOpFee()
    // TON ucret karari (gonderen, relayActive, atsMaxFee) eski hesabindir ve getSwapData yalniz basarili bir
    // teklifin sonunda yeniler (miktar bos ya da teklif hatali ise hic calismaz): mount gibi miktardan bagimsiz
    // yeniden yuklenir. TON degilse yalniz tonFee.stop() (zararsiz).
    await refreshTonFee()
    if (yakit) await yakit
}
useQuoteScopeGuard(onQuoteScopeChange)

// Bloklama KARARLARI degismedi; degisen tek sey sebebin ADLANDIRILMASI. Sira
// utils/swapGuard.js'te ve orada BAGLAYICIDIR — 'select-in-token' ATS dalindan
// ONCE gelir, cunku token secili degilken "ATS ile gonderilemiyor" yazmak yalandi
// (refreshAtsOpFee token yoksa hic calismiyor, atsReady false'ta cakiliyor).
const blockReason = computed(() => swapBlockReason({
    chainSupported: tokenNotice.value !== 'unsupported-chain',
    inToken: crypto.swap.inToken,
    outToken: crypto.swap.outToken,
    amount: inTokenAmount.value,
    balanceLoading: balanceLoading.value,
    insufficientBalance: insufficientBalance.value,
    loading: loading.value,
    swapLoading: swapLoading.value,
    // Teklif ELDE MI. `quoteError` DEGIL, teklifin VARLIGI sorulur: hata dallarinin
    // tamami zaten `swapData = null` yaziyor, ayrica teklif henuz HIC istenmemis
    // olabilir (debounce penceresi) -- orada da ortada onaylanacak bir fiyat yok.
    // Tek ve olumlu bir iddia, iki bayrakli bir esdegerden daha az yoldan sapar.
    hasQuote: swapData.value != null,
    // ATS SATIS YOLU: ATS ve gaz kapilari sorulmaz (utils/swapGuard.js, spec §6.3).
    saleRoute: saleRoute.value,
    payWithAts: payWithAts.value,
    atsLoading: atsLoading.value,
    atsReady: atsReady.value,
    atsCapExceeded: atsCapExceeded.value,
    atsInsufficient: atsInsufficient.value,
    insufficientGas: insufficientGas.value,
    // KARTIN KAPISI ILE BUTONUN KAPISI AYNI SORUYU SORAR. Gaz karti role kolunu
    // `!swapRelayPaysGas` ile disliyor; bu alan olmadan buton onu DISLAMIYORDU ve
    // ikisi ayni soruya farkli cevap veriyordu (kart yok, dugme kilitli - ekranda
    // aciklama da yok). Hesap ZATEN role farkinda (`insufficientGas` computed'i),
    // yani bu alan bugun fazladan bir kemer: hesap bir gun yine role'ye korlesirse
    // kullanici olu bir dugme yerine calisan bir takas gorur.
    relayPaysGas: swapRelayPaysGas.value,
    gasToken: gasToken.value,
    selectedInsufficient: selectedInsufficient.value,
    tonFeeBlocked: tonFeeBlocked.value,
    // ILK ALIM KAPISI: swapGuard.js 'stock-gate' sebebi (cikti secildikten sonra, miktardan once).
    stockGateBlocked: !stockGateOpen.value,
}))

// Fiyat etkisi kapisi swapBlockReason'a EKLENMEDI bilerek: o saf katman EVM ve
// TON'un ORTAK kurallarini tutuyor ve TON'a ozel bir kavrami oraya koymak, EVM
// tarafinda hicbir zaman tetiklenmeyecek olu bir dal birakirdi. Kapi burada,
// ayni ve tek `isValid` cikisinda.
const isValid = () => blockReason.value === null
    && !(saleOnlyMode.value && !saleRoute.value)
    && !saleOutcomeUnknown.value
    && !saleBlockedPrivate.value
    && !(priceImpactHigh.value && !priceImpactAcknowledged.value)

// "ATS AL" bu ekranin ICINDEN: openAtsPurchase tokenleri BSC'de USDT|USDC|BNB -> ATS yapar ama bu
// bilesenin yerel durumuna (miktar, teklif, hatalar) erisemez. Eski token icin yazilmis miktar yeni
// birime TASINMAZ (100 CAKE -> 100 USDT, ya da BNB'si olanin 1'i -> 1 BNB ~ $790; limit $2-$2000):
// "yakit kisayolu" dolu bir alimla acilmamali. Once yerel durum temizlenir, SONRA ekran acilir.
// Bridge / onay ekrani / dapp / hap'tan gelis etkilenmez (taze mount ya da zincir degisimi temizler).
const atsPurchase = useAtsPurchase()
const openAtsPurchaseFromSwap = async () => {
    if (quoteDebounceTimer) { clearTimeout(quoteDebounceTimer); quoteDebounceTimer = null }
    inTokenAmount.value = ''
    swapData.value = null
    quoteError.value = null
    lcxRefusal.value = null
    lcxNotice.value = null
    saleError.value = null
    saleExecError.value = null
    return atsPurchase.open()
}

// TEKLIF YENILEME. Takasta 10 sn; satis yolunda 20 sn (spec §6.3): satis teklifi 30 sn gecerli,
// 20 sn'de bir tazelenen teklifin onay aninda en az ~10 sn'si kalir ve requote nadir olur.
// Zamanlayici yol degisince YENIDEN kurulur: tek seferlik `if(!swapInterval)` ilk yolun
// periyodunda takilirdi. Iki govde ayni (gizliyken erken cikis + iki tazeleme). Takas govdesi
// ILK ve 10000 sabitiyle durur: components/pollingVisibility.test.js onu boyle kilitliyor.
let swapIntervalSale = null
// K38.3: bilesen kaldirildiktan SONRA teklif zamanlayicisi YENIDEN kurulmaz. SWAP yaniti ekran kapandiktan sonra donebilir; handleLcxSwapResponse,
// rejectedByStockGate ve satis yolu startQuoteTimer'i cagirir ve aralik kaldirilmis bilesende popup kapanana dek her turda getSwapData'yi calistirirdi
// (onUnmounted secili tokenlari null'a ceker: her tur 'Swap hatasi' yazar). Bayragi yalniz onUnmounted yazar, yalniz startQuoteTimer okur.
let swapUnmounted = false
const startQuoteTimer = () => {
    if (swapUnmounted) return
    const satisYolu = saleRoute.value
    if (swapInterval && swapIntervalSale === satisYolu) return
    if (swapInterval) clearInterval(swapInterval)
    swapIntervalSale = satisYolu
    if (!satisYolu) {
        swapInterval = setInterval(async() => {
            // Panel gorunmez ise yoklama yapma. Gorunur olunca asagidaki
            // visibilitychange dinleyicisi bir kez tazeler.
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
            await getSwapData()
            await refreshAtsOpFee()
        }, 10000)
        return
    }
    swapInterval = setInterval(async() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        await getSwapData()
        await refreshAtsOpFee()
    }, ATS_SALE_REFRESH_MS)
}

watch(() => [crypto.swap.inToken, crypto.swap.outToken, inTokenAmount.value], () => {
    // Token ya da miktar degisti: onceki satis denemesinin hatasi ve notu bu teklife ait degil.
    saleExecError.value = null
    saleNotice.value = null
    lcxNotice.value = null
    if(!inTokenAmount.value || Number(inTokenAmount.value) <= 0) return
    // R18: 400ms debounce — yalniz kullanici yazmayi bir an durdurunca sorgu gider.
    if (quoteDebounceTimer) clearTimeout(quoteDebounceTimer)
    quoteDebounceTimer = setTimeout(async() => {
        quoteDebounceTimer = null
        // insufficientBalance burada ELLE atanmıyordu: bu watcher yeni token'ın bakiyesi
        // yüklenmeden çalıştığı için ESKİ bakiyeye göre karar veriyordu. Artık computed.
        await getSwapData()
        // ATS teklifi de miktarla birlikte tazelenir: gaz tahmini cagrilarin KENDISINDEN turer,
        // yani miktar degisince ucret de degisir. Bayat bir ucret gostermek, gonderim aninda
        // assertQuoteWithinApproval'in islemi durdurmasi demektir.
        await refreshAtsOpFee()
        startQuoteTimer()
    }, 400)
})

watch(() => crypto.swap.outToken, loadOutBalance)

// ILK ALIM KAPISI: kapi KAPALIDAN ACIGA gecince (IP ulkesi degisti, kural yenilendi, ulke bilgisi geldi) kullanici miktari zaten
// yazmis olabilir; kapi kapaliyken teklif hic istenmedi. Acilinca bir kez istenir ve teklif dongusu kurulur.
// (immediate DEGIL: ekran acilisinda miktar bostur; ilk teklif miktar izleyicisinden gelir.)
watch(stockGateOpen, async (open) => {
    if (!open) return
    if (!inTokenAmount.value || Number(inTokenAmount.value) <= 0) return
    await getSwapData()
    await refreshAtsOpFee()
    startQuoteTimer()
})

// ATS ucret teklifi kapi nedeniyle reddedilirse (useAtsOpFee: errorCode 'STOCK_GATE', ATS engel karti CIKMAZ) bant
// arka plana yeniden sorup nedeni gosterir.
watch(atsErrorCode, (code) => {
    if (code === 'STOCK_GATE') stockGate.refresh()
})

// UYARI BAYAT KALMAZ. Kullanici uyariyi okuyup DOGRU tokeni sectiginde sebep gecerliligini
// yitirir; ama `tokenNotice` yalnizca `ensureSwapInToken` icinde yaziliyordu ve o, token
// null OLMADIGI icin bu yolda kosmuyor. Sonuc: USDC secili dururken ekran hala
// "sectiginiz token baska bir agda" diyordu. Kullanicinin ELIYLE yaptigi her token
// degisimi uyariyi dusurur; gecerliyse ensureSwapInToken zaten yeniden yazar.
watch(() => crypto.swap.inToken, async() => {
    // TOHUM "inToken BOSALDI" olayina da baglidir, yalniz chainId'ye degil:
    // applyNetworkChange once agi degistirir, SONRA (iki await sonra) swap
    // secimlerini null'a ceker. chainId izleyicisi araya girip tohumlasa bile o
    // null yazimi tohumu silecek ve buton yine bosalacakti. Iki olaya birden
    // baglanmak sirayi onemsiz kilar.
    // Sonsuz dongu yok: desteklenmeyen zincirde null'a null yazilir, degisim olmaz.
    // onUnmounted'daki null bunu tetiklemez — bilesenin effect scope'u unmount
    // sirasinda hook'lardan ONCE durduruluyor.
    if(!crypto.swap.inToken) {
        ensureSwapInToken()
        return
    }

    // Token DEGISTI ve dolu: onceki sebep artik konu disi.
    tokenNotice.value = null

    let in_token_address
    if(crypto.swap.inToken.address) in_token_address = crypto.swap.inToken.address
    else {
        in_token_address = contract_addresses[crypto.swap.inToken.uuid]?.[network.currentNetwork.chainId]
        if (!in_token_address && contract_addresses[crypto.swap.inToken.uuid]) in_token_address = '0x0'
    }

    // Token degisti: ONCEKI tokenin gaz olcumu de dusmeli. TON kolunda sifirlanan
    // sey yine KARAR degil OLCUM (karar computed).
    evmInsufficientGas.value = false
    tonGasOlculeri.value = null
    tonBalanceOkunan.value = null
    tonBalanceOkunamadi.value = false
    await loadInBalance(in_token_address)
})

onUnmounted(() => {
    swapUnmounted = true
    if(swapInterval) clearInterval(swapInterval)
    if(onVisible && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    // R18: bekleyen debounce, bilesen kaldirildiktan SONRA ates alip yikilmis bir
    // bilesene karsi getSwapData/refreshAtsOpFee calistirmasin diye temizlenir.
    if(quoteDebounceTimer) clearTimeout(quoteDebounceTimer)
    // tonFee.load()'un 60sn'lik sessiz tazeleme zamanlayicisi (bkz. useTonFee.js)
    // - bilesen kapandiktan SONRA ates almasin diye durdurulur.
    tonFee.stop()
    crypto.swap.inToken = null
    crypto.swap.outToken = null
})

// ILK ALIM KAPISI: arka plan kapisi SWAP'i 'queued' yazmadan reddedebilir ({ error: 'STOCK_GATE:<NEDEN>' }). Bugunku
// kosulsuz ana sayfa donusu bunu "takas gitti" gibi gosterirdi (yanit hic okunmuyordu). Bilinen kapi nedeninde ekranda
// KALIR, bant guncellenir, teklif dongusu yeniden kurulur. Baska her yanit (basari, baska hata, undefined) bugunku
// kosulsuz 'home' yoluna devam eder.
const rejectedByStockGate = async (resp) => {
    if (!parseStockGateError(resp?.error)) return false
    await stockGate.refresh()
    startQuoteTimer()
    return true
}

// LCX yurutmesinin ekranda karsiligi olan kodlari: utils/lcx/calls.js LCX_EXEC_CODES (dort LCX kodu) + LCX_SHARED_CODES (iki ortak
// kod), toplam ALTI. Liste burada elle tutulur (Takas ekrani LCX istemcisini paketine almasin); SwapLcx.ssr.test.js iki listenin
// her kodunun burada karsiligi oldugunu olcer.
const LCX_SCREEN_CODES = new Set([
    'LCX_REQUOTE', 'LCX_QUOTE_MISMATCH', 'LCX_TX_MISMATCH', 'LCX_UNAVAILABLE', 'INSUFFICIENT_BALANCE', 'ONCHAIN_FAILED',
])

// LCX YOLUNDA SWAP YANITI (Bolum 1, Gorev 8). Bugunku akis yaniti hic okumaz ve ana sayfaya gider (sonuc islemler panelinde);
// LCX'in imzadan ONCE verdigi retler ise ekranda kalmali: hicbir sey gonderilmedi, kullanici ne yapacagini bilmeli.
// Donus: true = ekranda kalindi, false = bugunku yol (ana sayfa). Ana sayfaya gidenler: basari, sonuc belirsiz (unverified,
// islem karti orada), yanit yok / hata alani yok, ve LCX DISI her ret (asagida).
//   LCX_REQUOTE / LCX_QUOTE_MISMATCH : "fiyat degisti": eski teklif atilir, YENI teklif istenir ve not gosterilir.
//   LCX_TX_MISMATCH                   : kendi cumlesi (arka plan `field` ekler; ekrana basilmaz).
//   LCX_UNAVAILABLE                   : `lcxCode` dize degilse "yanit vermiyor"; tabloda varsa kendi cumlesi; baska her dize "hazirlanamadi,
//                                       hicbir sey gonderilmedi" (lcxBuildRefusalKey; ham kod ekrana basilmaz, yalniz kayda yazilir).
//   LCX_REFUSED                       : genel takasta bir taraf LCX hissesi (use_rwa): arka plan kart acmadan ve imzadan ONCE reddeder. Kod ekran kodu
//                                       listesinde DEGIL; LCX yolu olmasa da okunur. Ayni cumle kurali (lcxBuildRefusalKey).
//   BUILD reddi (LCX_REFUSED ya da LCX_UNAVAILABLE + dize lcxCode) ekranda KALIR (K32.4): bildirim { key, tone, scope } tasir (scope = hesap / mod
//                                       sayaci + ag + cift + miktar); teklif yolu ayni scope'ta silmez; cift / miktar degisince, yeni onayda ve ag / hesap
//                                       degisince silinir. Yanit beklenirken cift / miktar / ag ya da hesap / mod degistiyse HICBIR bildirim yazilmaz (K44; sebep yeni istege yapistirilmaz).
//   INSUFFICIENT_BALANCE / ONCHAIN_FAILED : islem kartinin mevcut metinleri (utils/txErrors.js).
//   baska her sey (kodsuz { error } ya da LCX_SCREEN_CODES disi kod: ATS ucreti onaylanan tavani asti, sponsor reddi, kilitli
//   cuzdan...): LCX'e ait DEGIL; arka plan islem kartini sebebiyle 'error' yazdi. Bugunku yol gibi ana sayfaya gidilir (kart
//   orada). "Teklif alinamadi" denmez: sebep o degil. BASKA MOTOR DENENMEZ.
// `scope`: basis kapsami (swap() kurar, lcxScopeOf biciminde). Verilmezse ya da simdiki kapsamdan farkliysa hicbir bildirim yazilmaz (kapali-basarisiz).
const handleLcxSwapResponse = async (resp, scope) => {
    if (!resp || resp.success || resp.unverified || !(resp.error || resp.code)) return false
    // ILK ALIM KAPISI reddi ({ error: 'STOCK_GATE:<NEDEN>' }) LCX hatasi DEGIL: rejectedByStockGate bunu bant yenilemesiyle isler.
    if (parseStockGateError(resp.error)) return false
    const code = resp.code
    // LCX_REFUSED (K32.5): genel takasta bir taraf LCX hissesi (use_rwa); arka plan kart acmadan ve imzadan ONCE reddeder. Teklif LCX'ten olmasa da ekranda kalinir.
    if (code !== 'LCX_REFUSED' && !LCX_SCREEN_CODES.has(code)) return false
    if (code === 'LCX_REQUOTE' || code === 'LCX_QUOTE_MISMATCH') {
        swapData.value = null
        priceImpactAcknowledged.value = false
        await getSwapData()
        await refreshAtsOpFee()
        // Yeni teklif gelmediyse (red / hata karti cizildi) "yeni teklif gosterildi" denmez. Basis kapsami degistiyse not hic yazilmaz (K44).
        if (scope === lcxScope()) lcxNotice.value = swapData.value ? { key: 'swap.lcx.requoted', tone: 'requote' } : null
        startQuoteTimer()
        return true
    }
    console.error('LCX takas reddedildi:', code, resp.field ?? resp.lcxCode ?? '')
    const key = code === 'LCX_TX_MISMATCH' ? 'swap.lcx.txMismatch'
        : code === 'LCX_UNAVAILABLE' || code === 'LCX_REFUSED' ? lcxBuildRefusalKey(resp.lcxCode)
        : resolveTxError(code) // INSUFFICIENT_BALANCE / ONCHAIN_FAILED
    // BUILD reddi (LCX_REFUSED ya da LCX_UNAVAILABLE + dize lcxCode) KALICIDIR ({ scope } tasir); baska hata bildirimleri bugunku gibi kisa omurludur (scope yok).
    // K44: ikisi de yalniz basis kapsami hala gecerliyse yazilir. Cift, miktar, ag ya da hesap / mod SWAP yaniti beklenirken degistiyse yanit eski istege aittir:
    // ekranda kalinir, sebep yeni istege yapistirilmaz.
    if (scope === lcxScope()) {
        lcxNotice.value = code === 'LCX_REFUSED' || (code === 'LCX_UNAVAILABLE' && typeof resp.lcxCode === 'string')
            ? { key, tone: 'error', scope }
            : { key, tone: 'error' }
    }
    startQuoteTimer()
    return true
}

// D3 (sahip karari 2026-10-16): kapi kapaliyken ana dugme HER ZAMAN pasiftir (isValid false) ve etiketi KISA nedeni soyler
// (gateCta); tiklama hicbir sey yapmaz. swap() ayrica isValid() ile kapi kapaliyken yine reddeder.
const onPrimary = () => swap()

const swap = async() => {
    try {
        // isValid() artik gasless kosullarini da iceriyor; elle tekrarlamak yerine
        // tek kapidan gecilir (buton disabled olsa bile bu yol cagrilabilir).
        if(!isValid()) return
        loading.value = true
        lcxNotice.value = null
        // K32.4 / K44: reddin ait olacagi kapsamin hesap / mod sayaci BASIS ANINDA alinir; ag + cift + miktar GONDERILECEK mesajdan okunur (asagida, SWAP'tan hemen once:
        // depo okumasi sirasinda cift / miktar degisirse reddedilen islem ekrandaki degil, mesajdaki islemdir).
        const lcxPressEpoch = lcxScopeEpoch
        // null'a çekilmezse eski (temizlenmiş) id truthy kaldığı için watcher
        // `if(!swapInterval)` koşulunu bir daha geçemiyor: bir Onayla tıklamasından
        // sonra 10 saniyelik teklif yenilemesi bileşen ömrü boyunca ölü kalıyordu.
        clearInterval(swapInterval)
        swapInterval = null

        // LCX: ekrandaki teklif LCX'ten geldiyse onaylanan sey O TEKLIFTIR. Teklif nesnesi yoksa (olmamali) SWAP HIC
        // gonderilmez: arka plan lcxQuote'suz mesaji bugunku motorda, kullanicinin gormedigi bir fiyatla calistirirdi.
        // Teklif BURADA anlik goruntuye alinir ve mesaj bundan kurulur: asagidaki await'ler (depo okumasi) sirasinda 10 sn'lik
        // yenileme ya da baska bir yol swapData'yi degistirebilir; LCX yolundaki bir SWAP ASLA lcxQuote'suz gitmemeli.
        const lcxPath = swapData.value?.routerType?.name === 'lcx'
        const lcxQuote = lcxPath ? swapData.value.lcxQuote : undefined
        if (lcxPath && !lcxQuote) {
            lcxNotice.value = { key: 'swap.lcx.unavailable', tone: 'error' }
            startQuoteTimer()
            return
        }

        const { swap_slippage, active_account } = await chrome.storage.local.get(['swap_slippage', 'active_account'])

        const message = { index: active_account.type === 'imported' ? active_account.address : active_account.derivationPath, chainId: network.currentNetwork.chainId, inTokenAddress: crypto.swap.inToken.address, outTokenAddress: crypto.swap.outToken.address, amount: String(inTokenAmount.value), slippage: swap_slippage || DEFAULT_SWAP_SLIPPAGE }

        // ISLEM KARTININ KAYNAGI. Arka plan yalnizca kendisine VERILENI yazabilir;
        // yukaridaki mesajda yalniz ADRESLER var ve bir adresten sembol/logo cozulemez.
        //
        // BEKLENEN CIKTI GONDERILMEZ: elimizdeki tek deger TEKLIFTIR (gerceklesen
        // cikti hicbir yolda okunmuyor) ve kartta bir sayi olarak durdugunda
        // -- etiketli bile olsa -- alinan miktar sanilmaya acikti.
        Object.assign(message, {
            inTokenData: crypto.swap.inToken,
            outTokenData: crypto.swap.outToken,
        })

        // ATS SATIS YOLU (spec §6.2): ayri mesaj ve yanit OKUNUR. Teklifin suresi azalmissa ya da
        // tutar degistiyse arka plan yeni teklifi `requote` olarak doner: fiyat ekranda guncellenir
        // ve kullanici YENIDEN onaylar. Basari takas gibi ana sayfaya doner; hata ekranda kalir.
        if (saleRoute.value) {
            message.saleQuote = swapData.value?.saleQuote
            saleExecError.value = null
            saleNotice.value = null
            // Yanit yok ya da istek reddedildi: op arka planda imzalanmis ve gonderilmis olabilir,
            // sonucu BILMIYORUZ (P2-C3). Reddi "hazirlanamadi" saymak ikinci alima kapi acardi.
            let resp
            try {
                resp = await chrome.runtime.sendMessage({ type: 'ATS_SALE_EXECUTE', message })
            } catch (err) {
                console.error('ATS_SALE_EXECUTE yaniti alinamadi:', err?.message)
                resp = null
            }
            // Gizli Hesap reddi: HICBIR sey imzalanmadi (kapi / isleyici savunmasi), yani sonuc bilinmez DEGIL.
            if (resp?.error === PRIVATE_GATE_CODES.ATS_SALE_BLOCKED) {
                saleExecError.value = { code: SALE_CODE_PRIVATE_BLOCKED }
                swapData.value = null
                return
            }
            if (resp?.requote) {
                swapData.value = resp.requote
                saleNotice.value = 'requote'
                priceImpactAcknowledged.value = false
                startQuoteTimer()
                return
            }
            if (resp?.success) {
                pageStore().currentPage = 'home'
                return
            }
            // Kodsuz basarisiz yanit da bilinmeyen sayilir: arka plan gercek "gerceklesmedi"
            // hatalarinin HEPSINDE `saleError` yazar.
            saleExecError.value = resp?.saleError
                ? (resp.consumed ? { ...resp.saleError, consumed: true } : resp.saleError)
                : { code: 'result-unknown' }
            // Denenen teklif ARTIK KULLANILAMAZ: sunucu her teklife bir kez imza verir. Sonuc
            // BILINMIYORSA (alim gerceklesmis olabilir) yeni teklif kendiliginden ISTENMEZ -- dugme
            // kapali kalir, kullanici miktari degistirince yeni teklif gelir. Cift alimi onler.
            swapData.value = null
            if (!saleOutcomeUnknown.value) {
                await getSwapData()
                startQuoteTimer()
            }
            return
        }

        // ATS: ucret + komisyon ATS ile. Bayrak background.js'teki kapiyi acan TEK seydir;
        // Pimlico dalindan ONCE degerlendirilir ve ikisi ayni anda gonderilmez.
        if (payWithAts.value && isAtsChain(network.currentNetwork.chainId)) {
            message.atsSwap = true
            // Onay aninda ekranda YAZAN ucret: executeAtsTransfer bunu ust sinir olarak
            // kullanir (assertQuoteWithinApproval) ve gonderim anindaki taze teklif bunu
            // asarsa islemi IMZADAN ONCE durdurur.
            // Komisyon da onaya GIRER: /sponsor spoke zincirde ucret + komisyonu TEK alanda
            // tahsil eder, tavan yalniz ucretten kurulursa her komisyonlu op patlar.
            message.atsQuoted = { transferFee: atsFee.value, commissionFee: commissionHuman.value }
        } else if (gasToken.value && isGaslessChain(network.currentNetwork.chainId)) {
            // GASLESS: secili fee-token varsa ve zincir destekliyorsa token ile gas
            message.gasToken = gasToken.value
            message.bundlerBase = config.bundlerBase
        }

        // TON: kapilar (tazelik, cift eslesmesi) TEKLIF NESNESI olmadan calisamaz.
        // Ondaliklar burada da ZORUNLU - gonderilen miktarin ham birime cevrimi
        // onlara bagli.
        if (isTonNetwork.value) {
            message.tonQuote = swapData.value?.tonQuote
            message.inDecimals = crypto.swap.inToken?.decimals
            message.outDecimals = crypto.swap.outToken?.decimals
            message.apiBase = config.api
            // Fiyat etkisi onayi KULLANICIDAN gelir. Sabit true gecilseydi kapi
            // olurdu; false gecilseydi kullanici onaylasa bile takas durur.
            message.priceImpactAcknowledged = priceImpactAcknowledged.value

            // ROLE MODU, ucret kartinin gorunurluguyle AYNI kosula baglidir:
            // kullanicinin GORUP onayladigi bir tutar yoksa role'ye cikilmaz.
            // Yalniz `payWithTonFee` yeterli olsaydi (bolge acik ama teklif
            // dusmus), fiyati hic gorunmemis bir ucret onaylatmis olurduk -- ve
            // dogrulama (V10, approvedAtsFee) zaten kapali tarafa duserdi.
            //
            // `tonSwapRelayAction` de kosulun parcasi: eylem kurulamadiysa
            // (anlasilmayan SDK govdesi, liste disi router) kart zaten cizilmedi
            // ve gonderim de self-pay'e dusmeli.
            //
            // IFADE ARTIK BURADA KURULMUYOR (`swapRelayPaysGas`): ayni ucluyu ikinci
            // kez yazmak, gaz kartini/gaz hesabini besleyen kapiyla gonderimin
            // kapisinin sessizce ayrismasi demekti - biri duzeltilip digeri geride
            // kalirdi. Ekranda gorunen ile gonderilen TEK degiskene bagli.
            const roleyeCik = swapRelayPaysGas.value
            if (roleyeCik) {
                message.payWithTonFee = true
                // Kullanicinin ONAYLADIGI UST SINIR - ekranda GORDUGU sayinin ta
                // kendisi. Dogrulama (V10) imzalanan atsMaxFee'yi buna karsi
                // olcer: sunucu araya baska bir tutar koyarsa imza HIC atilmaz.
                //
                // `atsMaxFeeRaw` -- `atsMaxFee` DEGIL. Ikisi AYNI sayiyi gosterir
                // ama ayni BICIMDE degil: ikincisi ekran icin bicimlenmis ondalik
                // bir dizedir ("20.746887966804980152") ve V10'un asBigInt'i
                // ondalik noktayi REDDEDER. Canli kusur (2026-09-17): her TON
                // takasi TON_QUOTE_FEE_ABOVE_APPROVED ile duserdi -- kullaniciya
                // "sunucudan gelen islem govdesi dogrulanamadi" diye gorunerek.
                // Kart hala `atsMaxFee`i gosterir; protokole giden HAM olandir.
                message.approvedAtsFee = tonFee.atsMaxFeeRaw.value
            }
        }

        // LCX: arka planin verdigi teklif DEGISTIRILMEDEN geri gider (tonQuote deseni). Arka plan onu kullanicinin yazdigi
        // takasla bire bir eslestirir ve yurutmeyi YALNIZ onunla yapar; eslesmezse LCX_* koduyla reddeder.
        if (lcxPath) message.lcxQuote = lcxQuote

        // K44: basis kapsami mesajin KENDI alanlarindan kurulur (lcxScope ile ayni bicim): yanit, SWAP'ta gonderilen islemin yanitidir.
        const lcxPressScope = lcxScopeOf(lcxPressEpoch, message.chainId, message.inTokenAddress, message.outTokenAddress, message.amount)
        const swapResp = await chrome.runtime.sendMessage({ type: 'SWAP', message })
        // LCX yanitlari kapi reddinden ONCE okunur (handleLcxSwapResponse kapi reddini LCX hatasi saymaz, false doner); kapi
        // reddi ve ana sayfa donusu asagida bugunku gibi: kapi reddi disinda baska kosula baglanmaz (stockGate kaynak kilidi).
        // LCX_REFUSED (genel takasta LCX hissesi) teklif LCX'ten olmasa da burada okunur.
        if ((lcxPath || swapResp?.code === 'LCX_REFUSED') && await handleLcxSwapResponse(swapResp, lcxPressScope)) return
        if (await rejectedByStockGate(swapResp)) return

        // ISLEM GONDERILDI -> ANA SAYFA. Send (ConfirmTransaction) ve Bridge zaten boyle
        // davraniyordu; Swap yaniti hic okumuyor ve ekranda kaliyordu, yani kullanici
        // gonderdigi takasin ne oldugunu goremiyordu.
        //
        // KOSULSUZ, cunku sonucun asil yeri ana sayfadaki ISLEMLER paneli: arka plan
        // `updateTxStatus` ile durumu oraya yaziyor (queued/processing/success/error) ve
        // basarisiz bir op orada sebebiyle birlikte gorunuyor. Burada kalmak, o paneli
        // gormeyi geciktirmekten baska bir sey yapmiyordu.
        //
        // Not: arka plan `resolve`'u islem ZINCIRE GONDERILDIGINDE dusuyor, makbuz
        // beklenmeden — yani "tamamlandi" burada "gonderildi" demektir. Makbuz sonucu
        // yine panele yaziliyor.
        pageStore().currentPage = 'home'
    } catch (error) {
        console.error('swap error', error.message)
    } finally {
        loading.value = false
    }
}

const reverse = () => {
    if (saleOnlyMode.value) return
    const in_token = crypto.swap.inToken
    const out_token = crypto.swap.outToken
    // K34: Odenen (Sat) uygun olmayan bir hisse ise Alinan'a TASINAMAZ; store hazir degilken de cevrilmez (yukleme = gizli).
    // Hisse olmayan token icin isAvailable hic cagrilmaz ve cevirme her zaman yapilir.
    if (unavailableOutput(network.currentNetwork?.chainId, in_token?.address, reverseIssuerAvailable)) return
    crypto.swap.inToken = out_token
    crypto.swap.outToken = in_token
}
</script>

<style scoped>
@keyframes shake {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-2px); }
    75% { transform: translateX(2px); }
}
.animate-shake {
    animation: shake 0.3s ease-in-out;
}

@keyframes fade-in-up {
    from { opacity: 0; transform: translateY(5px); }
    to { opacity: 1; transform: translateY(0); }
}
.animate-fade-in-up {
    animation: fade-in-up 0.3s ease-out;
}
</style>