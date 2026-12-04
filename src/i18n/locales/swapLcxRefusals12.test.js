// Genel Takas ekraninda LCX ret cumleleri (swap.lcx.*), 12 dil kilidi (LCX ekibinin yaniti, Gorev T16).
// Sekiz anahtar: yedi YENI (impactTooHigh, tooLargeForBlock, transferRestricted, pricingUnreliable, notAStablecoin, offReference,
// refused) ve yeniden yazilan offPeg. Ilke: cumlede sayi, yuzde, para birimi ve bicim karakteri YOK; ne yapilacagini soyler.
//   - pricingUnreliable "daha kucuk tutar" DEMEZ (LCX: hicbir boyut guvenli degil, havuz yenilenince dene).
//   - offPeg para birimsizdir (eski cumle "1 dolar" diyordu; stabil coin her zaman dolar degildir).
//   - offReference, belowTolerance'in TERS yonudur (alis, token izledigi fiyatin altinda); refused, unavailable'dan ayridir.
//   - "{" yalniz insufficientLiquidity'de ({max}) kalir.
//   - K32.1 / K32.2: offPeg kilidi coin kodlarini (USDT, USDC, EURC ...) ve 12 dilde para birimi adlarini (frank, peso, rupi, sent ve tam genislikli simgeler dahil) da yakalar (ifadelerin gucu ornek
//     listeleriyle ayrica sinanir); "daha kucuk tutar" her dilde impactTooHigh'in son cumlesidir, pricingUnreliable / refused / notAStablecoin onu icermez.
// Kaynak kilidi: LCX_REFUSAL_KEYS degerleri nesne alanidir ($t degil); locales.test.js'in statik taramasi yazim hatasini YAKALAMAZ,
// bu yuzden Swap.vue'daki tablo burada okunur ve her degerin en'de bulundugu olculur.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUPPORTED_LANGS } from '../languages'
import { flatten } from '../messageTools'
import { blokGovdesi } from '../../test-utils/kaynakTarama.js'

const here = dirname(fileURLToPath(import.meta.url))
const jsonOf = (kod) => JSON.parse(readFileSync(join(here, `${kod}.json`), 'utf8'))
const flatOf = (kod) => new Map(flatten(jsonOf(kod)))
const EN = flatOf('en')
const SWAP_VUE = readFileSync(join(here, '..', '..', 'components', 'Swap.vue'), 'utf8')

const SEKIZ = ['impactTooHigh', 'tooLargeForBlock', 'transferRestricted', 'pricingUnreliable', 'notAStablecoin', 'offReference', 'refused', 'offPeg']
const SWAP_LCX_ORDER = [
    'belowTolerance', 'offPeg', 'insufficientLiquidity', 'noReferenceRate', 'excluded', 'useStocks', 'impactTooHigh', 'tooLargeForBlock',
    'transferRestricted', 'pricingUnreliable', 'notAStablecoin', 'offReference', 'refused', 'unavailable', 'requoted', 'txMismatch',
]
const yol = (ad) => `swap.lcx.${ad}`

// K32.2: "daha kucuk tutar" cumlesi her dilin KENDI impactTooHigh cumlesinin son cumlesidir. Cumle sonu '.' ya da CJK tam durak (U+3002).
const cumleler = (s) => s.split(/(?<=[.。])\s*/).filter(Boolean).map((x) => x.trim())
const sonCumle = (s) => cumleler(s).at(-1)
const cekirdek = (s) => s.replace(/[.。]$/, '')

