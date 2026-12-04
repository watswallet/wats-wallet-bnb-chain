// Zaman asimi iliskisi: eklenti sunucudan UZUN beklemelidir (L7a). Sunucu LCX'e 4 sn'de vazgecip yapilandirilmis 503 doner;
// eklenti ondan once keserse yaristan cikar, kullanici tekrar basar ve LCX iki kez build eder. Sunucu sabiti kaynak METNINDEN
// okunur (payTokens.test.js / v2Contract.test.js kalibi): iki taraf birbirinden habersiz yeniden eslenemez.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { LCX_TIMEOUT_MS } from './client.js'

const SERVER = new URL('../../../../server/controllers/lcxController.js', import.meta.url)
const source = readFileSync(SERVER, 'utf8')

const SERVER_TIMEOUT_RE = /^const REQUEST_TIMEOUT_MS = (\d+)\b/m

describe('eklenti zaman asimi > sunucu zaman asimi', () => {
    it('sunucu sabiti kaynakta tek bir yerde tanimli ve 4000 (degisirse bu iliski yeniden dusunulur)', () => {
        const match = SERVER_TIMEOUT_RE.exec(source)
        expect(match).not.toBeNull()
        expect(Number(match[1])).toBe(4000)
        // `^const` capasi baska bir tanim (ornegin ikinci bir sabit) yakalamasin
        expect(source.match(new RegExp(SERVER_TIMEOUT_RE.source, 'gm'))).toHaveLength(1)
    })

    it('call >= sunucu + 2000 (teklif/build), list >= sunucu + 1000 (liste uclari)', () => {
        const N = Number(SERVER_TIMEOUT_RE.exec(source)[1])
        expect(LCX_TIMEOUT_MS.call).toBeGreaterThanOrEqual(N + 2000)
        expect(LCX_TIMEOUT_MS.list).toBeGreaterThanOrEqual(N + 1000)
    })
})