// K32.1: offPeg para birimi kilidinin iki ifadesi (simge, ISO ve coin kodu, para birimi adi).
// PARA_KODU BUYUK / kucuk harf DUYARLI: icinde USD ya da EUR gecen her harf-rakam dizisi (USDT, USDC, FDUSD, PYUSD, crvUSD, EURC ...),
// ISO kodlari, DAI, TL / INR ve bugunku ifadede olmayan para simgeleri (tam genislikli dolar, yen, sterlin, sent ve won simgeleri dahil: NFC onlari ASCII'ye cevirmez).
const PARA_KODU = /[A-Za-z0-9]*(?:USD|EUR)[A-Za-z0-9]*|\b(?:CHF|GBP|JPY|CNY|CNH|KRW|TRY|BRL|IDR|VND|RUB|DAI|TL|INR)\b|[₺₽₩₫₹¢＄￥￡￠￦]/
// PARA_ADI harf duyarsiz: yen, yuan, ruble, lira, sterlin / pound, frank, peso, rupi, sent, won ve bugunku ifadede olmayan euro / dolar bicimleri.
// Kiril harfinde \b calismaz: harf siniri lookaround ile elle kurulur (aksi halde "klient" icindeki "ien" eslesirdi).
// Para adi baska bir sozcugun parcasiysa (Frankfurt, Fransa, yuzde, merkez) yakalanmaz: IYI listesi bunu sinar.
const PARA_ADI = new RegExp([
    // Latin yazili diller (en, de, es, fr, id, pt-BR, tr, vi)
    '\\byen(?:es)?\\b', '\\bienes?\\b', '\\byuan(?:es)?\\b', '\\biuanes?\\b', '\\brenminbi\\b',
    '\\b(?:ruble|rouble|rubel|rublo)s?\\b', '\\bliras?\\b', '\\bpounds?\\b', '\\bpfund\\b', '\\blibras?\\b', 'sterlin',
    '\\bavro\\b', '\\brupiah\\b', '\\bpesos?\\b',
    '\\bfranken\\b', '\\bfranc(?:o|s|os)?\\b', '\\bfranks?\\b',
    '\\brupees?\\b', '\\brupien?\\b', '\\brupias?\\b', '\\broupies?\\b', '\\brupi(?:si|ler)?\\b',
    '\\bcents?\\b', '\\bcentavos?\\b', '\\bc[eéê]ntimos?\\b', '\\bcentimes?\\b', '\\bkuruş',
    // Vietnamca
    'đô-la', 'nhân dân tệ', '\\brúp\\b', 'bảng Anh', 'yên Nhật',
    // Japonca (frank: Fransa, Frank, franchise ve Franken sozcukleri ile yuzde sozcugu "sent" ifadesine takilmaz)
    '円', 'ポンド', 'ルーブル', 'リラ(?!ッ)', 'ウォン', '人民元', 'フラン(?![スクチケ])', 'ペソ', 'ルピー', '(?<!パー)セント',
    // Cince
    '美金', '人民币', '欧元', '日元', '日圆', '英镑', '卢布', '里拉', '韩元', '法郎', '比索', '卢比', '块钱', '美分',
    // Korece (yen yalniz para olarak: motor, eglence gibi sozcukler degil, ardindan yalniz ek gelebilir; Fransa ve yuzde sozcukleri frank / sent ifadesine takilmaz)
    '유로', '엔화', '위안', '원화', '루블', '리라', '파운드', '프랑(?!스)', '페소', '루피', '(?<!퍼)센트', '엔(?:[은는이가을를의도만과와에로]|으로)?(?![가-힣])',
    // Rusca
    'евро', 'рубл', 'юан', 'фунт', '(?<![а-яё])иен[аыу]?(?![а-яё])', '(?<![а-яё])лир[аыуе]?(?![а-яё])',
    'руб\\.', '(?<![а-яё])франк(?:а|у|ом|е|и|ов|ам|ами|ах)?(?![а-яё])', '(?<![а-яё])песо(?![а-яё])',
    '(?<![а-яё])рупи(?:я|и|ю|й|ей|ям|ях|ями)(?![а-яё])', '(?<![а-яё])цент(?:а|ов|у|ы|е|ом|ам|ами|ах)?(?![а-яё])', '(?<![а-яё])вон(?:а|ы|у|е|ой)(?![а-яё])',
].join('|'), 'i')

// Spec 4.6.3 (en ve tr bizden; birebir).
const SPEC = {
    impactTooHigh: {
        en: 'This amount would move the price too much. Try a smaller amount.',
        tr: 'Bu tutar fiyatı çok fazla oynatır. Daha küçük bir tutar deneyin.',
    },
    tooLargeForBlock: {
        en: 'This swap is too big to run as one transaction. Try a smaller amount.',
        tr: 'Bu çevrim tek işlem olarak çalıştırılamayacak kadar büyük. Daha küçük bir tutar deneyin.',
    },
    transferRestricted: {
        en: 'This token takes a cut of every transfer or blocks it, so it cannot be swapped here.',
        tr: 'Bu token her transferden pay alıyor ya da transferi engelliyor, bu yüzden burada çevrilemez.',
    },
    pricingUnreliable: {
        en: 'The price of this pair cannot be trusted right now. Try again in a few minutes.',
        tr: 'Bu çiftin fiyatına şu an güvenilemiyor. Birkaç dakika sonra tekrar deneyin.',
    },
    notAStablecoin: {
        en: 'These two coins cannot be swapped as stablecoins right now. Try again in a moment.',
        tr: 'Bu iki coin şu an stabil coin olarak çevrilemiyor. Biraz sonra tekrar deneyin.',
    },
    offReference: {
        en: 'This token is trading well below the price it is meant to track right now, so the swap was stopped.',
        tr: 'Bu token şu an takip etmesi gereken fiyatın belirgin şekilde altında işlem görüyor, bu yüzden çevrim durduruldu.',
    },
    refused: {
        en: 'The swap service could not prepare this swap. Nothing was sent. Try again or change the amount.',
        tr: 'Takas hizmeti bu çevrimi hazırlayamadı. Hiçbir şey gönderilmedi. Tekrar deneyin ya da tutarı değiştirin.',
    },
    offPeg: {
        en: 'The coin you would receive is trading well away from the value it is meant to hold, so the swap was stopped.',
        tr: 'Alacağınız coin şu an tutması gereken değerden belirgin şekilde uzakta işlem görüyor, bu yüzden çevrim durduruldu.',
    },
}

// Swap.vue LCX_REFUSAL_KEYS: tam harita (anahtar sirasi onemsiz).
const BEKLENEN_HARITA = {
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

describe('swap.lcx ret cumleleri 12 dil kilidi', () => {
    it('pozitif bekci: 12 dil; en ve tr metinleri spec ile birebir (sekiz anahtar)', () => {
        expect(SUPPORTED_LANGS).toHaveLength(12)
        expect(SEKIZ).toHaveLength(8)
        const tr = flatOf('tr')
        for (const ad of SEKIZ) {
            expect(EN.get(yol(ad)), `en ${ad}`).toBe(SPEC[ad].en)
            expect(tr.get(yol(ad)), `tr ${ad}`).toBe(SPEC[ad].tr)
        }
    })

    describe.each(SUPPORTED_LANGS)('%s dil dosyasi', (kod) => {
        const m = flatOf(kod)

        it.each(SEKIZ)('%s: var, dolu, ham anahtar yolu degil; sayi, yuzde ve bicim karakteri yok; en disinda en den farkli; en cok 200 karakter', (ad) => {
            const v = m.get(yol(ad))
            expect(typeof v, yol(ad)).toBe('string')
            expect(v.trim(), yol(ad)).not.toBe('')
            expect(v, yol(ad)).not.toBe(yol(ad))
            if (kod !== 'en') expect(v, yol(ad)).not.toBe(EN.get(yol(ad)))
            expect(v, yol(ad)).not.toMatch(/[{}|@<>]/)
            expect(v, yol(ad)).not.toMatch(/\d/)
            expect(v, yol(ad)).not.toMatch(/[%％]/)
            expect(Array.from(v).length, yol(ad)).toBeLessThanOrEqual(200)
        })

        it('offPeg para birimsizdir: simge, ISO kodu, coin kodu (USDT, USDC, EURC ...) ve para birimi adi yok', () => {
            const v = m.get(yol('offPeg')).normalize('NFC')
            // ISO kodlari BUYUK / KUCUK harf DUYARLI kalmali: /EUR/i fransizca "leur" icinde eslesir.
            expect(v).not.toMatch(/\$|€|£|¥|\b(USD|EUR|CHF)\b/)
            expect(v).not.toMatch(/dollar|dolar|dólar|\beuros?\b|\bfrancs?\b|ドル|ユーロ|달러|美元|доллар|đô la/i)
            expect(v).not.toMatch(PARA_KODU)
            expect(v).not.toMatch(PARA_ADI)
        })

        it('"daha kucuk tutar" cumlesi: impactTooHigh, tooLargeForBlock ve belowTolerance ayni kapanis cumlesini tasir; pricingUnreliable, refused ve notAStablecoin onu ICERMEZ (K32.2)', () => {
            const kucult = sonCumle(m.get(yol('impactTooHigh')))
            expect(cumleler(m.get(yol('impactTooHigh')))).toHaveLength(2)
            expect(sonCumle(m.get(yol('tooLargeForBlock')))).toBe(kucult)
            expect(sonCumle(m.get(yol('belowTolerance')))).toBe(kucult)
            for (const ad of ['pricingUnreliable', 'refused', 'notAStablecoin']) {
                expect(m.get(yol(ad)), yol(ad)).not.toContain(cekirdek(kucult))
            }
        })

        it('ayrilik: offReference != belowTolerance, refused != unavailable, sekiz deger birbirinden farkli', () => {
            expect(m.get(yol('offReference'))).not.toBe(m.get(yol('belowTolerance')))
            expect(m.get(yol('refused'))).not.toBe(m.get(yol('unavailable')))
            expect(new Set(SEKIZ.map((ad) => m.get(yol(ad)))).size).toBe(8)
        })

        it('swap.lcx anahtar sirasi tam 16 anahtar (yeni yedisi useStocks ten sonra, unavailable dan once)', () => {
            expect(Object.keys(jsonOf(kod).swap.lcx)).toEqual(SWAP_LCX_ORDER)
        })

        it('"{" yalniz insufficientLiquidity de ({max}); baska swap.lcx degerinde yok', () => {
            expect(m.get(yol('insufficientLiquidity'))).toContain('{max}')
            for (const ad of SWAP_LCX_ORDER.filter((a) => a !== 'insufficientLiquidity')) {
                expect(m.get(yol(ad)), yol(ad)).not.toMatch(/[{}]/)
            }
        })
    })

    describe('para birimi kilidinin kendi gucu (K32.1)', () => {
        // Kilit yalniz bugunku 12 degere bakarsa yeni bir mutant ifadenin zayifligini gostermez: bagimsiz ornekler her iki yonde de sinanir.
        // KOTU: her biri PARA_KODU ya da PARA_ADI'ndan en az birine takilmali. IYI: ikisine de takilmamali (yanlis pozitif tuzaklari).
        const KOTU = [
            '受け取る予定のコインは現在、一円から大きくかけ離れて取引されているため、スワップを中止しました。',
            '你将收到的币种当前的交易价格明显偏离一美金，因此兑换已停止。',
            'Монета, которую вы получили бы, сейчас торгуется далеко от одного евро, поэтому обмен остановлен.',
            'Der Coin, den Sie erhalten würden, wird derzeit weit entfernt von einem USDT gehandelt, daher wurde der Swap gestoppt.',
            'around one USDC',
            'vom EURC entfernt',
            'loin de FDUSD',
            'do PYUSD',
            'crvUSD',
            'USDe',
            'un DAI',
            'ein GBP',
            'JPY',
            'CNY',
            'KRW',
            'TRY',
            'BRL',
            'IDR',
            'VND',
            'RUB',
            'bir ₺',
            'один ₽',
            'a ₩',
            'một ₫',
            'one yen',
            'einem Yen',
            'cien yenes',
            'um iene',
            '一円',
            '日元',
            '日圆',
            '엔화',
            'одной иены',
            'сто иен',
            'one yuan',
            'einem Yuan',
            'dos yuanes',
            'um iuane',
            'nhân dân tệ',
            '人民元',
            '人民币',
            '위안',
            'одного юаня',
            'renminbi',
            'one ruble',
            'einem Rubel',
            'un rublo',
            'un rouble',
            'satu rubel',
            'một rúp',
            'ルーブル',
            '卢布',
            '루블',
            'одного рубля',
            'two liras',
            'einer Lira',
            'トルコリラ',
            '里拉',
            '리라',
            'пять лир',
            'two pounds',
            'einem Pfund',
            'duas libras',
            'livre sterling',
            'bir sterlin',
            'bảng Anh',
            'ポンド',
            '英镑',
            '파운드',
            'bir avro',
            '欧元',
            '유로',
            'одного евро',
            '美金',
            'đô-la',
            '원화',
            'ウォン',
            '韩元',
            '法郎',
            'dos pesos',
            'satu rupiah',
            // T23 tur 1 (K44.3): saldirinin kacirdigi 21 para birimi bicimi (frank, tam genislikli simge, rub., Korece yen, CJK peso, rupi, sent, TL) ve onun gercek cumlesi.
            'Der Coin, den Sie erhalten würden, wird derzeit weit entfernt von einem Schweizer Franken gehandelt, daher wurde der Swap gestoppt.',
            'einem Schweizer Franken',
            'un franco suizo',
            'um franco',
            'одного франка',
            '1フラン',
            '1프랑',
            '１＄',
            '＄1',
            '￥100',
            '1￡',
            '100 руб.',
            '1엔',
            'одной воны',
            '1ペソ',
            '1比索',
            '一块钱',
            'one rupee',
            '1ルピー',
            'один цент',
            'one cent',
            '1 TL',
            // ayni ailenin diger dillerdeki bicimleri
            'ein Franken',
            'un franc suisse',
            'bir frank',
            'один франк',
            '프랑',
            'フラン',
            'zwei Rupien',
            'una rupia',
            'une roupie',
            'bir rupi',
            'одна рупия',
            '1루피',
            '1卢比',
            '1 INR',
            'un centavo',
            'um cêntimo',
            'un centime',
            'ein Cent',
            '1 kuruş',
            '1센트',
            '1セント',
            '1美分',
            'один песо',
            '1페소',
            '1￠',
            '1¢',
            '1￦',
        ]
        const IYI = [
            'leur valeur',
            'Fleur',
            'la valeur réelle',
            'o valor real',
            'el valor real',
            'клиент',
            'ориентир',
            'лирика',
            'делирий',
            'пациент',
            'гигиена',
            'リラックス',
            '元の価値',
            '币种',
            'Đồng coin',
            'yên tâm',
            'bảng giá',
            'livre',
            'lire la suite',
            'Try again',
            'try',
            'won the trade',
            'neutral',
            'europe',
            'Europe',
            'usd',
            'eur',
            'Yenilenince',
            'yeni',
            'literal',
            'realmente',
            'librar',
            'empfunden',
            'compound',
            'compounds',
            'surround',
            'ground',
            // para adini PARCA olarak tasiyan siradan sozcukler (yeni ifadelerin yanlis pozitif tuzaklari)
            'Frankfurt',
            'frankly',
            'Franconia',
            'franchise',
            'rupture',
            'Rupert',
            'percent',
            'center',
            'centro',
            'centimeter',
            'cental',
            'tl;dr',
            'Tl',
            'inr',
            'フランス',
            'フランク',
            'フランチャイズ',
            'フランケン',
            'パーセント',
            '프랑스',
            '퍼센트',
            '엔진',
            '엔터테인먼트',
            '엔지니어',
            'Франкфурт',
            'Франция',
            'процент',
            'центр',
            'песок',
            'рупор',
            'вонь',
            'воздух',
            '块',
            '分钟',
        ]
        it.each(KOTU)('para birimi iceren metin yakalanir: %s', (v) => {
            expect(PARA_KODU.test(v) || PARA_ADI.test(v), v).toBe(true)
        })
        it.each(IYI)('siradan sozcuk yakalanmaz: %s', (v) => {
            expect(PARA_KODU.test(v), v).toBe(false)
            expect(PARA_ADI.test(v), v).toBe(false)
        })
        it('PARA_KODU buyuk / kucuk harf duyarlidir (usd, eur, try yakalanmaz); PARA_ADI duyarsizdir (YEN, Yuan yakalanir)', () => {
            for (const v of ['usd', 'eur', 'try', 'dai']) expect(PARA_KODU.test(v), v).toBe(false)
            for (const v of ['YEN', 'Yuan', 'RUBEL', 'Sterlin']) expect(PARA_ADI.test(v), v).toBe(true)
        })
    })

    describe('kaynak kilidi: Swap.vue LCX_REFUSAL_KEYS', () => {
        // Yalin 'LCX_REFUSAL_KEYS' dizesi sablondaki ilk kullanimi yakalar ve yanlis blok dondurur: bildirimin kendisi imza.
        const govde = blokGovdesi(SWAP_VUE, /const LCX_REFUSAL_KEYS = /)

        it('tablo bulunur ve her giris tek tirnakli "kod: swap.lcx.anahtar" biciminde', () => {
            expect(govde).not.toBeNull()
            const girisSayisi = (govde.match(/\w+\s*:/g) ?? []).length
            const eslesen = [...govde.matchAll(/(\w+):\s*'(swap\.lcx\.\w+)'/g)].length
            expect(eslesen).toBe(girisSayisi)
        })

        it('harita spec ile TAM esit (15 giris) ve her deger en de string olarak var', () => {
            const harita = Object.fromEntries([...govde.matchAll(/(\w+):\s*'(swap\.lcx\.\w+)'/g)].map((e) => [e[1], e[2]]))
            expect(harita).toEqual(BEKLENEN_HARITA)
            for (const anahtar of new Set(Object.values(harita))) {
                expect(typeof EN.get(anahtar), anahtar).toBe('string')
            }
        })
    })
})
